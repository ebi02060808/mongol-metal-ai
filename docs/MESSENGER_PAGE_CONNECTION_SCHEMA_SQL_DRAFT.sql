-- DESIGN DRAFT ONLY — DO NOT EXECUTE.
-- The live Supabase project was read-only inspected and does not currently have
-- companies or messenger_page_connections. This draft is intentionally blocked
-- until the company foundation and membership/RLS model are reviewed and approved.
-- See docs/MESSENGER_PAGE_CONNECTION_AND_CONVERSATION_SCHEMA.md and
-- docs/MESSENGER_EVENT_RECEIPTS_LIVE_SCHEMA_PREREQUISITE_AUDIT.md.
--
-- This draft creates new v2 tables only. It does not alter legacy
-- messenger_sessions, messenger_order_items, messenger_order_photos, orders,
-- staff, finance, or existing policies.

-- Prerequisite: companies(id uuid primary key) must exist.
-- Secret values MUST NOT be stored in these tables. The *_secret_ref fields
-- are opaque references to server-side secret storage.

create table if not exists public.messenger_page_connections (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  facebook_page_id text not null unique,
  page_name text,
  connection_status text not null default 'pending'
    check (connection_status in ('pending', 'active', 'disconnected', 'revoked', 'error')),
  page_token_secret_ref text,
  verify_token_secret_ref text,
  connected_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  disconnected_at timestamptz,
  constraint messenger_page_connections_id_company_unique unique (id, company_id)
);

create index if not exists messenger_page_connections_company_status_idx
  on public.messenger_page_connections (company_id, connection_status);

-- New tenant-aware conversations. Legacy messenger_sessions remain untouched.
create table if not exists public.messenger_conversations_v2 (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  page_connection_id uuid not null,
  sender_id text not null,
  conversation_state jsonb not null default '{}'::jsonb,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint messenger_conversations_v2_page_company_fk
    foreign key (page_connection_id, company_id)
    references public.messenger_page_connections (id, company_id)
    on delete restrict,
  constraint messenger_conversations_v2_page_sender_unique
    unique (page_connection_id, sender_id),
  constraint messenger_conversations_v2_id_company_unique
    unique (id, company_id)
);

create index if not exists messenger_conversations_v2_company_activity_idx
  on public.messenger_conversations_v2 (company_id, last_message_at desc);

-- Atomic event receipt claim. Application code should INSERT ... ON CONFLICT
-- DO NOTHING RETURNING id; a no-row result means this provider event was
-- already claimed. Do not rely on an in-memory duplicate check for concurrency.
create table if not exists public.messenger_event_receipts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  page_connection_id uuid not null,
  provider_event_key text not null,
  event_type text not null,
  processing_status text not null default 'received'
    check (processing_status in ('received', 'processing', 'processed', 'retryable_error', 'terminal_error')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  retry_count integer not null default 0 check (retry_count >= 0),
  last_error_code text,
  constraint messenger_event_receipts_page_company_fk
    foreign key (page_connection_id, company_id)
    references public.messenger_page_connections (id, company_id)
    on delete restrict,
  constraint messenger_event_receipts_idempotency_unique
    unique (company_id, page_connection_id, provider_event_key)
);

create index if not exists messenger_event_receipts_retry_idx
  on public.messenger_event_receipts (processing_status, received_at)
  where processing_status in ('received', 'retryable_error');

-- IMPORTANT REVIEW ITEMS BEFORE ANY EXECUTION:
-- 1. Confirm companies.id type and company deletion/retention policy.
-- 2. Design RLS policies against the final active-membership and platform-admin model.
-- 3. Decide the approved secret manager and implement server-only secret resolution.
-- 4. Confirm whether connected_by should reference auth.users and the required
--    audit actor model.
-- 5. Confirm whether the unique Facebook Page ID policy needs a controlled
--    audited reassignment procedure.
-- 6. Add tenant-safe order linkage only after orders has a reviewed company_id
--    and unique (id, company_id) key. Current orders.id is bigint.
-- 7. Do not join messenger_order_photos.order_id (currently UUID) to
--    orders.id (currently bigint) without a verified mapping.
-- 8. Add updated_at triggers, RLS enablement and policies in a separate reviewed
--    migration after the schema and access model are approved.
-- 9. Test atomic event claim, retry, concurrent duplicate delivery, revoked Page,
--    unknown Page, and cross-company access in a non-production database.
