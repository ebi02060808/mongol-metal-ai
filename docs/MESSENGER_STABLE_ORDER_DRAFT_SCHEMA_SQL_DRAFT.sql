-- DESIGN DRAFT ONLY — DO NOT EXECUTE.
-- Stable Messenger order draft model.
-- Blocked until company foundation, Page connections, tenant-aware orders,
-- final RLS policies, and isolated integration tests are approved.
--
-- Existing legacy tables are intentionally untouched:
-- orders, messenger_sessions, messenger_order_items, messenger_order_photos.
-- This draft assumes the separately proposed tables:
-- companies, messenger_page_connections, messenger_conversations_v2.
--
-- IMPORTANT: public.orders currently has bigint id and does not yet have
-- a verified company_id. The draft-to-order relation below is intentionally
-- commented out until orders(company_id) and UNIQUE(id, company_id) are
-- separately approved and present.

create table if not exists public.messenger_order_drafts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  page_connection_id uuid not null,
  conversation_id uuid not null,
  legacy_workflow_uuid uuid,
  legacy_order_number text,
  draft_status text not null default 'open'
    check (draft_status in ('open', 'confirmed', 'cancelled', 'abandoned')),
  order_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz,
  constraint messenger_order_drafts_page_company_fk
    foreign key (page_connection_id, company_id)
    references public.messenger_page_connections (id, company_id)
    on delete restrict,
  constraint messenger_order_drafts_conversation_company_fk
    foreign key (conversation_id, company_id)
    references public.messenger_conversations_v2 (id, company_id)
    on delete restrict,
  constraint messenger_order_drafts_id_company_unique
    unique (id, company_id)
);

-- Only one active/open draft per conversation. Historical drafts remain.
create unique index if not exists messenger_order_drafts_one_open_per_conversation
  on public.messenger_order_drafts (conversation_id)
  where draft_status = 'open';

create index if not exists messenger_order_drafts_company_created_idx
  on public.messenger_order_drafts (company_id, created_at desc);

-- This is a reconciliation hint only; do not assume legacy UUIDs are globally
-- unique or use them as the new primary key.
create index if not exists messenger_order_drafts_legacy_uuid_lookup_idx
  on public.messenger_order_drafts (company_id, legacy_workflow_uuid)
  where legacy_workflow_uuid is not null;

create table if not exists public.messenger_order_draft_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  draft_id uuid not null,
  item_payload jsonb not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint messenger_order_draft_items_draft_company_fk
    foreign key (draft_id, company_id)
    references public.messenger_order_drafts (id, company_id)
    on delete restrict
);

create index if not exists messenger_order_draft_items_draft_idx
  on public.messenger_order_draft_items (company_id, draft_id, sort_order);

create table if not exists public.messenger_order_draft_photos (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  draft_id uuid not null,
  storage_bucket text not null default 'messenger-photos',
  storage_object_path text not null,
  mime_type text,
  file_size_bytes bigint check (file_size_bytes is null or file_size_bytes >= 0),
  uploaded_at timestamptz not null default now(),
  constraint messenger_order_draft_photos_draft_company_fk
    foreign key (draft_id, company_id)
    references public.messenger_order_drafts (id, company_id)
    on delete restrict,
  constraint messenger_order_draft_photos_object_unique
    unique (storage_bucket, storage_object_path)
);

create index if not exists messenger_order_draft_photos_draft_idx
  on public.messenger_order_draft_photos (company_id, draft_id, uploaded_at);

-- Future prerequisite after orders receives a reviewed company_id:
-- alter table public.orders
--   add constraint orders_id_company_unique unique (id, company_id);
--
-- create table public.messenger_order_draft_orders (
--   id uuid primary key default gen_random_uuid(),
--   company_id uuid not null,
--   draft_id uuid not null,
--   order_id bigint not null,
--   linked_at timestamptz not null default now(),
--   constraint messenger_order_draft_orders_draft_company_fk
--     foreign key (draft_id, company_id)
--     references public.messenger_order_drafts (id, company_id)
--     on delete restrict,
--   constraint messenger_order_draft_orders_order_company_fk
--     foreign key (order_id, company_id)
--     references public.orders (id, company_id)
--     on delete restrict,
--   constraint messenger_order_draft_orders_one_order_per_draft unique (draft_id),
--   constraint messenger_order_draft_orders_one_draft_per_order unique (order_id),
--   constraint messenger_order_draft_orders_id_company_unique unique (id, company_id)
-- );
--
-- After the complete table set is reviewed, separately add:
-- 1. RLS enablement and policies for every table.
-- 2. Explicit GRANTs only for intended API access; grants are separate from RLS.
-- 3. Server-only photo retrieval and Storage authorization.
-- 4. Updated_at triggers, audit trail, and atomic confirmation transaction.
-- 5. Composite FK/index review and query-plan checks.
--
-- Do not run this file against production. No data backfill is included.
