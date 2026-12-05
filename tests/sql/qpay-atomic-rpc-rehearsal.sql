-- SYNTHETIC ONLY. Isolated database is provisioned by CI for this script. Runs in an isolated CI PostgreSQL database and rolls back.
-- This compiles and exercises the QPay RPC draft against a minimal schema
-- matching the live columns used by the function. It does not connect to Supabase.

begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end
$$;

create schema if not exists auth;

create table public.orders (
  id bigint primary key,
  user_id uuid not null,
  status text,
  price numeric,
  unpaid_balance numeric,
  assigned_to uuid
);

create table public.admin_users (
  user_id uuid not null,
  owner_user_id uuid not null,
  role text not null,
  can_receive_payments boolean not null default false
);

create table public.finance_entries (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  created_by uuid,
  order_id bigint,
  entry_type text not null,
  amount numeric not null,
  category text not null,
  description text,
  entry_date date not null default current_date,
  payment_method text,
  constraint finance_entries_one_income_per_order
    unique (user_id, order_id, category)
);

create table public.order_history (
  id bigint generated always as identity primary key,
  order_id bigint not null,
  user_id uuid not null,
  actor_user_id uuid,
  event_type text not null,
  old_values jsonb,
  new_values jsonb,
  created_at timestamptz not null default now()
);

create table public.qpay_invoice_intents (
  id uuid primary key,
  owner_user_id uuid not null,
  order_id bigint not null,
  actor_user_id uuid not null,
  request_id uuid not null,
  payload_fingerprint text not null,
  sender_invoice_no text not null,
  qpay_invoice_id text,
  amount_mnt bigint not null,
  currency text not null default 'MNT',
  status text not null default 'creating',
  expires_at timestamptz,
  verified_payment_id text,
  paid_amount_mnt bigint,
  verified_payment_date date,
  payment_result jsonb,
  review_reason_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index qpay_intents_verified_payment_uidx
  on public.qpay_invoice_intents(verified_payment_id)
  where verified_payment_id is not null;

-- Match the live finance uniqueness behavior, but keep test rows isolated.
create unique index qpay_finance_one_income_per_order
  on public.finance_entries(user_id, order_id, category)
  where entry_type = 'income' and order_id is not null;

grant usage on schema public to service_role;
grant select, insert, update on public.orders, public.admin_users,
  public.finance_entries, public.order_history, public.qpay_invoice_intents
  to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Install the draft function in this temporary database only.
\i docs/QPAY_ATOMIC_FINANCE_RPC_DRAFT.sql

insert into public.admin_users(user_id, owner_user_id, role, can_receive_payments)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'admin', true),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'employee', true);

insert into public.orders(id, user_id, status, price, unpaid_balance, assigned_to)
values
  (101, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Захиалга', 1000000, 1000000, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'),
  (102, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Дууссан', 500000, 200000, null),
  (103, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Захиалга', 500000, 500000, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd');

insert into public.qpay_invoice_intents(
  id, owner_user_id, order_id, actor_user_id, request_id,
  payload_fingerprint, sender_invoice_no, qpay_invoice_id, amount_mnt, currency, status
)
values
  ('11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 101,
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '21111111-1111-4111-8111-111111111111',
   'fp-active-400k', 'MM-101-A', 'QP-INV-101-A', 400000, 'MNT', 'pending'),
  ('12222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 101,
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '22222222-2222-4222-8222-222222222222',
   'fp-overpay-700k', 'MM-101-B', 'QP-INV-101-B', 700000, 'MNT', 'pending'),
  ('13333333-3333-4333-8333-333333333333', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 102,
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '23333333-3333-4333-8333-333333333333',
   'fp-completed-200k', 'MM-102-A', 'QP-INV-102-A', 200000, 'MNT', 'pending'),
  ('14444444-4444-4444-8444-444444444444', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 103,
   'cccccccc-cccc-4ccc-8ccc-cccccccccccc', '24444444-4444-4444-8444-444444444444',
   'fp-unassigned-100k', 'MM-103-A', 'QP-INV-103-A', 100000, 'MNT', 'pending');

-- Only the service role can execute the RPC.
do $$
begin
  if not has_function_privilege('service_role',
       'public.record_qpay_verified_payment(uuid,uuid,text,text,bigint,text,date)', 'EXECUTE') then
    raise exception 'service_role is missing RPC EXECUTE';
  end if;
  if has_function_privilege('anon',
       'public.record_qpay_verified_payment(uuid,uuid,text,text,bigint,text,date)', 'EXECUTE')
     or has_function_privilege('authenticated',
       'public.record_qpay_verified_payment(uuid,uuid,text,text,bigint,text,date)', 'EXECUTE') then
    raise exception 'Browser roles unexpectedly have RPC EXECUTE';
  end if;
end
$$;

set role service_role;

-- Active order: first verified payment records one QPay aggregate row and balance.
select public.record_qpay_verified_payment(
  '11111111-1111-4111-8111-111111111111',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'QP-INV-101-A', 'QP-PAY-101-A', 400000, 'MNT', date '2026-12-05'
);

-- Exact replay returns the stored result and does not duplicate finance/history.
select public.record_qpay_verified_payment(
  '11111111-1111-4111-8111-111111111111',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'QP-INV-101-A', 'QP-PAY-101-A', 400000, 'MNT', date '2026-12-05'
);

-- Completed order: final remaining payment closes unpaid_balance.
select public.record_qpay_verified_payment(
  '13333333-3333-4333-8333-333333333333',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'QP-INV-102-A', 'QP-PAY-102-A', 200000, 'MNT', date '2026-12-05'
);

-- Employee is payment-enabled but is not assigned to order 103: must fail.
do $$
begin
  begin
    perform public.record_qpay_verified_payment(
      '14444444-4444-4444-8444-444444444444',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'QP-INV-103-A', 'QP-PAY-103-A', 100000, 'MNT', date '2026-12-05'
    );
    raise exception 'Unassigned employee unexpectedly recorded payment';
  exception
    when others then
      if sqlerrm = 'Unassigned employee unexpectedly recorded payment' then
        raise;
      end if;
  end;
end
$$;

-- Overpayment is review_required; it must not mutate finance or order balance.
select public.record_qpay_verified_payment(
  '12222222-2222-4222-8222-222222222222',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'QP-INV-101-B', 'QP-PAY-101-B', 700000, 'MNT', date '2026-12-05'
);

reset role;

do $$
declare
  v_count integer;
  v_amount numeric;
  v_balance numeric;
  v_status text;
begin
  select count(*), coalesce(sum(amount), 0)
    into v_count, v_amount
    from public.finance_entries
   where order_id = 101 and payment_method = 'QPay';
  if v_count <> 1 or v_amount <> 400000 then
    raise exception 'Active QPay payment aggregate/replay assertion failed';
  end if;

  select unpaid_balance into v_balance from public.orders where id = 101;
  if v_balance <> 600000 then
    raise exception 'Active order unpaid balance assertion failed: %', v_balance;
  end if;

  select count(*) into v_count
    from public.order_history
   where order_id = 101 and event_type = 'payment_received';
  if v_count <> 1 then
    raise exception 'Exact replay duplicated payment history';
  end if;

  select status into v_status from public.qpay_invoice_intents
   where id = '12222222-2222-4222-8222-222222222222';
  if v_status <> 'review_required' then
    raise exception 'Overpayment was not marked review_required';
  end if;

  select unpaid_balance into v_balance from public.orders where id = 102;
  if v_balance <> 0 then
    raise exception 'Completed order balance was not cleared';
  end if;

  select count(*) into v_count
    from public.finance_entries
   where order_id = 102
     and category = 'QPay үлдэгдэл төлбөрийн орлого'
     and amount = 200000;
  if v_count <> 1 then
    raise exception 'Completed-order QPay final-balance category assertion failed';
  end if;

  select count(*) into v_count
    from public.finance_entries
   where order_id = 103;
  if v_count <> 0 then
    raise exception 'Unassigned employee created a finance entry';
  end if;
end
$$;

rollback;
