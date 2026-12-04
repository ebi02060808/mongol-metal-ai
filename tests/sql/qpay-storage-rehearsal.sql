-- Synthetic QPay storage rehearsal. TEMP tables only; transaction always rolled back.
-- Models the required guarded transition: finance and balance change only when
-- a pending invoice is atomically claimed for the first time.
begin;

create temporary table qpay_intents_test (
  id text primary key,
  owner_id text not null,
  actor_id text not null,
  request_id text not null,
  order_id text not null,
  amount_mnt bigint not null check (amount_mnt > 0),
  status text not null check (status in ('creating','pending','paid','expired','cancelled','failed','review_required')),
  qpay_invoice_id text,
  verified_payment_id text,
  unique(owner_id, actor_id, request_id),
  unique(qpay_invoice_id),
  unique(verified_payment_id)
) on commit drop;

create temporary table qpay_receipts_test (
  id text primary key,
  intent_id text not null references qpay_intents_test(id),
  provider_event_key text,
  verification_status text not null,
  unique(intent_id, provider_event_key)
) on commit drop;

create temporary table finance_test (
  id text primary key,
  intent_id text not null unique,
  order_id text not null,
  amount_mnt bigint not null
) on commit drop;

create temporary table order_balance_test (
  order_id text primary key,
  paid_mnt bigint not null
) on commit drop;

insert into order_balance_test values ('order-27', 0);

insert into qpay_intents_test
values ('intent-1','owner-1','actor-1','request-1','order-27',250000,'pending','invoice-1',null);

-- A callback is only a receipt. It cannot mark an invoice paid.
insert into qpay_receipts_test values ('receipt-1','intent-1','event-1','received');
insert into qpay_receipts_test values ('receipt-duplicate','intent-1','event-1','received')
on conflict (intent_id, provider_event_key) do nothing;

do $$
begin
  if (select count(*) from qpay_receipts_test) <> 1 then
    raise exception 'duplicate callback receipt was inserted';
  end if;
  if (select status from qpay_intents_test where id='intent-1') <> 'pending' then
    raise exception 'callback alone changed invoice status';
  end if;
end $$;

-- First trusted verification claims the pending invoice exactly once.
do $$
declare
  changed_rows integer;
begin
  update qpay_intents_test
  set status='paid', verified_payment_id='payment-1'
  where id='intent-1' and status='pending' and amount_mnt=250000;
  get diagnostics changed_rows = row_count;

  if changed_rows = 1 then
    insert into finance_test values ('finance-1','intent-1','order-27',250000);
    update order_balance_test set paid_mnt=paid_mnt+250000 where order_id='order-27';
  end if;
end $$;

-- Replayed verification cannot claim the already-paid invoice or write again.
do $$
declare
  changed_rows integer;
begin
  update qpay_intents_test
  set status='paid', verified_payment_id='payment-1'
  where id='intent-1' and status='pending' and amount_mnt=250000;
  get diagnostics changed_rows = row_count;

  if changed_rows = 1 then
    insert into finance_test values ('finance-replay','intent-1','order-27',250000);
    update order_balance_test set paid_mnt=paid_mnt+250000 where order_id='order-27';
  end if;
end $$;

do $$
begin
  if (select count(*) from finance_test) <> 1 then
    raise exception 'duplicate finance entry created';
  end if;
  if (select paid_mnt from order_balance_test where order_id='order-27') <> 250000 then
    raise exception 'order balance was incremented more than once';
  end if;
end $$;

-- Same actor/request ID with changed amount must conflict.
do $$
begin
  begin
    insert into qpay_intents_test
    values ('intent-conflict','owner-1','actor-1','request-1','order-27',300000,'creating',null,null);
    raise exception 'changed amount replay unexpectedly inserted';
  exception when unique_violation then
    null;
  end;
end $$;

-- A different actor is a separate scoped request, not a replay of actor-1.
insert into qpay_intents_test
values ('intent-other-actor','owner-1','actor-2','request-1','order-27',250000,'creating',null,null);

-- Reusing a provider payment ID for another invoice is rejected.
insert into qpay_intents_test
values ('intent-2','owner-1','actor-1','request-2','order-27',250000,'pending','invoice-2',null);

do $$
begin
  begin
    update qpay_intents_test
    set status='paid', verified_payment_id='payment-1'
    where id='intent-2' and status='pending';
    raise exception 'provider payment ID was reused';
  exception when unique_violation then
    null;
  end;

  if (select status from qpay_intents_test where id='intent-2') <> 'pending' then
    raise exception 'duplicate provider payment ID changed invoice state';
  end if;
end $$;

-- Wrong amount cannot claim a pending invoice.
update qpay_intents_test
set status='paid', verified_payment_id='payment-wrong'
where id='intent-2' and status='pending' and amount_mnt=300000;

do $$
begin
  if (select status from qpay_intents_test where id='intent-2') <> 'pending' then
    raise exception 'wrong amount was accepted as paid';
  end if;
end $$;

rollback;
