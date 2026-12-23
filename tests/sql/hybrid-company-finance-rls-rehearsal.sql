-- Synthetic hybrid-company finance RLS rehearsal.
-- Contract test only: this deliberately isolated schema is NOT a recovered
-- copy of the live Supabase schema and proves no production policy behavior.
-- Runs in the disposable PostgreSQL service used by GitHub Actions.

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

create schema finance_hybrid_rehearsal;
grant usage on schema auth, finance_hybrid_rehearsal to authenticated;
grant execute on function auth.uid() to authenticated;

create table finance_hybrid_rehearsal.companies (
  id uuid primary key,
  status text not null check (status in ('active','suspended'))
);

create table finance_hybrid_rehearsal.company_members (
  company_id uuid not null references finance_hybrid_rehearsal.companies(id),
  user_id uuid not null,
  role text not null check (role in ('owner','accountant','employee')),
  status text not null check (status in ('active','disabled')),
  permissions jsonb not null default '{}'::jsonb
    check (jsonb_typeof(permissions) = 'object'),
  primary key (company_id, user_id)
);

create table finance_hybrid_rehearsal.orders (
  id bigint primary key,
  company_id uuid not null references finance_hybrid_rehearsal.companies(id),
  unique (id, company_id)
);

create table finance_hybrid_rehearsal.finance_entries (
  id bigint generated always as identity primary key,
  company_id uuid not null references finance_hybrid_rehearsal.companies(id),
  order_id bigint,
  entry_type text not null check (entry_type in ('income','expense')),
  amount numeric(14,2) not null check (amount > 0),
  description text,
  actor_user_id uuid not null,
  created_by uuid not null,
  updated_by uuid,
  created_at timestamptz not null default now(),
  constraint finance_entry_order_same_company_fk
    foreign key (order_id, company_id)
    references finance_hybrid_rehearsal.orders(id, company_id)
);

insert into finance_hybrid_rehearsal.companies (id,status) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','active'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','active');

insert into finance_hybrid_rehearsal.orders (id,company_id) values
  (27,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  (52,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

insert into finance_hybrid_rehearsal.company_members
  (company_id,user_id,role,status,permissions)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   '11111111-1111-4111-8111-111111111111','owner','active',
   '{"finance.read":true,"finance.create":true,"finance.update":true,"finance.delete":true}'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   '22222222-2222-4222-8222-222222222222','employee','active',
   '{"finance.read":true,"finance.create":true,"finance.update":false,"finance.delete":false}'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   '33333333-3333-4333-8333-333333333333','owner','active',
   '{"finance.read":true,"finance.create":true,"finance.update":true,"finance.delete":true}');

insert into finance_hybrid_rehearsal.finance_entries
  (company_id,order_id,entry_type,amount,description,actor_user_id,created_by)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',27,'income',100000.00,
   'Seeded company receipt',
   '11111111-1111-4111-8111-111111111111',
   '11111111-1111-4111-8111-111111111111'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',52,'income',50000.00,
   'Other company receipt',
   '33333333-3333-4333-8333-333333333333',
   '33333333-3333-4333-8333-333333333333');

alter table finance_hybrid_rehearsal.companies enable row level security;
alter table finance_hybrid_rehearsal.company_members enable row level security;
alter table finance_hybrid_rehearsal.finance_entries enable row level security;

create policy active_company_member_reads_company
on finance_hybrid_rehearsal.companies
for select to authenticated
using (
  status = 'active'
  and exists (
    select 1 from finance_hybrid_rehearsal.company_members m
    where m.company_id = companies.id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  )
);

create policy member_reads_own_membership
on finance_hybrid_rehearsal.company_members
for select to authenticated
using (user_id = (select auth.uid()));

create policy finance_read_within_company
on finance_hybrid_rehearsal.finance_entries
for select to authenticated
using (
  exists (
    select 1
    from finance_hybrid_rehearsal.company_members m
    join finance_hybrid_rehearsal.companies c on c.id = m.company_id
    where m.company_id = finance_entries.company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and c.status = 'active'
      and m.permissions -> 'finance.read' = 'true'::jsonb
  )
);

create policy finance_insert_with_actor_attribution
on finance_hybrid_rehearsal.finance_entries
for insert to authenticated
with check (
  actor_user_id = (select auth.uid())
  and created_by = (select auth.uid())
  and exists (
    select 1
    from finance_hybrid_rehearsal.company_members m
    join finance_hybrid_rehearsal.companies c on c.id = m.company_id
    where m.company_id = finance_entries.company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and c.status = 'active'
      and m.permissions -> 'finance.create' = 'true'::jsonb
  )
);

create policy finance_update_within_company
on finance_hybrid_rehearsal.finance_entries
for update to authenticated
using (
  exists (
    select 1
    from finance_hybrid_rehearsal.company_members m
    join finance_hybrid_rehearsal.companies c on c.id = m.company_id
    where m.company_id = finance_entries.company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and c.status = 'active'
      and m.permissions -> 'finance.update' = 'true'::jsonb
  )
)
with check (
  updated_by = (select auth.uid())
  and exists (
    select 1
    from finance_hybrid_rehearsal.company_members m
    join finance_hybrid_rehearsal.companies c on c.id = m.company_id
    where m.company_id = finance_entries.company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and c.status = 'active'
      and m.permissions -> 'finance.update' = 'true'::jsonb
  )
);

create policy finance_delete_within_company
on finance_hybrid_rehearsal.finance_entries
for delete to authenticated
using (
  exists (
    select 1
    from finance_hybrid_rehearsal.company_members m
    join finance_hybrid_rehearsal.companies c on c.id = m.company_id
    where m.company_id = finance_entries.company_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and c.status = 'active'
      and m.permissions -> 'finance.delete' = 'true'::jsonb
  )
);

grant select on finance_hybrid_rehearsal.companies,
  finance_hybrid_rehearsal.company_members,
  finance_hybrid_rehearsal.finance_entries to authenticated;
grant insert on finance_hybrid_rehearsal.finance_entries to authenticated;
-- Keep the actor and creator identity immutable through column-level grants.
grant update (amount, description, updated_by)
  on finance_hybrid_rehearsal.finance_entries to authenticated;
grant delete on finance_hybrid_rehearsal.finance_entries to authenticated;
grant usage, select on sequence finance_hybrid_rehearsal.finance_entries_id_seq
  to authenticated;

-- Employee can read the company ledger and create an entry attributed to self,
-- but cannot forge another actor, update or delete existing ledger rows.
set role authenticated;
select set_config('request.jwt.claim.sub',
  '22222222-2222-4222-8222-222222222222', true);

do $$
declare
  n integer;
  new_id bigint;
begin
  select count(*) into n
  from finance_hybrid_rehearsal.finance_entries;
  if n <> 1 then
    raise exception 'employee company-wide finance read failed: expected one visible row, got %', n;
  end if;

  insert into finance_hybrid_rehearsal.finance_entries
    (company_id,order_id,entry_type,amount,description,actor_user_id,created_by)
  values
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',27,'income',25000.00,
     'Employee received advance',
     (select auth.uid()),(select auth.uid()))
  returning id into new_id;

  if not exists (
    select 1 from finance_hybrid_rehearsal.finance_entries
    where id = new_id
      and actor_user_id = (select auth.uid())
      and created_by = (select auth.uid())
  ) then
    raise exception 'employee transaction actor attribution was not persisted';
  end if;

  begin
    insert into finance_hybrid_rehearsal.finance_entries
      (company_id,order_id,entry_type,amount,description,actor_user_id,created_by)
    values
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',27,'income',1,
       'Forged actor',
       '11111111-1111-4111-8111-111111111111',(select auth.uid()));
    raise exception 'forged actor INSERT unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into finance_hybrid_rehearsal.finance_entries
      (company_id,order_id,entry_type,amount,description,actor_user_id,created_by)
    values
      ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',52,'income',1,
       'Cross-company insert',
       (select auth.uid()),(select auth.uid()));
    raise exception 'cross-company INSERT unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into finance_hybrid_rehearsal.finance_entries
      (company_id,order_id,entry_type,amount,description,actor_user_id,created_by)
    values
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',52,'income',1,
       'Cross-company order association',
       (select auth.uid()),(select auth.uid()));
    raise exception 'cross-company order association unexpectedly succeeded';
  exception when foreign_key_violation then
    null;
  end;

  update finance_hybrid_rehearsal.finance_entries
    set amount = amount + 1, updated_by = (select auth.uid())
    where company_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'employee without finance.update changed % rows', n;
  end if;

  delete from finance_hybrid_rehearsal.finance_entries
    where company_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'employee without finance.delete removed % rows', n;
  end if;

  if has_column_privilege(current_user,
      'finance_hybrid_rehearsal.finance_entries','actor_user_id','UPDATE')
     or has_column_privilege(current_user,
      'finance_hybrid_rehearsal.finance_entries','created_by','UPDATE') then
    raise exception 'employee unexpectedly has UPDATE privilege on actor identity columns';
  end if;
end
$$;

reset role;

-- Company owner can administer the consolidated ledger but still cannot
-- rewrite the immutable actor/creator identity columns.
set role authenticated;
select set_config('request.jwt.claim.sub',
  '11111111-1111-4111-8111-111111111111', true);

do $$
declare
  n integer;
begin
  select count(*) into n
  from finance_hybrid_rehearsal.finance_entries;
  if n <> 2 then
    raise exception 'owner did not see all company ledger entries; expected 2, got %', n;
  end if;

  update finance_hybrid_rehearsal.finance_entries
    set amount = amount + 100, updated_by = (select auth.uid())
    where company_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  get diagnostics n = row_count;
  if n <> 2 then
    raise exception 'company owner update scope failed; expected 2 rows, got %', n;
  end if;

  delete from finance_hybrid_rehearsal.finance_entries
    where description = 'Employee received advance';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'company owner delete capability failed; expected 1 row, got %', n;
  end if;

  if exists (
    select 1 from finance_hybrid_rehearsal.finance_entries
    where company_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  ) then
    raise exception 'company owner could see another company ledger';
  end if;
end
$$;

reset role;

-- Revoked create capability must block new entries without changing actor identity.
update finance_hybrid_rehearsal.company_members
set permissions = permissions || '{"finance.create":false}'::jsonb
where company_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  and user_id = '22222222-2222-4222-8222-222222222222';

set role authenticated;
select set_config('request.jwt.claim.sub',
  '22222222-2222-4222-8222-222222222222', true);

do $$
begin
  begin
    insert into finance_hybrid_rehearsal.finance_entries
      (company_id,order_id,entry_type,amount,description,actor_user_id,created_by)
    values
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',27,'income',10,
       'Create permission revoked',
       (select auth.uid()),(select auth.uid()));
    raise exception 'INSERT unexpectedly succeeded after finance.create was revoked';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

reset role;

-- Disable the employee membership. Existing ledger attribution remains intact,
-- while the former employee can no longer read or create company finance rows.
update finance_hybrid_rehearsal.company_members
set status = 'disabled'
where company_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  and user_id = '22222222-2222-4222-8222-222222222222';

insert into finance_hybrid_rehearsal.finance_entries
  (company_id,order_id,entry_type,amount,description,actor_user_id,created_by)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',27,'income',7500,
   'Historical employee attribution after revocation',
   '22222222-2222-4222-8222-222222222222',
   '22222222-2222-4222-8222-222222222222');

set role authenticated;
select set_config('request.jwt.claim.sub',
  '22222222-2222-4222-8222-222222222222', true);

do $$
declare
  n integer;
begin
  select count(*) into n
  from finance_hybrid_rehearsal.finance_entries;
  if n <> 0 then
    raise exception 'disabled employee can still read % finance rows', n;
  end if;

  begin
    insert into finance_hybrid_rehearsal.finance_entries
      (company_id,order_id,entry_type,amount,description,actor_user_id,created_by)
    values
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',27,'income',10,
       'Disabled employee insert',
       (select auth.uid()),(select auth.uid()));
    raise exception 'disabled employee INSERT unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

reset role;

do $$
begin
  if not exists (
    select 1 from finance_hybrid_rehearsal.finance_entries
    where description = 'Historical employee attribution after revocation'
      and actor_user_id = '22222222-2222-4222-8222-222222222222'
      and created_by = '22222222-2222-4222-8222-222222222222'
  ) then
    raise exception 'historical actor attribution changed after membership revocation';
  end if;
end
$$;

-- A suspended company has no visible finance ledger and cannot accept new rows.
update finance_hybrid_rehearsal.companies
set status = 'suspended'
where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

set role authenticated;
select set_config('request.jwt.claim.sub',
  '33333333-3333-4333-8333-333333333333', true);

do $$
declare
  n integer;
begin
  select count(*) into n
  from finance_hybrid_rehearsal.finance_entries;
  if n <> 0 then
    raise exception 'owner of suspended company can still read % finance rows', n;
  end if;

  begin
    insert into finance_hybrid_rehearsal.finance_entries
      (company_id,order_id,entry_type,amount,description,actor_user_id,created_by)
    values
      ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',52,'income',10,
       'Suspended company insert',
       (select auth.uid()),(select auth.uid()));
    raise exception 'suspended company INSERT unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

reset role;

rollback;
