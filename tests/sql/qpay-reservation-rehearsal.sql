-- SYNTHETIC ONLY. Isolated CI database; transaction rolls back.
-- Exercises the draft RPC's reservation, idempotent replay and safe release.
begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;

create table public.orders (
  id bigint primary key, user_id uuid not null, status text,
  price numeric, unpaid_balance numeric, assigned_to uuid
);
create table public.admin_users (
  user_id uuid not null, owner_user_id uuid not null,
  role text not null, can_receive_payments boolean not null default false
);
create table public.finance_entries (
  id bigint generated always as identity primary key,
  user_id uuid not null, order_id bigint, entry_type text not null, amount numeric not null
);
create table public.qpay_invoice_intents (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null, order_id bigint not null, actor_user_id uuid not null,
  request_id uuid not null, payload_fingerprint text not null, sender_invoice_no text not null,
  qpay_invoice_id text, amount_mnt bigint not null, currency text not null default 'MNT',
  status text not null default 'creating', expires_at timestamptz,
  verified_payment_id text, paid_amount_mnt bigint, verified_payment_date date,
  payment_result jsonb, review_reason_code text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(owner_user_id, actor_user_id, request_id), unique(sender_invoice_no)
);
grant usage on schema public to service_role;
grant select, insert, update on public.orders, public.admin_users,
  public.finance_entries, public.qpay_invoice_intents to service_role;
grant usage, select on all sequences in schema public to service_role;

\i docs/QPAY_RESERVED_INVOICE_INTENT_RPC_DRAFT.sql

insert into public.admin_users(user_id,owner_user_id,role,can_receive_payments)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','admin',true);
insert into public.orders(id,user_id,status,price,unpaid_balance)
values (501,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Баталгаажсан',300000,300000);

set role service_role;

do $$
declare
  first_result jsonb;
  replay_result jsonb;
  second_result jsonb;
  after_release jsonb;
begin
  first_result := public.create_qpay_invoice_intent_reserved(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',501,
    '11111111-1111-4111-8111-111111111111',
    'fingerprint-200k-a','MM-501-A',200000
  );
  if first_result->>'ok' <> 'true' or first_result->>'created' <> 'true' then
    raise exception 'First reservation was not created: %', first_result;
  end if;

  replay_result := public.create_qpay_invoice_intent_reserved(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',501,
    '11111111-1111-4111-8111-111111111111',
    'fingerprint-200k-a','MM-501-A',200000
  );
  if replay_result->>'ok' <> 'true' or replay_result->>'created' <> 'false' then
    raise exception 'Exact replay did not return existing reservation: %', replay_result;
  end if;

  second_result := public.create_qpay_invoice_intent_reserved(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',501,
    '22222222-2222-4222-8222-222222222222',
    'fingerprint-200k-b','MM-501-B',200000
  );
  if second_result->>'ok' <> 'false'
     or second_result->>'reason' <> 'insufficient_available_balance' then
    raise exception 'Distinct request over-reserved balance: %', second_result;
  end if;

  -- Uncertain invoice remains reserved while it needs reconciliation.
  update public.qpay_invoice_intents set status='review_required'
   where request_id='11111111-1111-4111-8111-111111111111';
  second_result := public.create_qpay_invoice_intent_reserved(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',501,
    '33333333-3333-4333-8333-333333333333',
    'fingerprint-200k-c','MM-501-C',200000
  );
  if second_result->>'reason' <> 'insufficient_available_balance' then
    raise exception 'review_required intent did not retain reservation: %', second_result;
  end if;

  -- Only a reconciled terminal state releases the reservation.
  update public.qpay_invoice_intents set status='expired'
   where request_id='11111111-1111-4111-8111-111111111111';
  after_release := public.create_qpay_invoice_intent_reserved(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',501,
    '44444444-4444-4444-8444-444444444444',
    'fingerprint-200k-d','MM-501-D',200000
  );
  if after_release->>'ok' <> 'true' or after_release->>'created' <> 'true' then
    raise exception 'Reconciled expiry did not release reservation: %', after_release;
  end if;
end $$;

reset role;
rollback;
