-- DESIGN TEST ONLY. TEMP TABLES + ROLLBACK. Never run against production.
-- Models QPay-specific finance rows without changing manual-payment RPC behavior.
begin;

create temporary table orders_test (
  id bigint primary key,
  status text not null,
  price numeric(14,2) not null check (price > 0),
  unpaid_balance numeric(14,2) not null default 0 check (unpaid_balance >= 0)
) on commit drop;

create temporary table intents_test (
  id uuid primary key,
  order_id bigint not null references orders_test(id),
  amount_mnt numeric(14,2) not null check (amount_mnt > 0),
  status text not null check (status in ('pending','paid','review_required')),
  verified_payment_id text unique
) on commit drop;

create temporary table finance_test (
  id bigint generated always as identity primary key,
  order_id bigint not null,
  amount numeric(14,2) not null check (amount > 0),
  category text not null,
  payment_method text,
  source_intent_id uuid unique
) on commit drop;

create temporary table history_test (
  id bigint generated always as identity primary key,
  order_id bigint not null,
  event_type text not null,
  amount numeric(14,2) not null,
  source text not null
) on commit drop;

-- Active order: existing manual income must remain byte-for-byte unchanged.
insert into orders_test values (101,'Үйлдвэрлэл',500000,0);
insert into finance_test(order_id,amount,category,payment_method)
values (101,100000,'Урьдчилгаа орлого','Бэлнээр');
insert into intents_test values
('00000000-0000-4000-8000-000000000101',101,200000,'pending',null);

do $qpay_active$
declare
  claimed integer;
  remaining numeric(14,2);
begin
  update intents_test
     set status='paid', verified_payment_id='qpay-pay-active-101'
   where id='00000000-0000-4000-8000-000000000101'
     and status='pending' and amount_mnt=200000;
  get diagnostics claimed = row_count;

  if claimed = 1 then
    select price - coalesce((select sum(amount) from finance_test
      where order_id=101),0) into remaining from orders_test where id=101;
    if 200000 > remaining then
      raise exception 'QPay active-order payment exceeds outstanding amount';
    end if;
    insert into finance_test(order_id,amount,category,payment_method,source_intent_id)
    values (101,200000,'Урьдчилгаа орлого','QPay',
      '00000000-0000-4000-8000-000000000101');
    insert into history_test(order_id,event_type,amount,source)
    values (101,'payment_received',200000,'QPay');
  end if;
end;
$qpay_active$;

do $qpay_active_assert$
begin
  if (select amount from finance_test where order_id=101 and payment_method='Бэлнээр') <> 100000 then
    raise exception 'manual payment record was modified';
  end if;
  if (select count(*) from finance_test where order_id=101 and payment_method='QPay') <> 1 then
    raise exception 'QPay finance row missing or duplicated';
  end if;
  if (select count(*) from finance_test where order_id=101 and category='Урьдчилгаа орлого') <> 2 then
    raise exception 'QPay advance was not included in the existing advance category';
  end if;
  if (select sum(amount) from finance_test where order_id=101) <> 300000 then
    raise exception 'active order income total incorrect';
  end if;
end;
$qpay_active_assert$;

-- Replayed verified payment must not create another finance/history row.
update intents_test
   set status='paid', verified_payment_id='qpay-pay-active-101'
 where id='00000000-0000-4000-8000-000000000101'
   and status='pending';

do $qpay_replay_assert$
begin
  if (select count(*) from finance_test where source_intent_id=
    '00000000-0000-4000-8000-000000000101') <> 1 then
    raise exception 'QPay replay created duplicate finance row';
  end if;
  if (select count(*) from history_test where order_id=101) <> 1 then
    raise exception 'QPay replay created duplicate history row';
  end if;
end;
$qpay_replay_assert$;

-- Completed order: QPay partial installment decreases only the recorded receivable.
insert into orders_test values (202,'Дууссан',900000,300000);
insert into intents_test values
('00000000-0000-4000-8000-000000000202',202,120000,'pending',null);

do $qpay_completed$
declare
  claimed integer;
begin
  update intents_test
     set status='paid', verified_payment_id='qpay-pay-completed-202'
   where id='00000000-0000-4000-8000-000000000202'
     and status='pending' and amount_mnt=120000;
  get diagnostics claimed = row_count;

  if claimed = 1 then
    update orders_test
       set unpaid_balance=unpaid_balance-120000
     where id=202 and status='Дууссан' and unpaid_balance >= 120000;
    if not found then
      raise exception 'completed-order balance guard rejected an otherwise claimed payment';
    end if;
    insert into finance_test(order_id,amount,category,payment_method,source_intent_id)
    values (202,120000,'Үлдэгдэл орлого','QPay',
      '00000000-0000-4000-8000-000000000202');
    insert into history_test(order_id,event_type,amount,source)
    values (202,'payment_received',120000,'QPay');
  end if;
end;
$qpay_completed$;

do $qpay_completed_assert$
begin
  if (select unpaid_balance from orders_test where id=202) <> 180000 then
    raise exception 'completed-order outstanding balance incorrect';
  end if;
  if (select count(*) from finance_test where source_intent_id=
    '00000000-0000-4000-8000-000000000202') <> 1 then
    raise exception 'completed-order QPay income missing or duplicated';
  end if;
  if (select count(*) from finance_test where order_id=202 and category='Үлдэгдэл орлого' and payment_method='QPay') <> 1 then
    raise exception 'QPay completed-order payment did not retain the existing remaining-income category';
  end if;
end;
$qpay_completed_assert$;

-- A verified amount that differs from the invoice must not claim the intent.
insert into intents_test values
('00000000-0000-4000-8000-000000000303',202,50000,'pending',null);

update intents_test
   set status='paid', verified_payment_id='qpay-pay-wrong-amount'
 where id='00000000-0000-4000-8000-000000000303'
   and status='pending' and amount_mnt=70000;

do $qpay_wrong_amount_assert$
begin
  if (select status from intents_test where id=
    '00000000-0000-4000-8000-000000000303') <> 'pending' then
    raise exception 'wrong verified amount changed invoice state';
  end if;
  if (select unpaid_balance from orders_test where id=202) <> 180000 then
    raise exception 'wrong verified amount changed order balance';
  end if;
end;
$qpay_wrong_amount_assert$;

rollback;
