-- DESIGN TEST ONLY. TEMP TABLES + ROLLBACK. Never run against production.
-- Models a dedicated QPay settlement boundary against the CURRENT finance uniqueness rule.
-- QPay-specific categories keep QPay rows separate without changing the live unique index.
begin;

create temporary table qpay_actors (
  user_id uuid primary key,
  owner_user_id uuid not null,
  role text not null check (role in ('admin','employee')),
  can_receive_payments boolean not null default false
) on commit drop;

create temporary table qpay_orders (
  id bigint primary key,
  owner_user_id uuid not null,
  assigned_to uuid,
  status text not null,
  price numeric(14,2) not null check (price > 0),
  unpaid_balance numeric(14,2) not null default 0 check (unpaid_balance >= 0)
) on commit drop;

create temporary table qpay_intents (
  id uuid primary key,
  owner_user_id uuid not null,
  actor_user_id uuid not null,
  order_id bigint not null references qpay_orders(id),
  qpay_invoice_id text not null unique,
  amount_mnt numeric(14,2) not null check (amount_mnt > 0),
  currency text not null check (currency = 'MNT'),
  status text not null check (status in ('pending','paid','review_required')),
  verified_payment_id text unique,
  paid_amount_mnt numeric(14,2),
  verified_payment_date date,
  result jsonb
) on commit drop;

create temporary table qpay_finance (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  order_id bigint not null,
  entry_type text not null default 'income',
  amount numeric(14,2) not null check (amount > 0),
  category text not null,
  payment_method text,
  created_by uuid,
  entry_date date not null
) on commit drop;

-- Match the relevant shape of the live finance_entries_one_income_per_order index.
create unique index qpay_finance_one_income_per_order
  on qpay_finance(user_id,order_id,category)
  where entry_type='income' and order_id is not null;

create temporary table qpay_history (
  id bigint generated always as identity primary key,
  order_id bigint not null,
  user_id uuid not null,
  actor_user_id uuid not null,
  event_type text not null,
  amount numeric(14,2) not null,
  category text not null,
  payment_method text not null,
  payment_date date not null,
  source_intent_id uuid not null unique
) on commit drop;

-- Temporary model only. The real RPC must be invoked server-side after QPay payment-check.
create function pg_temp.apply_verified_qpay_payment(
  p_intent_id uuid,
  p_owner_user_id uuid,
  p_actor_user_id uuid,
  p_invoice_id text,
  p_verified_payment_id text,
  p_verified_amount numeric,
  p_verified_currency text,
  p_verified_payment_date date
) returns jsonb
language plpgsql
as $qpay_rpc$
declare
  v_intent pg_temp.qpay_intents%rowtype;
  v_actor pg_temp.qpay_actors%rowtype;
  v_order pg_temp.qpay_orders%rowtype;
  v_qpay_finance pg_temp.qpay_finance%rowtype;
  v_qpay_count integer;
  v_prior_total numeric(14,2);
  v_outstanding numeric(14,2);
  v_new_balance numeric(14,2);
  v_category text;
  v_result jsonb;
begin
  select * into v_intent from pg_temp.qpay_intents
   where id=p_intent_id for update;
  if not found then raise exception 'intent_not_found'; end if;

  if v_intent.owner_user_id <> p_owner_user_id
     or v_intent.actor_user_id <> p_actor_user_id then
    raise exception 'actor_or_owner_mismatch';
  end if;

  if v_intent.status='paid' then
    if v_intent.qpay_invoice_id=p_invoice_id
       and v_intent.verified_payment_id=p_verified_payment_id
       and v_intent.paid_amount_mnt=p_verified_amount
       and v_intent.currency=p_verified_currency
       and v_intent.verified_payment_date=p_verified_payment_date then
      return coalesce(v_intent.result,'{}'::jsonb) || jsonb_build_object('replayed',true);
    end if;
    raise exception 'paid_intent_payload_conflict';
  end if;

  if v_intent.status <> 'pending' then
    raise exception 'intent_not_pending';
  end if;

  select * into v_actor from pg_temp.qpay_actors
   where user_id=p_actor_user_id and owner_user_id=p_owner_user_id;
  if not found then raise exception 'actor_not_in_owner_scope'; end if;

  if v_intent.qpay_invoice_id is distinct from p_invoice_id then
    update pg_temp.qpay_intents set status='review_required' where id=p_intent_id;
    return jsonb_build_object('status','review_required','reason','invoice_mismatch');
  end if;

  if p_verified_currency is distinct from 'MNT'
     or v_intent.currency is distinct from 'MNT'
     or p_verified_amount is distinct from v_intent.amount_mnt
     or p_verified_payment_id is null
     or btrim(p_verified_payment_id)=''
     or p_verified_payment_date is null then
    update pg_temp.qpay_intents set status='review_required' where id=p_intent_id;
    return jsonb_build_object('status','review_required','reason','verified_payment_mismatch');
  end if;

  select * into v_order from pg_temp.qpay_orders
   where id=v_intent.order_id and owner_user_id=p_owner_user_id
   for update;
  if not found then raise exception 'order_not_found_or_wrong_owner'; end if;

  if v_actor.role='employee' then
    if v_actor.can_receive_payments is distinct from true
       or v_order.assigned_to is distinct from p_actor_user_id then
      raise exception 'employee_payment_permission_denied';
    end if;
  elsif v_actor.role <> 'admin' then
    raise exception 'actor_role_not_allowed';
  end if;

  if v_order.status='Дууссан' then
    v_outstanding := greatest(0,coalesce(v_order.unpaid_balance,0));
    if v_outstanding <= 0 or p_verified_amount > v_outstanding then
      update pg_temp.qpay_intents set status='review_required' where id=p_intent_id;
      return jsonb_build_object('status','review_required','reason','amount_exceeds_outstanding');
    end if;
    v_new_balance := v_outstanding-p_verified_amount;
    v_category := case when v_new_balance=0
      then 'QPay үлдэгдэл төлбөрийн орлого'
      else 'QPay үлдэгдэл орлого' end;
  else
    select coalesce(sum(amount),0) into v_prior_total
      from pg_temp.qpay_finance
     where user_id=v_order.owner_user_id
       and order_id=v_order.id
       and entry_type='income';
    v_outstanding := greatest(0,v_order.price-v_prior_total);
    if v_outstanding <= 0 or p_verified_amount > v_outstanding then
      update pg_temp.qpay_intents set status='review_required' where id=p_intent_id;
      return jsonb_build_object('status','review_required','reason','amount_exceeds_outstanding');
    end if;
    v_new_balance := v_outstanding-p_verified_amount;
    v_category := case when v_new_balance=0
      then 'QPay бүтэн төлбөрийн орлого'
      else 'QPay урьдчилгаа орлого' end;
  end if;

  -- The live unique index allows only one income row per order/category.
  -- Keep one QPay aggregate row per order and preserve each invoice in qpay_intents/history.
  select count(*) into v_qpay_count
    from pg_temp.qpay_finance
   where user_id=v_order.owner_user_id
     and order_id=v_order.id
     and entry_type='income'
     and payment_method='QPay'
     and category in (
       'QPay урьдчилгаа орлого','QPay бүтэн төлбөрийн орлого',
       'QPay үлдэгдэл орлого','QPay үлдэгдэл төлбөрийн орлого'
     );
  if v_qpay_count > 1 then
    raise exception 'multiple_qpay_aggregate_rows_require_review';
  end if;

  if v_qpay_count=1 then
    select * into v_qpay_finance from pg_temp.qpay_finance
     where user_id=v_order.owner_user_id
       and order_id=v_order.id
       and entry_type='income'
       and payment_method='QPay'
       and category in (
         'QPay урьдчилгаа орлого','QPay бүтэн төлбөрийн орлого',
         'QPay үлдэгдэл орлого','QPay үлдэгдэл төлбөрийн орлого'
       )
     for update;

    update pg_temp.qpay_finance
       set amount=amount+p_verified_amount,
           category=v_category,
           created_by=p_actor_user_id,
           entry_date=p_verified_payment_date
     where id=v_qpay_finance.id;
  else
    insert into pg_temp.qpay_finance(user_id,order_id,entry_type,amount,category,payment_method,created_by,entry_date)
    values(v_order.owner_user_id,v_order.id,'income',p_verified_amount,v_category,'QPay',p_actor_user_id,p_verified_payment_date);
  end if;

  update pg_temp.qpay_orders
     set unpaid_balance=v_new_balance
   where id=v_order.id and owner_user_id=v_order.owner_user_id;

  insert into pg_temp.qpay_history(order_id,user_id,actor_user_id,event_type,amount,category,payment_method,payment_date,source_intent_id)
  values(v_order.id,v_order.owner_user_id,p_actor_user_id,'payment_received',p_verified_amount,v_category,'QPay',p_verified_payment_date,p_intent_id);

  v_result:=jsonb_build_object(
    'status','paid','replayed',false,'order_id',v_order.id,
    'amount',p_verified_amount,'category',v_category,'payment_method','QPay',
    'unpaid_balance',v_new_balance
  );

  update pg_temp.qpay_intents
     set status='paid',verified_payment_id=p_verified_payment_id,
         paid_amount_mnt=p_verified_amount,verified_payment_date=p_verified_payment_date,result=v_result
   where id=p_intent_id;

  return v_result;
end;
$qpay_rpc$;

insert into qpay_actors values
('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','employee',true),
('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000001','admin',true);

insert into qpay_orders values
(101,'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','Үйлдвэрлэл',500000,0),
(202,'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','Дууссан',900000,300000),
(303,'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','Үйлдвэрлэл',100000,0);

-- Existing manual income row uses the original category and must remain untouched.
insert into qpay_finance(user_id,order_id,entry_type,amount,category,payment_method,entry_date)
values('00000000-0000-4000-8000-000000000001',101,'income',100000,'Урьдчилгаа орлого','Бэлэн','2026-12-01'),
('00000000-0000-4000-8000-000000000001',303,'income',30000,'Урьдчилгаа орлого','Банк','2026-12-01');

insert into qpay_intents(id,owner_user_id,actor_user_id,order_id,qpay_invoice_id,amount_mnt,currency,status,verified_payment_id,paid_amount_mnt,verified_payment_date,result) values
('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',101,'invoice-101',200000,'MNT','pending',null,null,null,null),
('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',101,'invoice-102',200000,'MNT','pending',null,null,null,null),
('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',202,'invoice-202',120000,'MNT','pending',null,null,null,null),
('00000000-0000-4000-8000-000000000203','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',202,'invoice-203',180000,'MNT','pending',null,null,null,null),
('00000000-0000-4000-8000-000000000303','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',303,'invoice-303',50000,'MNT','pending',null,null,null,null);

-- Active order: first QPay installment is kept separate from the manual row.
select pg_temp.apply_verified_qpay_payment(
'00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000011','invoice-101','qpay-payment-101',200000,'MNT','2026-12-05'::date);

do $assert_active_first$
begin
  if (select amount from qpay_finance where order_id=101 and payment_method='Бэлэн') <> 100000 then
    raise exception 'manual payment was modified';
  end if;
  if (select count(*) from qpay_finance where order_id=101 and payment_method='QPay') <> 1 then
    raise exception 'QPay aggregate row missing';
  end if;
  if (select category from qpay_finance where order_id=101 and payment_method='QPay') <> 'QPay урьдчилгаа орлого' then
    raise exception 'QPay advance category incorrect';
  end if;
  if (select unpaid_balance from qpay_orders where id=101) <> 200000 then
    raise exception 'active order unpaid_balance not synchronized';
  end if;
end;
$assert_active_first$;

-- Exact replay returns the original result and creates no second history/finance row.
select pg_temp.apply_verified_qpay_payment(
'00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000011','invoice-101','qpay-payment-101',200000,'MNT','2026-12-05'::date);

-- Second QPay installment aggregates into the same QPay row and transitions to full.
select pg_temp.apply_verified_qpay_payment(
'00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000011','invoice-102','qpay-payment-102',200000,'MNT','2026-12-06'::date);

do $assert_active_final$
begin
  if (select count(*) from qpay_finance where order_id=101 and payment_method='QPay') <> 1 then
    raise exception 'multiple QPay installments created duplicate aggregate rows';
  end if;
  if (select amount from qpay_finance where order_id=101 and payment_method='QPay') <> 400000 then
    raise exception 'QPay aggregate amount incorrect';
  end if;
  if (select entry_date from qpay_finance where order_id=101 and payment_method='QPay') <> '2026-12-06'::date then
    raise exception 'QPay aggregate did not retain the latest verified payment date';
  end if;
  if (select category from qpay_finance where order_id=101 and payment_method='QPay') <> 'QPay бүтэн төлбөрийн орлого' then
    raise exception 'QPay aggregate category did not transition to full payment';
  end if;
  if (select unpaid_balance from qpay_orders where id=101) <> 0 then
    raise exception 'active order balance was not reduced to zero';
  end if;
  if (select count(*) from qpay_history where order_id=101) <> 2 then
    raise exception 'expected one history row per verified QPay invoice';
  end if;
  if (select count(*) from qpay_history where order_id=101 and payment_method='QPay' and payment_date is not null) <> 2 then
    raise exception 'QPay history is missing payment source/date';
  end if;
  if (select count(*) from qpay_finance where order_id=101 and category='Урьдчилгаа орлого') <> 1 then
    raise exception 'manual category row was merged or removed';
  end if;
end;
$assert_active_final$;

-- KPI category mapping combines manual and QPay-prefixed categories.
do $assert_kpis$
declare v_deposit numeric; v_full numeric;
begin
  select coalesce(sum(amount),0) into v_deposit from qpay_finance
   where order_id=101 and entry_type='income'
     and category in ('Урьдчилгаа орлого','QPay урьдчилгаа орлого');
  select coalesce(sum(amount),0) into v_full from qpay_finance
   where order_id=101 and entry_type='income'
     and category in ('Бүтэн төлбөрийн орлого','QPay бүтэн төлбөрийн орлого');
  if v_deposit <> 100000 or v_full <> 400000 then
    raise exception 'dashboard category KPI mapping does not include QPay correctly';
  end if;
end;
$assert_kpis$;

-- Completed order: two QPay payments aggregate and transition to final-balance category.
select pg_temp.apply_verified_qpay_payment(
'00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000011','invoice-202','qpay-payment-202',120000,'MNT','2026-12-05'::date);
select pg_temp.apply_verified_qpay_payment(
'00000000-0000-4000-8000-000000000203','00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000011','invoice-203','qpay-payment-203',180000,'MNT','2026-12-06'::date);

do $assert_completed$
begin
  if (select unpaid_balance from qpay_orders where id=202) <> 0 then
    raise exception 'completed-order receivable was not cleared';
  end if;
  if (select amount from qpay_finance where order_id=202 and payment_method='QPay') <> 300000 then
    raise exception 'completed-order QPay aggregate amount incorrect';
  end if;
  if (select category from qpay_finance where order_id=202 and payment_method='QPay') <> 'QPay үлдэгдэл төлбөрийн орлого' then
    raise exception 'completed-order QPay category did not transition to final balance';
  end if;
  if (select count(*) from qpay_history where order_id=202) <> 2 then
    raise exception 'completed-order history rows missing';
  end if;
end;
$assert_completed$;

-- Verified amount mismatch: review_required, no finance/history/order mutation.
select pg_temp.apply_verified_qpay_payment(
'00000000-0000-4000-8000-000000000303','00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000011','invoice-303','qpay-payment-wrong-303',70000,'MNT','2026-12-05'::date);

do $assert_mismatch$
begin
  if (select status from qpay_intents where id='00000000-0000-4000-8000-000000000303') <> 'review_required' then
    raise exception 'mismatched payment was not routed to review';
  end if;
  if exists(select 1 from qpay_finance where order_id=303 and payment_method='QPay')
     or exists(select 1 from qpay_history where order_id=303) then
    raise exception 'mismatched payment created finance/history';
  end if;
end;
$assert_mismatch$;

-- Amount greater than outstanding is held for review and creates no finance row.
insert into qpay_intents values
('00000000-0000-4000-8000-000000000404','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',303,'invoice-404',80000,'MNT','pending',null,null,null,null);

select pg_temp.apply_verified_qpay_payment(
'00000000-0000-4000-8000-000000000404','00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000011','invoice-404','qpay-payment-over-404',80000,'MNT','2026-12-05'::date);

do $assert_overpay$
begin
  if (select status from qpay_intents where id='00000000-0000-4000-8000-000000000404') <> 'review_required' then
    raise exception 'overpayment was not routed to review';
  end if;
  if exists(select 1 from qpay_finance where order_id=303 and payment_method='QPay') then
    raise exception 'overpayment created a QPay finance row';
  end if;
end;
$assert_overpay$;

-- Provider payment ID cannot be applied to another intent; failed attempt rolls back.
insert into qpay_intents values
('00000000-0000-4000-8000-000000000505','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',303,'invoice-505',10000,'MNT','pending',null,null,null,null);

do $assert_provider_unique$
begin
  begin
    perform pg_temp.apply_verified_qpay_payment(
      '00000000-0000-4000-8000-000000000505','00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000011','invoice-505','qpay-payment-101',10000,'MNT','2026-12-05'::date);
    raise exception 'duplicate provider payment ID unexpectedly accepted';
  exception when unique_violation then
    null;
  end;
  if (select status from qpay_intents where id='00000000-0000-4000-8000-000000000505') <> 'pending' then
    raise exception 'duplicate provider payment attempt changed intent state';
  end if;
  if exists(select 1 from qpay_finance where order_id=303 and payment_method='QPay') then
    raise exception 'failed duplicate-provider attempt left a finance mutation';
  end if;
end;
$assert_provider_unique$;

-- Employee cannot settle an order that is not assigned to them.
insert into qpay_orders values
(404,'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000099','Үйлдвэрлэл',50000,0);
insert into qpay_intents values
('00000000-0000-4000-8000-000000000606','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',404,'invoice-606',10000,'MNT','pending',null,null,null,null);

do $assert_assignment$
begin
  begin
    perform pg_temp.apply_verified_qpay_payment(
      '00000000-0000-4000-8000-000000000606','00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000011','invoice-606','qpay-payment-606',10000,'MNT','2026-12-05'::date);
    raise exception 'unassigned employee payment unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm <> 'employee_payment_permission_denied' then raise; end if;
  end;
  if exists(select 1 from qpay_finance where order_id=404 and payment_method='QPay') then
    raise exception 'unassigned employee created QPay finance row';
  end if;
end;
$assert_assignment$;

rollback;
