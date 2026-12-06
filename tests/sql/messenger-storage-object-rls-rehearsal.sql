-- Synthetic Storage-object authorization rehearsal.
-- This models the metadata/RLS decision only; it is NOT Supabase storage.objects,
-- does not create signed URLs, and must never be applied to a hosted project.

do $$
begin
  if not exists (select 1 from pg_roles where rolname='authenticated') then
    create role authenticated nologin;
  end if;
end $$;

create schema if not exists auth;
create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

drop schema if exists storage_policy_rehearsal cascade;
create schema storage_policy_rehearsal;
grant usage on schema auth, storage_policy_rehearsal to authenticated;
grant execute on function auth.uid() to authenticated;

create table storage_policy_rehearsal.memberships (
  company_id uuid not null,
  user_id uuid not null,
  role text not null check (role in ('owner','employee')),
  active boolean not null,
  primary key(company_id,user_id)
);
create table storage_policy_rehearsal.orders (
  id uuid primary key,
  company_id uuid not null,
  assigned_to uuid,
  page_connection_id uuid not null,
  page_active boolean not null
);
create table storage_policy_rehearsal.objects (
  bucket_id text not null,
  name text not null,
  company_id uuid not null,
  order_id uuid not null,
  page_connection_id uuid not null,
  primary key(bucket_id,name),
  foreign key(order_id) references storage_policy_rehearsal.orders(id),
  check (bucket_id in ('messenger-photos','quote-pdfs')),
  check (name not like '/%' and name not like '%//%' and name not like '%../%' and name not like '%/..')
);

insert into storage_policy_rehearsal.memberships values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','owner',true),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333','employee',true),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','44444444-4444-4444-8444-444444444444','employee',true),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','owner',true);
insert into storage_policy_rehearsal.orders values
 ('a1000000-0000-4000-8000-000000000001','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333','a0000000-0000-4000-8000-000000000001',true),
 ('a2000000-0000-4000-8000-000000000002','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333','a0000000-0000-4000-8000-000000000001',false),
 ('b3000000-0000-4000-8000-000000000003','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','b0000000-0000-4000-8000-000000000002',true);
insert into storage_policy_rehearsal.objects values
 ('messenger-photos','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/orders/a1000000-0000-4000-8000-000000000001/photo.jpg','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001'),
 ('quote-pdfs','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/orders/a1000000-0000-4000-8000-000000000001/quote.pdf','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a1000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001'),
 ('messenger-photos','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/orders/a2000000-0000-4000-8000-000000000002/revoked.jpg','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a2000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001'),
 ('messenger-photos','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/orders/b3000000-0000-4000-8000-000000000003/photo.jpg','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b3000000-0000-4000-8000-000000000003','b0000000-0000-4000-8000-000000000002');

-- Grant only rows needed by the policy subqueries; the base tables have
-- their own RLS so authenticated users cannot enumerate other tenants.
alter table storage_policy_rehearsal.memberships enable row level security;
alter table storage_policy_rehearsal.orders enable row level security;
create policy own_membership_read
on storage_policy_rehearsal.memberships for select to authenticated
using (user_id=(select auth.uid()));
create policy member_order_read
on storage_policy_rehearsal.orders for select to authenticated
using (
  exists (
    select 1 from storage_policy_rehearsal.memberships m
    where m.company_id=orders.company_id
      and m.user_id=(select auth.uid())
      and m.active
      and (m.role='owner' or orders.assigned_to=m.user_id)
  )
);
grant select on storage_policy_rehearsal.memberships, storage_policy_rehearsal.orders to authenticated;

alter table storage_policy_rehearsal.objects enable row level security;
create policy tenant_assigned_object_read
on storage_policy_rehearsal.objects for select to authenticated
using (
  exists (
    select 1 from storage_policy_rehearsal.orders o
    join storage_policy_rehearsal.memberships m
      on m.company_id=o.company_id and m.user_id=(select auth.uid()) and m.active
    where o.id=objects.order_id
      and o.company_id=objects.company_id
      and o.page_connection_id=objects.page_connection_id
      and o.page_active
      and (m.role='owner' or o.assigned_to=m.user_id)
      and objects.name like o.company_id::text || '/orders/' || o.id::text || '/%'
  )
);
grant select on storage_policy_rehearsal.objects to authenticated;

set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $$
declare n integer;
begin
 select count(*) into n from storage_policy_rehearsal.objects;
 if n<>2 then raise exception 'owner should read only two active-company objects; got %',n; end if;
end $$;

select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
do $$
declare n integer;
begin
 select count(*) into n from storage_policy_rehearsal.objects;
 if n<>2 then raise exception 'assigned employee should read two objects for assigned active order only; got %',n; end if;
 if exists(select 1 from storage_policy_rehearsal.objects where name like '%revoked.jpg')
 then raise exception 'revoked Page object was visible'; end if;
end $$;

select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',false);
do $$
declare n integer;
begin
 select count(*) into n from storage_policy_rehearsal.objects;
 if n<>0 then raise exception 'unassigned employee should read no objects; got %',n; end if;
end $$;

select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
do $$
declare n integer;
begin
 select count(*) into n from storage_policy_rehearsal.objects;
 if n<>1 then raise exception 'company B owner should read only its object; got %',n; end if;
 if exists(select 1 from storage_policy_rehearsal.objects where company_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
 then raise exception 'company B read company A object'; end if;
end $$;

reset role;
drop schema storage_policy_rehearsal cascade;
select 'synthetic Storage object RLS rehearsal passed' as result;
