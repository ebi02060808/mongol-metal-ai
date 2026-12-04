# Company foundation SQL draft (review only)

**Branch:** `multi-company-foundation`  
**Date:** 2026-11-30  
**Status:** DRAFT — NOT EXECUTED  
**Target:** isolated development database only, after review  
**Production:** no changes made

> This file is a staged SQL proposal, not an approved production migration. Do not paste it into the production SQL editor. It deliberately does not seed a company, map existing users, backfill records, create RLS policies, change grants, alter existing primary keys, or touch financial values.

## 1. What this draft does

- Proposes tenant foundation tables: `companies`, `company_members`, `company_modules`, `company_integrations`, `company_audit_logs`.
- Adds nullable `company_id` columns in parallel to current business tables.
- Adds indexes and foreign keys to the new company table.
- Enables RLS on the new tables with no permissive policies in this foundation-only phase. Access remains closed until a separately reviewed policy migration is designed and tested.
- Leaves every existing ID, legacy `user_id` / `owner_user_id`, role, permission, status, payment amount, and workflow field intact.

## 2. Preconditions before any rehearsal

1. Take a verified backup and restore it to a separate development project/database.
2. Confirm the restored schema matches the current inspected schema.
3. Record table counts, finance aggregates, staff permission matrix, Messenger relationships, and Storage object inventory.
4. Resolve the first company's exact owner identity and company display/business details outside Git; do not paste personal UUIDs or secrets into this document.
5. Confirm whether the development database has any existing objects with these names.
6. Review Data API exposure and default privileges. RLS and SQL grants are separate controls.

## 3. Foundation DDL proposal

The following is intentionally a development-only draft. Review the whole script before running it in an isolated database.

```sql
begin;

-- 1) Company registry.
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  business_type text not null,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'suspended', 'closed')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2) Memberships. Permissions are capability keys, not trusted client claims.
create table if not exists public.company_members (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null
    check (role in ('owner', 'company_admin', 'manager', 'accountant', 'employee', 'viewer')),
  status text not null default 'invited'
    check (status in ('invited', 'active', 'disabled')),
  permissions jsonb not null default '{}'::jsonb
    check (jsonb_typeof(permissions) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_members_company_user_uk unique (company_id, user_id)
);

create index if not exists company_members_user_status_idx
  on public.company_members (user_id, status);
create index if not exists company_members_company_status_idx
  on public.company_members (company_id, status);

-- 3) Per-company module flags and settings.
create table if not exists public.company_modules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  module_key text not null,
  enabled boolean not null default false,
  settings jsonb not null default '{}'::jsonb
    check (jsonb_typeof(settings) = 'object'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint company_modules_company_key_uk unique (company_id, module_key)
);

-- 4) Integration metadata only. Never store raw Page tokens here.
create table if not exists public.company_integrations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  provider text not null,
  external_account_id text not null,
  display_name text,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'disabled', 'error')),
  secret_reference text,
  scopes jsonb not null default '[]'::jsonb
    check (jsonb_typeof(scopes) = 'array'),
  connected_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_integrations_provider_account_uk
    unique (provider, external_account_id)
);

create index if not exists company_integrations_company_idx
  on public.company_integrations (company_id, status);

-- 5) Company-level audit trail. Do not put secrets or unnecessary customer PII in details.
create table if not exists public.company_audit_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists company_audit_logs_company_created_idx
  on public.company_audit_logs (company_id, created_at desc);

-- 6) Add nullable company scope in parallel. No backfill in this phase.
alter table public.orders
  add column if not exists company_id uuid;

alter table public.order_history
  add column if not exists company_id uuid;

alter table public.finance_entries
  add column if not exists company_id uuid;

alter table public.company_settings
  add column if not exists company_id uuid;

alter table public.messenger_sessions
  add column if not exists company_id uuid;

alter table public.messenger_order_items
  add column if not exists company_id uuid;

alter table public.messenger_order_photos
  add column if not exists company_id uuid;

alter table public.admin_monitor_reads
  add column if not exists company_id uuid;

-- 7) Add foreign keys only for columns introduced above.
-- Nullable columns intentionally allow an unmapped legacy row during rehearsal.
do $$
declare
  item record;
  constraint_name text;
begin
  for item in
    select *
    from (values
      ('orders', 'orders_company_id_fkey'),
      ('order_history', 'order_history_company_id_fkey'),
      ('finance_entries', 'finance_entries_company_id_fkey'),
      ('company_settings', 'company_settings_company_id_fkey'),
      ('messenger_sessions', 'messenger_sessions_company_id_fkey'),
      ('messenger_order_items', 'messenger_order_items_company_id_fkey'),
      ('messenger_order_photos', 'messenger_order_photos_company_id_fkey'),
      ('admin_monitor_reads', 'admin_monitor_reads_company_id_fkey')
    ) as v(table_name, constraint_name)
  loop
    if not exists (
      select 1
      from pg_constraint
      where conname = item.constraint_name
        and conrelid = format('public.%I', item.table_name)::regclass
    ) then
      execute format(
        'alter table public.%I add constraint %I foreign key (company_id) references public.companies(id) on delete restrict not valid',
        item.table_name,
        item.constraint_name
      );
    end if;
  end loop;
end
$$;

-- 8) Index nullable tenant keys for later policy/query work.
create index if not exists orders_company_created_idx
  on public.orders (company_id, created_at desc);
create index if not exists order_history_company_order_created_idx
  on public.order_history (company_id, order_id, created_at desc);
create index if not exists finance_entries_company_date_idx
  on public.finance_entries (company_id, entry_date desc, created_at desc);
create index if not exists company_settings_company_idx
  on public.company_settings (company_id);
create index if not exists messenger_sessions_company_idx
  on public.messenger_sessions (company_id);
create index if not exists messenger_order_items_company_idx
  on public.messenger_order_items (company_id);
create index if not exists messenger_order_photos_company_idx
  on public.messenger_order_photos (company_id);
create index if not exists admin_monitor_reads_company_idx
  on public.admin_monitor_reads (company_id);

-- 9) RLS on new public-schema tables. No policies/grants are opened in this phase.
alter table public.companies enable row level security;
alter table public.company_members enable row level security;
alter table public.company_modules enable row level security;
alter table public.company_integrations enable row level security;
alter table public.company_audit_logs enable row level security;

comment on table public.companies is
  'Tenant registry. Access policies must be added before exposing via Data API.';
comment on table public.company_members is
  'Company membership source of truth. Never trust client-supplied role or permissions.';
comment on table public.company_integrations is
  'Integration metadata only. Raw provider tokens must remain in protected server-side secret storage.';

commit;
```

## 4. Deliberately deferred — do not guess these mappings

### Existing users and permissions

- Existing `admin_users` has one row per `user_id`, role limited to `admin` / `employee`, and multiple boolean capability columns.
- The current aggregate snapshot shows one legacy owner scope with one admin and one employee. The exact user IDs and permission values must be read in the rehearsal environment and mapped deliberately.
- Do not automatically translate every legacy `admin` to `owner` without owner approval.
- Do not replace or delete `admin_users` in this phase.

### Transactional tables

- `orders`: can only be backfilled when each `user_id` matches the approved legacy owner.
- `order_history`: resolve each `order_id` to its parent order and compare the history `user_id`; orphan or conflicting rows block backfill.
- `finance_entries`: verify each `user_id` and any linked `order_id` against the same company. Reconcile totals before/after; preserve all amounts and categories.
- `company_settings`: current primary key is `user_id`. The new `company_id` is additive; a later reviewed design must address multiple companies per user without deleting the legacy key.

### Messenger and files

- `messenger_sessions` currently uses `sender_id` as its primary key and has no verified Page ID/company relationship in the inspected schema. Sender IDs may not be a safe tenant key across Pages.
- `messenger_order_items.order_id` is text and its parent relationship must be confirmed.
- `messenger_order_photos.order_id` is UUID and must be reconciled with the actual photo/order/session relationship.
- Do not backfill any Messenger `company_id` until Page ID, session, order and integration ownership are verified.
- Keep `messenger-photos` and `quote-pdfs` private. Storage objects are not changed by this SQL. Their paths and parent records need a separate inventory and authorization plan.

## 5. Required post-rehearsal checks

Before any later backfill or policy migration:

1. Verify all new tables exist and RLS is enabled.
2. Verify no unintended grants or Data API exposure were introduced by project default privileges.
3. Verify all existing row counts and primary keys are unchanged.
4. Verify all new `company_id` values remain NULL until an explicitly approved backfill.
5. Compare finance totals by type/date/payment status against the baseline.
6. Verify all original order status, paid/unpaid balance, order history and staff permissions remain unchanged.
7. Verify foreign-key constraints are present but not yet validated against legacy NULL values.
8. Confirm the application continues using the old schema until a separate API/frontend release is approved.

## 6. Next SQL design stages

- Stage B: explicit first-company seed and reviewed legacy admin/employee capability mapping.
- Stage C: dry-run ownership reconciliation queries for each table, producing only counts and mismatch counts.
- Stage D: backfill script with hard-stop checks for orphan/conflicting rows and before/after finance reconciliation.
- Stage E: company-aware RLS and grants, including update `USING` + `WITH CHECK`, and API/RPC authorization.
- Stage F: Messenger Page routing and private Storage authorization.

Each stage requires its own review and isolated test. Production execution requires a separate explicit approval.
