-- SYNTHETIC CI DATABASE ONLY. Dedicated disposable database.
do $$
begin
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
create table public.orders (id bigint primary key, user_id uuid not null, status text, price numeric, unpaid_balance numeric, assigned_to uuid);
create table public.admin_users (user_id uuid not null, owner_user_id uuid not null, role text not null, can_receive_payments boolean not null default false);
create table public.finance_entries (id bigint generated always as identity primary key, user_id uuid not null, order_id bigint, entry_type text not null, amount numeric not null);
create table public.qpay_invoice_intents (
 id uuid primary key default gen_random_uuid(), owner_user_id uuid not null, order_id bigint not null,
 actor_user_id uuid not null, request_id uuid not null, payload_fingerprint text not null,
 sender_invoice_no text not null, qpay_invoice_id text, amount_mnt bigint not null,
 currency text not null default 'MNT', status text not null default 'creating',
 expires_at timestamptz, verified_payment_id text, paid_amount_mnt bigint,
 verified_payment_date date, payment_result jsonb, review_reason_code text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(owner_user_id, actor_user_id, request_id), unique(sender_invoice_no)
);
grant usage on schema public to service_role;
grant select, insert, update on public.orders, public.admin_users, public.finance_entries, public.qpay_invoice_intents to service_role;
grant usage, select on all sequences in schema public to service_role;
\i docs/QPAY_RESERVED_INVOICE_INTENT_RPC_DRAFT.sql
insert into public.admin_users(user_id,owner_user_id,role,can_receive_payments)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','admin',true);
insert into public.orders(id,user_id,status,price,unpaid_balance)
values (777,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Баталгаажсан',300000,300000);
