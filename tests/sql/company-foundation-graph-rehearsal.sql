-- Company foundation graph rehearsal.
-- Disposable PostgreSQL only (GitHub Actions). No Supabase/production data or schema.
-- Models the proposed tenant boundary across business, finance, staff and Messenger rows.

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
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create schema tenant_foundation_rehearsal;
grant usage on schema auth, tenant_foundation_rehearsal to authenticated;
grant execute on function auth.uid() to authenticated;

create table tenant_foundation_rehearsal.companies (
  id uuid primary key,
  status text not null check (status in ('pending','active','suspended','closed'))
);
create table tenant_foundation_rehearsal.company_members (
  company_id uuid not null references tenant_foundation_rehearsal.companies(id),
  user_id uuid not null,
  role text not null check (role in ('owner','company_admin','manager','accountant','employee','viewer')),
  status text not null check (status in ('invited','active','disabled')),
  permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions)='object'),
  primary key(company_id,user_id)
);
create table tenant_foundation_rehearsal.company_integrations (
  id uuid primary key,
  company_id uuid not null references tenant_foundation_rehearsal.companies(id),
  provider text not null,
  page_id text not null,
  status text not null check (status in ('pending','active','disabled','error'))
);
create unique index one_active_page_one_company
  on tenant_foundation_rehearsal.company_integrations(provider,page_id)
  where status='active';
create table tenant_foundation_rehearsal.orders (
  id uuid primary key,
  company_id uuid not null references tenant_foundation_rehearsal.companies(id),
  customer_label text not null
);
create table tenant_foundation_rehearsal.finance_entries (
  id uuid primary key,
  company_id uuid not null references tenant_foundation_rehearsal.companies(id),
  order_id uuid references tenant_foundation_rehearsal.orders(id),
  amount numeric(14,2) not null check(amount>0)
);
create table tenant_foundation_rehearsal.order_history (
  id uuid primary key,
  company_id uuid not null references tenant_foundation_rehearsal.companies(id),
  order_id uuid not null references tenant_foundation_rehearsal.orders(id),
  event text not null
);
create table tenant_foundation_rehearsal.staff_assignments (
  company_id uuid not null references tenant_foundation_rehearsal.companies(id),
  user_id uuid not null,
  order_id uuid not null references tenant_foundation_rehearsal.orders(id),
  primary key(company_id,user_id,order_id)
);
create table tenant_foundation_rehearsal.messenger_sessions (
  id uuid primary key,
  company_id uuid not null references tenant_foundation_rehearsal.companies(id),
  integration_id uuid not null references tenant_foundation_rehearsal.company_integrations(id),
  page_id text not null,
  sender_id text not null
);
create table tenant_foundation_rehearsal.messenger_photos (
  id uuid primary key,
  company_id uuid not null references tenant_foundation_rehearsal.companies(id),
  session_id uuid not null references tenant_foundation_rehearsal.messenger_sessions(id),
  order_id uuid not null references tenant_foundation_rehearsal.orders(id),
  object_path text not null
);

insert into tenant_foundation_rehearsal.companies values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','active'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','active');
insert into tenant_foundation_rehearsal.company_members values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','owner','active',
  '{"orders.read":true,"orders.create":true,"orders.update":true,"finance.read":true,"staff.read":true,"messenger.read":true}'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','owner','active',
  '{"orders.read":true,"orders.create":true,"orders.update":true,"finance.read":true,"staff.read":true,"messenger.read":true}');
insert into tenant_foundation_rehearsal.company_integrations values
 ('ca000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','meta','page-a','active'),
 ('cb000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','meta','page-b','active');
insert into tenant_foundation_rehearsal.orders values
 ('a1000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','A order'),
 ('b2000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','B order');
insert into tenant_foundation_rehearsal.finance_entries values
 ('fa000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1000000-0000-4000-8000-000000000001',100),
 ('fb000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b2000000-0000-4000-8000-000000000002',200);
insert into tenant_foundation_rehearsal.order_history values
 ('4a000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1000000-0000-4000-8000-000000000001','created'),
 ('4b000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b2000000-0000-4000-8000-000000000002','created');
insert into tenant_foundation_rehearsal.staff_assignments values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','a1000000-0000-4000-8000-000000000001'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','b2000000-0000-4000-8000-000000000002');
insert into tenant_foundation_rehearsal.messenger_sessions values
 ('6a000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','ca000000-0000-4000-8000-000000000001','page-a','same-sender'),
 ('6b000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','cb000000-0000-4000-8000-000000000002','page-b','same-sender');
insert into tenant_foundation_rehearsal.messenger_photos values
 ('7a000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','6a000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','company-a/orders/a/photo.jpg'),
 ('7b000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','6b000000-0000-4000-8000-000000000002','b2000000-0000-4000-8000-000000000002','company-b/orders/b/photo.jpg');

-- Enforce same-company parent graph with composite uniqueness/FKs.
alter table tenant_foundation_rehearsal.orders add constraint orders_id_company_uk unique(id,company_id);
alter table tenant_foundation_rehearsal.finance_entries
  add constraint finance_order_company_fk foreign key(order_id,company_id)
  references tenant_foundation_rehearsal.orders(id,company_id);
alter table tenant_foundation_rehearsal.order_history
  add constraint history_order_company_fk foreign key(order_id,company_id)
  references tenant_foundation_rehearsal.orders(id,company_id);
alter table tenant_foundation_rehearsal.staff_assignments
  add constraint staff_order_company_fk foreign key(order_id,company_id)
  references tenant_foundation_rehearsal.orders(id,company_id);
alter table tenant_foundation_rehearsal.company_integrations add constraint integration_id_company_uk unique(id,company_id);
alter table tenant_foundation_rehearsal.messenger_sessions add constraint session_id_company_uk unique(id,company_id);
alter table tenant_foundation_rehearsal.messenger_sessions
  add constraint session_integration_company_fk foreign key(integration_id,company_id)
  references tenant_foundation_rehearsal.company_integrations(id,company_id);
alter table tenant_foundation_rehearsal.messenger_photos
  add constraint photo_session_company_fk foreign key(session_id,company_id)
  references tenant_foundation_rehearsal.messenger_sessions(id,company_id),
  add constraint photo_order_company_fk foreign key(order_id,company_id)
  references tenant_foundation_rehearsal.orders(id,company_id);

do $$
declare t text;
begin
  foreach t in array array['companies','company_members','company_integrations','orders','finance_entries','order_history','staff_assignments','messenger_sessions','messenger_photos']
  loop
    execute format('alter table tenant_foundation_rehearsal.%I enable row level security',t);
  end loop;
end $$;

create policy own_company_registry on tenant_foundation_rehearsal.companies
for select to authenticated using (
 status='active' and exists(select 1 from tenant_foundation_rehearsal.company_members m
 where m.company_id=companies.id and m.user_id=auth.uid() and m.status='active')
);
create policy own_membership_read on tenant_foundation_rehearsal.company_members
for select to authenticated using(user_id=auth.uid());
create policy own_integrations_read on tenant_foundation_rehearsal.company_integrations
for select to authenticated using(exists(select 1 from tenant_foundation_rehearsal.company_members m
 where m.company_id=company_integrations.company_id and m.user_id=auth.uid() and m.status='active'
 and m.permissions->'messenger.read'='true'::jsonb));
create policy own_orders_read on tenant_foundation_rehearsal.orders
for select to authenticated using(exists(select 1 from tenant_foundation_rehearsal.company_members m
 where m.company_id=orders.company_id and m.user_id=auth.uid() and m.status='active'
 and m.permissions->'orders.read'='true'::jsonb));
create policy own_orders_insert on tenant_foundation_rehearsal.orders
for insert to authenticated with check(exists(select 1 from tenant_foundation_rehearsal.company_members m
 where m.company_id=orders.company_id and m.user_id=auth.uid() and m.status='active'
 and m.permissions->'orders.create'='true'::jsonb));
create policy own_orders_update on tenant_foundation_rehearsal.orders
for update to authenticated using(exists(select 1 from tenant_foundation_rehearsal.company_members m
 where m.company_id=orders.company_id and m.user_id=auth.uid() and m.status='active'
 and m.permissions->'orders.update'='true'::jsonb))
with check(exists(select 1 from tenant_foundation_rehearsal.company_members m
 where m.company_id=orders.company_id and m.user_id=auth.uid() and m.status='active'
 and m.permissions->'orders.update'='true'::jsonb));
create policy own_finance_read on tenant_foundation_rehearsal.finance_entries
for select to authenticated using(exists(select 1 from tenant_foundation_rehearsal.company_members m
 where m.company_id=finance_entries.company_id and m.user_id=auth.uid() and m.status='active'
 and m.permissions->'finance.read'='true'::jsonb));
create policy own_history_read on tenant_foundation_rehearsal.order_history
for select to authenticated using(exists(select 1 from tenant_foundation_rehearsal.company_members m
 where m.company_id=order_history.company_id and m.user_id=auth.uid() and m.status='active'
 and m.permissions->'orders.read'='true'::jsonb));
create policy own_staff_read on tenant_foundation_rehearsal.staff_assignments
for select to authenticated using(exists(select 1 from tenant_foundation_rehearsal.company_members m
 where m.company_id=staff_assignments.company_id and m.user_id=auth.uid() and m.status='active'
 and m.permissions->'staff.read'='true'::jsonb));
create policy own_sessions_read on tenant_foundation_rehearsal.messenger_sessions
for select to authenticated using(exists(select 1 from tenant_foundation_rehearsal.company_members m
 where m.company_id=messenger_sessions.company_id and m.user_id=auth.uid() and m.status='active'
 and m.permissions->'messenger.read'='true'::jsonb));
create policy own_photos_read on tenant_foundation_rehearsal.messenger_photos
for select to authenticated using(exists(select 1 from tenant_foundation_rehearsal.company_members m
 where m.company_id=messenger_photos.company_id and m.user_id=auth.uid() and m.status='active'
 and m.permissions->'messenger.read'='true'::jsonb));

grant select on all tables in schema tenant_foundation_rehearsal to authenticated;
grant insert,update on tenant_foundation_rehearsal.orders to authenticated;
-- Deliberately no membership/integration mutation grants for authenticated users.

set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);

do $$
declare n integer;
begin
  select count(*) into n from tenant_foundation_rehearsal.orders;
  if n<>1 then raise exception 'A must see only its order, got %',n; end if;
  select count(*) into n from tenant_foundation_rehearsal.finance_entries;
  if n<>1 then raise exception 'A must see only its finance row, got %',n; end if;
  select count(*) into n from tenant_foundation_rehearsal.order_history;
  if n<>1 then raise exception 'A must see only its history, got %',n; end if;
  select count(*) into n from tenant_foundation_rehearsal.staff_assignments;
  if n<>1 then raise exception 'A must see only its staff assignment, got %',n; end if;
  select count(*) into n from tenant_foundation_rehearsal.messenger_sessions;
  if n<>1 then raise exception 'A must see only its Messenger session, got %',n; end if;
  select count(*) into n from tenant_foundation_rehearsal.messenger_photos;
  if n<>1 then raise exception 'A must see only its Messenger photo, got %',n; end if;
  if exists(select 1 from tenant_foundation_rehearsal.orders where id='b2000000-0000-4000-8000-000000000002') then
    raise exception 'A can read B order';
  end if;
  update tenant_foundation_rehearsal.orders set customer_label='tampered' where id='b2000000-0000-4000-8000-000000000002';
  get diagnostics n=row_count;
  if n<>0 then raise exception 'A updated B order'; end if;
  begin
    insert into tenant_foundation_rehearsal.orders values
      ('a3000000-0000-4000-8000-000000000003','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','forged');
    raise exception 'A inserted into B';
  exception when insufficient_privilege then null;
  end;
  begin
    update tenant_foundation_rehearsal.orders set company_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    where id='a1000000-0000-4000-8000-000000000001';
    raise exception 'A moved its order to B';
  exception when insufficient_privilege then null;
  end;
  if has_table_privilege(current_user,'tenant_foundation_rehearsal.company_members','INSERT') then
    raise exception 'authenticated can forge membership';
  end if;
  if has_table_privilege(current_user,'tenant_foundation_rehearsal.company_integrations','INSERT') then
    raise exception 'authenticated can forge Page integration';
  end if;
end $$;

reset role;

-- Composite foreign keys must reject cross-company parent links even for a privileged writer.
do $$
begin
  begin
    insert into tenant_foundation_rehearsal.finance_entries(id,company_id,order_id,amount)
    values('fc000000-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'b2000000-0000-4000-8000-000000000002',5);
    raise exception 'cross-company finance/order link accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into tenant_foundation_rehearsal.messenger_sessions(id,company_id,integration_id,page_id,sender_id)
    values('6c000000-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'cb000000-0000-4000-8000-000000000002','page-b','another-sender');
    raise exception 'cross-company session/Page integration accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into tenant_foundation_rehearsal.company_integrations
    values('cc000000-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','meta','page-b','active');
    raise exception 'duplicate active Page ownership accepted';
  exception when unique_violation then null;
  end;
end $$;

rollback;
