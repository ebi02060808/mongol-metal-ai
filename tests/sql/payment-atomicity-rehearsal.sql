-- Synthetic atomic payment/idempotency rehearsal.
-- TEMP tables only; transaction is rolled back. No production schema/data is touched.
begin;

create temporary table payment_orders_rehearsal (
  id bigint primary key,
  unpaid_balance numeric(14,2) not null
) on commit drop;

create temporary table payment_receipts_rehearsal (
  owner_user_id uuid not null,
  actor_user_id uuid not null,
  request_id uuid not null,
  order_id bigint not null,
  payload_fingerprint text not null,
  response jsonb,
  completed_at timestamptz,
  primary key (owner_user_id, actor_user_id, request_id)
) on commit drop;

create temporary table payment_finance_rehearsal (
  id bigint generated always as identity primary key,
  order_id bigint not null,
  amount numeric(14,2) not null
) on commit drop;

create temporary table payment_history_rehearsal (
  id bigint generated always as identity primary key,
  order_id bigint not null,
  event_type text not null,
  amount numeric(14,2) not null
) on commit drop;

insert into pg_temp.payment_orders_rehearsal values (27, 500000.00);

do $$
declare
  v_owner uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_actor uuid := '11111111-1111-4111-8111-111111111111';
  v_request uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_fingerprint text := 'order=27|amount=100000.00|date=2026-12-05|description=advance';
  v_response jsonb := '{"success":true,"amount":"100000.00","unpaid_balance":"400000.00"}'::jsonb;
  v_existing pg_temp.payment_receipts_rehearsal%rowtype;
  v_before_finance integer;
  v_before_history integer;
  v_before_balance numeric;
begin
  -- Simulate a failure after claim, finance and balance writes but before history succeeds.
  begin
    insert into pg_temp.payment_receipts_rehearsal
      (owner_user_id, actor_user_id, request_id, order_id, payload_fingerprint)
    values (v_owner, v_actor, v_request, 27, v_fingerprint);

    insert into pg_temp.payment_finance_rehearsal(order_id, amount)
      values (27, 100000.00);

    update pg_temp.payment_orders_rehearsal
       set unpaid_balance = unpaid_balance - 100000.00
     where id = 27;

    raise exception 'simulated history insert failure';
  exception when others then
    -- PL/pgSQL exception block rolls back every statement in this inner block.
    null;
  end;

  if exists (select 1 from pg_temp.payment_receipts_rehearsal
              where owner_user_id=v_owner and actor_user_id=v_actor and request_id=v_request)
     or exists (select 1 from pg_temp.payment_finance_rehearsal where order_id=27)
     or (select unpaid_balance from pg_temp.payment_orders_rehearsal where id=27) <> 500000.00
     or exists (select 1 from pg_temp.payment_history_rehearsal where order_id=27) then
    raise exception 'atomic rollback failed: partial payment state remains';
  end if;

  -- Successful first submission: claim + finance + balance + history + stored response.
  insert into pg_temp.payment_receipts_rehearsal
    (owner_user_id, actor_user_id, request_id, order_id, payload_fingerprint)
  values (v_owner, v_actor, v_request, 27, v_fingerprint);

  insert into pg_temp.payment_finance_rehearsal(order_id, amount)
    values (27, 100000.00);

  update pg_temp.payment_orders_rehearsal
     set unpaid_balance = unpaid_balance - 100000.00
   where id = 27;

  insert into pg_temp.payment_history_rehearsal(order_id, event_type, amount)
    values (27, 'payment_received', 100000.00);

  update pg_temp.payment_receipts_rehearsal
     set response = v_response, completed_at = now()
   where owner_user_id=v_owner and actor_user_id=v_actor and request_id=v_request;

  -- Retry same key and payload: read original response; do not run financial writes.
  select * into v_existing
    from pg_temp.payment_receipts_rehearsal
   where owner_user_id=v_owner and actor_user_id=v_actor and request_id=v_request;

  if v_existing.payload_fingerprint <> v_fingerprint
     or v_existing.response <> v_response
     or v_existing.completed_at is null then
    raise exception 'retry did not find original completed response';
  end if;

  select count(*) into v_before_finance from pg_temp.payment_finance_rehearsal;
  select count(*) into v_before_history from pg_temp.payment_history_rehearsal;
  select unpaid_balance into v_before_balance
    from pg_temp.payment_orders_rehearsal where id=27;

  -- The application replay branch intentionally skips all writes.
  if v_existing.payload_fingerprint = v_fingerprint and v_existing.response is not null then
    null;
  end if;

  if (select count(*) from pg_temp.payment_finance_rehearsal) <> v_before_finance
     or (select count(*) from pg_temp.payment_history_rehearsal) <> v_before_history
     or (select unpaid_balance from pg_temp.payment_orders_rehearsal where id=27) <> v_before_balance then
    raise exception 'same-key replay changed financial state';
  end if;

  -- Same key with a changed payload follows the conflict branch and performs no writes.
  if v_existing.payload_fingerprint = 'order=27|amount=200000.00|date=2026-12-05|description=advance' then
    raise exception 'changed payload unexpectedly matched';
  else
    -- The conflict response is generated without entering the payment mutation path.
    null;
  end if;

  if (select count(*) from pg_temp.payment_finance_rehearsal) <> 1
     or (select count(*) from pg_temp.payment_history_rehearsal) <> 1
     or (select unpaid_balance from pg_temp.payment_orders_rehearsal where id=27) <> 400000.00 then
    raise exception 'changed-payload conflict altered financial state';
  end if;
end;
$$;

rollback;
