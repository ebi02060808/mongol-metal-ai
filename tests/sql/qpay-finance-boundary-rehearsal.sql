-- DESIGN TEST ONLY. TEMP TABLES + ROLLBACK. Never run against production.
-- Models the proposed dedicated QPay verified-payment atomic RPC boundary.
-- It is intentionally isolated from public schema, production RPCs and credentials.
begin;

create temporary table qpay_orders (
  id bigint primary key,
  owner_user_id uuid not null,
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
  result jsonb
) on commit drop;

create temporary table qpay_finance (
  id bigint generated always as identity primary key,
  order_id bigint not null,
  amount numeric(14,2) not null check (amount > 0),
  category text not null,
  payment_method text not null,
  source_intent_id uuid not null unique,
  provider_payment_id text not null unique
) on commit drop;

create temporary table qpay_history (
  id bigint generated always as identity primary key,
  order_id bigint not null,
  event_type text not null,
  amount numeric(14,2) not null,
  source text not null,
  source_intent_id uuid not null unique
) on commit drop;

-- Temporary model of the future RPC. The real RPC must independently authenticate
-- actor/owner permissions and accept only server-verified QPay payment-check data.
create function pg_temp.apply_verified_qpay_payment(
  p_intent_id uuid,
  p_owner_user_id uuid,
  p_actor_user_id uuid,
  p_invoice_id text,
  p_verified_payment_id text,
  p_verified_amount numeric,
  p_verified_currency text
) returns jsonb
language plpgsql
as $qpay_rpc$
declare
  v_intent qpay_intents%rowtype;
  v_order qpay_orders%rowtype;
  v_outstanding numeric(14,2);
  v_category text;
  v_result jsonb;
begin
  select * into v_intent from qpay_intents
   where id = p_intent_id for update;
  if not found then raise exception 'intent_not_found'; end if;

  if v_intent.owner_user_id <> p_owner_user_id
     or v_intent.actor_user_id <> p_actor_user_id then
    raise exception 'actor_or_owner_mismatch';
  end if;

  -- An exact replay returns the original result; a changed provider payload conflicts.
  if v_intent.status = 'paid' then
    if v_intent.qpay_invoice_id = p_invoice_id
       and v_intent.verified_payment_id = p_verified_payment_id
       and v_intent.paid_amount_mnt = p_verified_amount
       and v_intent.currency = p_verified_currency then
      return coalesce(v_intent.result, jsonb_build_object('status','paid','replayed',true))
        || jsonb_build_object('replayed',true);
    end if;
    raise exception 'paid_intent_payload_conflict';
  end if;

  if v_intent.status <> 'pending' then
    raise exception 'intent_not_pending';
  end if;

  if v_intent.qpay_invoice_id <> p_invoice_id then
    update qpay_intents set status='review_required' where id=p_intent_id;
    return jsonb_build_object('status','review_required','reason','invoice_mismatch');
  end if;

  if p_verified_currency <> 'MNT' or v_intent.currency <> 'MNT'
     or p_verified_amount is distinct from v_intent.amount_mnt
     or p_verified_payment_id is null or btrim(p_verified_payment_id) = '' then
    update qpay_intents set status='review_required' where id=p_intent_id;
    return jsonb_build_object('status','review_required','reason','verified_payment_mismatch');
  end if;

  select * into v_order from qpay_orders
   where id=v_intent.order_id and owner_user_id=p_owner_user_id
   for update;
  if not found then raise exception 'order_not_found_or_wrong_owner'; end if;

  if v_order.status = 'Дууссан' then
    v_outstanding := v_order.unpaid_balance;
    v_category := case when p_verified_amount = v_outstanding
      then 'Үлдэгдэл төлбөрийн орлого' else 'Үлдэгдэл орлого' end;
  else
    select v_order.price - coalesce(sum(amount),0) into v_outstanding
      from qpay_finance where order_id=v_order.id;
    v_category := case when p_verified_amount = v_outstanding
      then 'Бүтэн төлбөрийн орлого' else 'Урьдчилгаа орлого' end;
  end if;

  if v_outstanding <= 0 or p_verified_amount > v_outstanding then
    update qpay_intents set status='review_required' where id=p_intent_id;
    return jsonb_build_object('status','review_required','reason','amount_exceeds_outstanding');
  end if;

  -- Unique provider_payment_id prevents one QPay transaction paying two intents.
  insert into qpay_finance(order_id,amount,category,payment_method,source_intent_id,provider_payment_id)
  values (v_order.id,p_verified_amount,v_category,'QPay',p_intent_id,p_verified_payment_id);

  if v_order.status = 'Дууссан' then
    update qpay_orders set unpaid_balance=unpaid_balance-p_verified_amount
     where id=v_order.id and unpaid_balance >= p_verified_amount;
    if not found then raise exception 'completed_balance_changed'; end if;
  end if;

  insert into qpay_history(order_id,event_type,amount,source,source_intent_id)
  values (v_order.id,'payment_received',p_verified_amount,'QPay',p_intent_id);

  v_result := jsonb_build_object(
    'status','paid','replayed',false,'order_id',v_order.id,
    'amount',p_verified_amount,'category',v_category,'payment_method','QPay'
  );

  update qpay_intents
     set status='paid',verified_payment_id=p_verified_payment_id,
         paid_amount_mnt=p_verified_amount,result=v_result
   where id=p_intent_id;

  return v_result;
end;
$qpay_rpc$;

-- Fixtures: one active order, one completed order, and one intentionally mismatched invoice.
insert into qpay_orders values
(101,'00000000-0000-4000-8000-000000000001','Үйлдвэрлэл',500000,0),
(202,'00000000-0000-4000-8000-000000000001','Дууссан',900000,300000),
(303,'00000000-0000-4000-8000-000000000001','Үйлдвэрлэл',100000,0);

insert into qpay_finance(order_id,amount,category,payment_method,source_intent_id,provider_payment_id)
values (101,100000,'Урьдчилгаа орлого','Бэлнээр',
'00000000-0000-4000-8000-000000000901','manual-existing-101');

insert into qpay_intents values
('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',101,'invoice-101',200000,'MNT','pending',null,null,null),
('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',202,'invoice-202',120000,'MNT','pending',null,null,null),
('00000000-0000-4000-8000-000000000303','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',303,'invoice-303',50000,'MNT','pending',null,null,null);

-- Active-order payment: manual entry untouched; category remains KPI-compatible.
select pg_temp.apply_verified_qpay_payment(
'00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000011','invoice-101','qpay-payment-101',200000,'MNT');

do $assert_active$
begin
  if (select amount from qpay_finance where provider_payment_id='manual-existing-101') <> 100000 then
    raise exception 'manual payment was modified';
  end if;
  if (select category from qpay_finance where provider_payment_id='qpay-payment-101') <> 'Урьдчилгаа орлого' then
    raise exception 'active-order QPay category is not KPI-compatible';
  end if;
  if (select count(*) from qpay_finance where order_id=101) <> 2 then
    raise exception 'active-order finance row count incorrect';
  end if;
  if (select count(*) from qpay_history where order_id=101) <> 1 then
    raise exception 'active-order history row count incorrect';
  end if;
end;
$assert_active$;

-- Exact replay returns the original saved result and adds no writes.
select pg_temp.apply_verified_qpay_payment(
'00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000011','invoice-101','qpay-payment-101',200000,'MNT');

do $assert_replay$
begin
  if (select count(*) from qpay_finance where source_intent_id='00000000-0000-4000-8000-000000000101') <> 1
     or (select count(*) from qpay_history where source_intent_id='00000000-0000-4000-8000-000000000101') <> 1 then
    raise exception 'exact replay duplicated finance or history';
  end if;
end;
$assert_replay$;

-- Completed-order partial payment reduces the receivable only.
select pg_temp.apply_verified_qpay_payment(
'00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000011','invoice-202','qpay-payment-202',120000,'MNT');

do $assert_completed$
begin
  if (select unpaid_balance from qpay_orders where id=202) <> 180000 then
    raise exception 'completed-order receivable was not reduced correctly';
  end if;
  if (select category from qpay_finance where provider_payment_id='qpay-payment-202') <> 'Үлдэгдэл орлого' then
    raise exception 'completed-order QPay category is not KPI-compatible';
  end if;
end;
$assert_completed$;

-- Verified amount mismatch: review_required, no finance/history/order mutation.
select pg_temp.apply_verified_qpay_payment(
'00000000-0000-4000-8000-000000000303','00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000011','invoice-303','qpay-payment-wrong-303',70000,'MNT');

do $assert_mismatch$
begin
  if (select status from qpay_intents where id='00000000-0000-4000-8000-000000000303') <> 'review_required' then
    raise exception 'mismatched payment was not routed to review';
  end if;
  if exists(select 1 from qpay_finance where source_intent_id='00000000-0000-4000-8000-000000000303')
     or exists(select 1 from qpay_history where source_intent_id='00000000-0000-4000-8000-000000000303') then
    raise exception 'mismatched payment created finance/history';
  end if;
end;
$assert_mismatch$;

-- Overpayment: no financial writes; intent goes to review.
insert into qpay_intents values
('00000000-0000-4000-8000-000000000404','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',303,'invoice-404',110000,'MNT','pending',null,null,null);

select pg_temp.apply_verified_qpay_payment(
'00000000-0000-4000-8000-000000000404','00000000-0000-4000-8000-000000000001',
'00000000-0000-4000-8000-000000000011','invoice-404','qpay-payment-over-404',110000,'MNT');

do $assert_overpay$
begin
  if (select status from qpay_intents where id='00000000-0000-4000-8000-000000000404') <> 'review_required' then
    raise exception 'overpayment was not routed to review';
  end if;
  if exists(select 1 from qpay_finance where source_intent_id='00000000-0000-4000-8000-000000000404') then
    raise exception 'overpayment created a finance row';
  end if;
end;
$assert_overpay$;

-- Provider payment ID cannot be reused by another invoice intent.
insert into qpay_intents values
('00000000-0000-4000-8000-000000000505','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011',303,'invoice-505',1000,'MNT','pending',null,null,null);

do $assert_provider_unique$
begin
  begin
    perform pg_temp.apply_verified_qpay_payment(
      '00000000-0000-4000-8000-000000000505','00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000011','invoice-505','qpay-payment-101',1000,'MNT');
    raise exception 'duplicate provider payment ID unexpectedly accepted';
  exception when unique_violation then
    null;
  end;
  if (select status from qpay_intents where id='00000000-0000-4000-8000-000000000505') <> 'pending' then
    raise exception 'duplicate provider payment attempt changed intent state';
  end if;
end;
$assert_provider_unique$;

rollback;
