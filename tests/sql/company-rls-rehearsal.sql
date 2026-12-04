-- Synthetic multi-tenant RLS rehearsal.
-- Runs only in the disposable PostgreSQL service used by GitHub Actions.
-- No Supabase project, production schema, or customer data is touched.

begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end
$$;

create schema if not exists auth;
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create schema tenant_rehearsal;
grant usage on schema auth, tenant_rehearsal to authenticated;
grant execute on function auth.uid() to authenticated;

create table tenant_rehearsal.companies (
  id uuid primary key,
  status text not null check (status in ('pending','active','suspended','closed'))
);

create table tenant_rehearsal.company_members (
  company_id uuid not null references tenant_rehearsal.companies(id),
  user_id uuid not null,
  role text not null check (role in ('owner','company_admin','manager','accountant','employee','viewer')),
  status text not null check (status in ('invited','active','disabled')),
  permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions) = 'object'),
  primary key (company_id, user_id)
);

create table tenant_rehearsal.orders (
  id uuid primary key,
  company_id uuid not null references tenant_rehearsal.companies(id),
  total numeric not null
);

insert into tenant_rehearsal.companies (id,status) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','active'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','active'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','suspended'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','active');

insert into tenant_rehearsal.company_members (company_id,user_id,role,status,permissions) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','owner','active',
   '{"orders.read":true,"orders.create":true,"orders.update":true}'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','owner','active',
   '{"orders.read":true,"orders.update":true}'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','11111111-1111-4111-8111-111111111111','employee','active',
   '{"orders.read":true}'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','11111111-1111-4111-8111-111111111111','employee','active',
   '{"orders.read":"true","orders.update":1}');

insert into tenant_rehearsal.orders (id,company_id,total) values
  ('a1000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',1200000),
  ('b2000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',900000),
  ('c3000000-0000-4000-8000-000000000003','cccccccc-cccc-4ccc-8ccc-cccccccccccc',700000),
  ('d4000000-0000-4000-8000-000000000004','dddddddd-dddd-4ddd-8ddd-dddddddddddd',500000);

alter table tenant_rehearsal.companies enable row level security;
alter table tenant_rehearsal.company_members enable row level security;
alter table tenant_rehearsal.orders enable row level security;

create policy company_member_reads_own_company
on tenant_rehearsal.companies
for select to authenticated
using (
  status = 'active'
  and exists (
    select 1 from tenant_rehearsal.company_members m
    where m.company_id = companies.id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  )
);

create policy member_reads_self
on tenant_rehearsal.company_members
for select to authenticated
using (user_id = (select auth.uid()));

create policy member_reads_own_company_orders
on tenant_rehearsal.orders
for select to authenticated
using (
  exists (
    select 1
    from tenant_rehearsal.company_members m
    join tenant_rehearsal.companies c on c.id = m.company_id
    where m.company_id = orders.company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and c.status = 'active'
      and m.permissions -> 'orders.read' = 'true'::jsonb
  )
);

create policy member_creates_own_company_orders
on tenant_rehearsal.orders
for insert to authenticated
with check (
  exists (
    select 1
    from tenant_rehearsal.company_members m
    join tenant_rehearsal.companies c on c.id = m.company_id
    where m.company_id = orders.company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and c.status = 'active'
      and m.permissions -> 'orders.create' = 'true'::jsonb
  )
);

create policy member_updates_own_company_orders
on tenant_rehearsal.orders
for update to authenticated
using (
  exists (
    select 1
    from tenant_rehearsal.company_members m
    join tenant_rehearsal.companies c on c.id = m.company_id
    where m.company_id = orders.company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and c.status = 'active'
      and m.permissions -> 'orders.update' = 'true'::jsonb
  )
)
with check (
  exists (
    select 1
    from tenant_rehearsal.company_members m
    join tenant_rehearsal.companies c on c.id = m.company_id
    where m.company_id = orders.company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and c.status = 'active'
      and m.permissions -> 'orders.update' = 'true'::jsonb
  )
);

grant select on tenant_rehearsal.companies, tenant_rehearsal.company_members, tenant_rehearsal.orders to authenticated;
grant insert, update on tenant_rehearsal.orders to authenticated;
-- Deliberately no INSERT/UPDATE/DELETE grant on company_members.

set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);

do $$
declare
  n integer;
begin
  select count(*) into n from tenant_rehearsal.companies;
  if n <> 2 then raise exception 'tenant isolation failed: expected two active companies with memberships, got %', n; end if;

  select count(*) into n from tenant_rehearsal.company_members;
  if n <> 3 then raise exception 'membership self-read scope failed: expected three own memberships, got %', n; end if;

  select count(*) into n from tenant_rehearsal.orders;
  if n <> 1 then raise exception 'orders RLS/capability scope failed: expected one visible order, got %', n; end if;

  if exists (select 1 from tenant_rehearsal.orders where id='b2000000-0000-4000-8000-000000000002') then
    raise exception 'cross-company guessed order ID was visible';
  end if;

  update tenant_rehearsal.orders
    set total = 1300000
    where id='b2000000-0000-4000-8000-000000000002';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'cross-company order update unexpectedly affected % rows', n; end if;

  update tenant_rehearsal.orders
    set total = 1250000
    where id='a1000000-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'authorized same-company update failed'; end if;

  begin
    insert into tenant_rehearsal.orders (id,company_id,total)
    values ('e5000000-0000-4000-8000-000000000005','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',1);
    raise exception 'forged cross-company INSERT unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;

  begin
    update tenant_rehearsal.orders
      set company_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      where id='a1000000-0000-4000-8000-000000000001';
    raise exception 'tenant reassignment unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;

  begin
    update tenant_rehearsal.company_members
      set role='owner', permissions='{"orders.read":true,"orders.update":true,"finance.read":true}'
      where company_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        and user_id=(select auth.uid());
    raise exception 'self-elevation unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;

  if has_table_privilege(current_user,'tenant_rehearsal.company_members','UPDATE') then
    raise exception 'authenticated unexpectedly has membership UPDATE grant';
  end if;

  if exists (select 1 from tenant_rehearsal.orders where company_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc') then
    raise exception 'suspended company order was visible';
  end if;

  if exists (select 1 from tenant_rehearsal.orders where company_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd') then
    raise exception 'non-boolean capability unexpectedly granted read access';
  end if;
end
$$;

reset role;

do $$
begin
  begin
    insert into tenant_rehearsal.company_members (company_id,user_id,role,status)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333','platform_admin','active');
    raise exception 'platform_admin unexpectedly accepted as a company role';
  exception when check_violation then
    null;
  end;
end
$$;

rollback;
