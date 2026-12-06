-- Synthetic PostgreSQL rehearsal for Messenger photo/PDF tenant ownership.
-- Runs only in the disposable GitHub Actions PostgreSQL service.
-- This is NOT a production migration and must never be applied to Supabase.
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

create schema messenger_tenant_rehearsal;
grant usage on schema auth, messenger_tenant_rehearsal to authenticated;
grant execute on function auth.uid() to authenticated;

create table messenger_tenant_rehearsal.companies (
  id uuid primary key,
  status text not null check (status in ('active','suspended'))
);
create table messenger_tenant_rehearsal.memberships (
  company_id uuid not null references messenger_tenant_rehearsal.companies(id),
  user_id uuid not null,
  role text not null check (role in ('owner','employee')),
  status text not null check (status in ('active','disabled')),
  primary key (company_id,user_id)
);
create table messenger_tenant_rehearsal.page_connections (
  id uuid primary key,
  company_id uuid not null references messenger_tenant_rehearsal.companies(id),
  page_id text not null,
  status text not null check (status in ('active','revoked')),
  unique (id,company_id,page_id)
);
create unique index messenger_tenant_one_active_page
  on messenger_tenant_rehearsal.page_connections(page_id) where status='active';

create table messenger_tenant_rehearsal.orders (
  id uuid primary key,
  company_id uuid not null references messenger_tenant_rehearsal.companies(id),
  order_number text not null,
  assigned_to uuid,
  unique (id,company_id),
  unique (company_id,order_number)
);
create table messenger_tenant_rehearsal.sessions (
  id uuid primary key,
  company_id uuid not null,
  page_connection_id uuid not null,
  page_id text not null,
  order_id uuid not null,
  sender_id text not null,
  phone text not null,
  unique (id,company_id,page_connection_id,page_id,order_id),
  unique (page_connection_id,sender_id),
  foreign key (page_connection_id,company_id,page_id)
    references messenger_tenant_rehearsal.page_connections(id,company_id,page_id),
  foreign key (order_id,company_id)
    references messenger_tenant_rehearsal.orders(id,company_id)
);
create table messenger_tenant_rehearsal.photos (
  id uuid primary key,
  company_id uuid not null,
  page_connection_id uuid not null,
  page_id text not null,
  session_id uuid not null,
  order_id uuid not null,
  storage_path text not null,
  foreign key (session_id,company_id,page_connection_id,page_id,order_id)
    references messenger_tenant_rehearsal.sessions(id,company_id,page_connection_id,page_id,order_id),
  foreign key (page_connection_id,company_id,page_id)
    references messenger_tenant_rehearsal.page_connections(id,company_id,page_id),
  check (storage_path = company_id::text || '/orders/' || order_id::text || '/' ||
         regexp_replace(storage_path, '^' || company_id::text || '/orders/' || order_id::text || '/', '')),
  check (storage_path !~ '(^|/)([.][.]?|[.][.])(/|$)'),
  check (storage_path !~ '(^/|//)')
);
create table messenger_tenant_rehearsal.quote_pdfs (
  id uuid primary key,
  company_id uuid not null,
  page_connection_id uuid not null,
  page_id text not null,
  order_id uuid not null,
  storage_path text not null,
  foreign key (page_connection_id,company_id,page_id)
    references messenger_tenant_rehearsal.page_connections(id,company_id,page_id),
  foreign key (order_id,company_id)
    references messenger_tenant_rehearsal.orders(id,company_id),
  check (storage_path like company_id::text || '/orders/' || order_id::text || '/%'),
  check (storage_path !~ '(^|/)([.][.]?|[.][.])(/|$)'),
  check (storage_path !~ '(^/|//)')
);

insert into messenger_tenant_rehearsal.companies values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','active'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','active');
insert into messenger_tenant_rehearsal.memberships values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','owner','active'),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333','employee','active'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','owner','active');
insert into messenger_tenant_rehearsal.page_connections values
 ('a0000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','page-shared-a','active'),
 ('b0000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','page-shared-b','active'),
 ('a0000000-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','page-revoked','revoked');
insert into messenger_tenant_rehearsal.orders values
 ('a1000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','SAME-ORDER','33333333-3333-4333-8333-333333333333'),
 ('b2000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','SAME-ORDER','22222222-2222-4222-8222-222222222222');
insert into messenger_tenant_rehearsal.sessions values
 ('a3000000-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000001','page-shared-a','a1000000-0000-4000-8000-000000000001','same-sender','+97699112233'),
 ('b4000000-0000-4000-8000-000000000004','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b0000000-0000-4000-8000-000000000002','page-shared-b','b2000000-0000-4000-8000-000000000002','same-sender','+97699112233');
insert into messenger_tenant_rehearsal.photos values
 ('a5000000-0000-4000-8000-000000000005','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000001','page-shared-a','a3000000-0000-4000-8000-000000000003','a1000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/orders/a1000000-0000-4000-8000-000000000001/photos/a.jpg'),
 ('b6000000-0000-4000-8000-000000000006','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b0000000-0000-4000-8000-000000000002','page-shared-b','b4000000-0000-4000-8000-000000000004','b2000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/orders/b2000000-0000-4000-8000-000000000002/photos/b.jpg');
insert into messenger_tenant_rehearsal.quote_pdfs values
 ('a7000000-0000-4000-8000-000000000007','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a0000000-0000-4000-8000-000000000001','page-shared-a','a1000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/orders/a1000000-0000-4000-8000-000000000001/quotes/a.pdf'),
 ('b8000000-0000-4000-8000-000000000008','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b0000000-0000-4000-8000-000000000002','page-shared-b','b2000000-0000-4000-8000-000000000002','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/orders/b2000000-0000-4000-8000-000000000002/quotes/b.pdf');

-- Legacy unowned rows are deliberately not inserted into tenant-owned relations:
-- no safe company/Page inference is available from sender, phone, or order number.

alter table messenger_tenant_rehearsal.companies enable row level security;
alter table messenger_tenant_rehearsal.memberships enable row level security;
alter table messenger_tenant_rehearsal.page_connections enable row level security;
alter table messenger_tenant_rehearsal.orders enable row level security;
alter table messenger_tenant_rehearsal.sessions enable row level security;
alter table messenger_tenant_rehearsal.photos enable row level security;
alter table messenger_tenant_rehearsal.quote_pdfs enable row level security;

create policy member_self on messenger_tenant_rehearsal.memberships
 for select to authenticated using (user_id=(select auth.uid()));
create policy company_member on messenger_tenant_rehearsal.companies
 for select to authenticated using (status='active' and exists (
   select 1 from messenger_tenant_rehearsal.memberships m
   where m.company_id=companies.id and m.user_id=(select auth.uid()) and m.status='active'));
create policy active_page_member on messenger_tenant_rehearsal.page_connections
 for select to authenticated using (status='active' and exists (
   select 1 from messenger_tenant_rehearsal.memberships m
   where m.company_id=page_connections.company_id and m.user_id=(select auth.uid()) and m.status='active'));
create policy member_order on messenger_tenant_rehearsal.orders
 for select to authenticated using (exists (
   select 1 from messenger_tenant_rehearsal.memberships m
   where m.company_id=orders.company_id and m.user_id=(select auth.uid()) and m.status='active'
     and (m.role='owner' or orders.assigned_to=m.user_id)));
create policy member_session on messenger_tenant_rehearsal.sessions
 for select to authenticated using (exists (
   select 1 from messenger_tenant_rehearsal.orders o
   where o.id=sessions.order_id and o.company_id=sessions.company_id));
create policy member_photo on messenger_tenant_rehearsal.photos
 for select to authenticated using (exists (
   select 1 from messenger_tenant_rehearsal.sessions s
   where s.id=photos.session_id and s.company_id=photos.company_id
     and s.page_connection_id=photos.page_connection_id and s.order_id=photos.order_id));
create policy member_quote_pdf on messenger_tenant_rehearsal.quote_pdfs
 for select to authenticated using (exists (
   select 1 from messenger_tenant_rehearsal.orders o
   where o.id=quote_pdfs.order_id and o.company_id=quote_pdfs.company_id));

grant select on messenger_tenant_rehearsal.companies,
 messenger_tenant_rehearsal.memberships,messenger_tenant_rehearsal.page_connections,
 messenger_tenant_rehearsal.orders,messenger_tenant_rehearsal.sessions,
 messenger_tenant_rehearsal.photos,messenger_tenant_rehearsal.quote_pdfs to authenticated;

set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$
declare n integer;
begin
 select count(*) into n from messenger_tenant_rehearsal.orders;
 if n<>1 then raise exception 'company owner should see only one company order; got %',n; end if;
 select count(*) into n from messenger_tenant_rehearsal.sessions;
 if n<>1 then raise exception 'owner should see only Page-scoped session; got %',n; end if;
 select count(*) into n from messenger_tenant_rehearsal.photos;
 if n<>1 then raise exception 'owner should see only tenant photo; got %',n; end if;
 select count(*) into n from messenger_tenant_rehearsal.quote_pdfs;
 if n<>1 then raise exception 'owner should see only tenant quote PDF; got %',n; end if;
 if exists(select 1 from messenger_tenant_rehearsal.photos where id='b6000000-0000-4000-8000-000000000006')
 then raise exception 'cross-company photo visible'; end if;
 if exists(select 1 from messenger_tenant_rehearsal.quote_pdfs where id='b8000000-0000-4000-8000-000000000008')
 then raise exception 'cross-company quote PDF visible'; end if;
 if exists(select 1 from messenger_tenant_rehearsal.page_connections where status='revoked')
 then raise exception 'revoked Page connection visible'; end if;
end $$;

-- Employee sees only assigned order and its exact Page/session/photo/PDF chain.
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
do $$
declare n integer;
begin
 select count(*) into n from messenger_tenant_rehearsal.orders;
 if n<>1 then raise exception 'employee should see only assigned order; got %',n; end if;
 select count(*) into n from messenger_tenant_rehearsal.photos;
 if n<>1 then raise exception 'employee should see assigned order photo; got %',n; end if;
end $$;

-- Company B cannot see company A's rows, despite colliding sender/phone/order number.
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$
declare n integer;
begin
 select count(*) into n from messenger_tenant_rehearsal.orders;
 if n<>1 then raise exception 'company B should see only its own colliding order; got %',n; end if;
 select count(*) into n from messenger_tenant_rehearsal.sessions;
 if n<>1 then raise exception 'company B should see only its own sender session; got %',n; end if;
 if exists(select 1 from messenger_tenant_rehearsal.photos where company_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
 then raise exception 'company B saw company A photo'; end if;
end $$;
reset role;

-- Composite FKs reject cross-company and cross-Page associations even for a privileged writer.
do $$
begin
 begin
  insert into messenger_tenant_rehearsal.photos
  values ('c9000000-0000-4000-8000-000000000009','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'a0000000-0000-4000-8000-000000000001','page-shared-a',
   'a3000000-0000-4000-8000-000000000003','b2000000-0000-4000-8000-000000000002',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/orders/b2000000-0000-4000-8000-000000000002/photos/x.jpg');
  raise exception 'cross-order photo association unexpectedly inserted';
 exception when foreign_key_violation or check_violation then null;
 end;
 begin
  insert into messenger_tenant_rehearsal.quote_pdfs
  values ('d9000000-0000-4000-8000-000000000009','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'b0000000-0000-4000-8000-000000000002','page-shared-b',
   'a1000000-0000-4000-8000-000000000001',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/orders/a1000000-0000-4000-8000-000000000001/quotes/x.pdf');
  raise exception 'cross-company Page/PDF association unexpectedly inserted';
 exception when foreign_key_violation then null;
 end;
 begin
  insert into messenger_tenant_rehearsal.quote_pdfs
  values ('e9000000-0000-4000-8000-000000000009','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   'a0000000-0000-4000-8000-000000000001','page-shared-a',
   'a1000000-0000-4000-8000-000000000001',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/orders/a1000000-0000-4000-8000-000000000001/../escape.pdf');
  raise exception 'traversal storage path unexpectedly inserted';
 exception when check_violation then null;
 end;
end $$;

rollback;
select 'messenger photo/PDF tenant rehearsal passed' as result;
