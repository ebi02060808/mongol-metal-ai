-- Synthetic payment idempotency rehearsal. TEMP object only; no production schema/data.
begin;
create temporary table payment_request_receipts_rehearsal (
  actor_user_id uuid not null,
  request_id uuid not null,
  order_id bigint not null,
  payload_fingerprint text not null,
  status text not null check (status in ('processing', 'completed')),
  response jsonb,
  primary key (actor_user_id, request_id)
) on commit drop;

do $$
declare
  a uuid := '11111111-1111-4111-8111-111111111111';
  b uuid := '22222222-2222-4222-8222-222222222222';
  r uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  r2 uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  inserted_id uuid;
  receipt payment_request_receipts_rehearsal%rowtype;
begin
  insert into pg_temp.payment_request_receipts_rehearsal
    values (a,r,27,'order=27|amount=1200000.00|date=2026-12-05','completed',
      '{"success":true,"amount":"1200000.00","unpaid_balance":"800000.00"}'::jsonb)
    on conflict (actor_user_id,request_id) do nothing returning request_id into inserted_id;
  if inserted_id is distinct from r then raise exception 'first claim not inserted'; end if;

  -- Same actor + request ID retry: unique key prevents a second receipt.
  insert into pg_temp.payment_request_receipts_rehearsal
    values (a,r,27,'order=27|amount=1200000.00|date=2026-12-05','processing',null)
    on conflict (actor_user_id,request_id) do nothing returning request_id into inserted_id;
  if inserted_id is not null then raise exception 'duplicate retry inserted'; end if;

  select * into receipt from pg_temp.payment_request_receipts_rehearsal
   where actor_user_id=a and request_id=r;
  if receipt.payload_fingerprint <> 'order=27|amount=1200000.00|date=2026-12-05'
     or receipt.response->>'amount' <> '1200000.00'
     or receipt.status <> 'completed' then
    raise exception 'retry must return original completed result';
  end if;
  if receipt.payload_fingerprint = 'order=27|amount=1300000.00|date=2026-12-05' then
    raise exception 'changed payload must be treated as conflict';
  end if;

  -- A new request ID is a distinct installment; another actor is separately scoped.
  insert into pg_temp.payment_request_receipts_rehearsal
    values (a,r2,27,'order=27|amount=100000.00|date=2026-12-05','processing',null);
  insert into pg_temp.payment_request_receipts_rehearsal
    values (b,r,27,'order=27|amount=1200000.00|date=2026-12-05','processing',null);
  if (select count(*) from pg_temp.payment_request_receipts_rehearsal) <> 3 then
    raise exception 'expected three independently scoped requests';
  end if;
end;
$$;
rollback;
