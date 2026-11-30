-- Mongol Metal AI: Messenger event receipt / idempotency table
-- DESIGN DRAFT ONLY. DO NOT RUN AGAINST PRODUCTION.
-- Review the prerequisites and existing schema before any execution.

-- INTENDED GUARANTEE
-- A provider event key can be claimed only once for a given company + Page connection.
-- Concurrent INSERT attempts are serialized by PostgreSQL's unique index/constraint.
-- The application must treat INSERT ... ON CONFLICT DO NOTHING RETURNING id:
--   one returned row = this request claimed the event;
--   zero returned rows = this event was already claimed.
--
-- LIVE SCHEMA AUDIT (2026-11-30): public.companies, public.company_integrations,
-- and public.messenger_event_receipts do NOT exist in the connected project.
-- This script cannot be run against the current Supabase project as-is.
-- See docs/MESSENGER_EVENT_RECEIPTS_LIVE_SCHEMA_PREREQUISITE_AUDIT.md.
--
-- PREREQUISITES TO VERIFY IN AN ISOLATED DATABASE:
-- 1. public.companies(id uuid) exists.
-- 2. public.company_integrations(id uuid, company_id uuid, provider text,
--    external_account_id text, status text) exists and represents Meta Page links.
-- 3. company_integrations has UNIQUE (id, company_id), so the composite FK
--    below prevents a Page connection from being attached to the wrong company.
-- 4. Decide whether this should reference a dedicated messenger_page_connections
--    table instead. Do not create or alter prerequisite tables from this draft.
--
-- Proposed table:

create table if not exists public.messenger_event_receipts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  page_connection_id uuid not null,
  provider_event_key text not null,
  event_type text not null,
  processing_status text not null default 'received',
  received_at timestamptz not null default now(),
  processing_started_at timestamptz,
  processed_at timestamptz,
  attempt_count integer not null default 0,
  last_error_code text,
  correlation_id uuid,
  constraint messenger_event_receipts_company_fk
    foreign key (company_id)
    references public.companies(id)
    on delete restrict,
  constraint messenger_event_receipts_page_company_fk
    foreign key (page_connection_id, company_id)
    references public.company_integrations(id, company_id)
    on delete restrict,
  constraint messenger_event_receipts_event_key_nonempty
    check (length(btrim(provider_event_key)) > 0),
  constraint messenger_event_receipts_event_type_check
    check (event_type in ('message', 'postback', 'delivery', 'read', 'referral', 'optin')),
  constraint messenger_event_receipts_status_check
    check (processing_status in ('received', 'processing', 'processed', 'failed_retryable', 'failed_terminal')),
  constraint messenger_event_receipts_attempt_count_check
    check (attempt_count >= 0),
  constraint messenger_event_receipts_unique_provider_event
    unique (company_id, page_connection_id, provider_event_key)
);

create index if not exists messenger_event_receipts_company_received_idx
  on public.messenger_event_receipts (company_id, received_at desc);

create index if not exists messenger_event_receipts_retry_idx
  on public.messenger_event_receipts (processing_status, received_at)
  where processing_status in ('received', 'failed_retryable');

-- Atomic claim example (run inside the same transaction as the business changes
-- where feasible; do not perform a separate SELECT-before-INSERT):
--
-- insert into public.messenger_event_receipts
--   (company_id, page_connection_id, provider_event_key, event_type, correlation_id)
-- values
--   ($1, $2, $3, $4, $5)
-- on conflict (company_id, page_connection_id, provider_event_key) do nothing
-- returning id;
--
-- Only the request that receives a row may start first-time processing.
-- A request receiving no row must inspect the existing receipt's status under
-- trusted server authorization and must not create another order.
--
-- SECURITY / RLS REVIEW REQUIRED BEFORE EXECUTION:
-- - Enable RLS and keep this table unavailable to anon/authenticated browser roles.
-- - Grant only the required server-side role access after reviewing the project's
--   current Supabase grants and service-role usage.
-- - Service-role code bypasses RLS: every API must independently verify the
--   authenticated actor, active company membership, company status, and Page
--   connection/company relationship before inserting or reading receipts.
-- - Never store raw payloads, message text, customer phone numbers, attachment
--   URLs, access tokens, or signatures in this table.
--
-- RETRY / TRANSACTION DESIGN REQUIRED:
-- - Define how a worker recovers rows left in 'processing' after a crash.
-- - Increment attempt_count atomically and use bounded retry/backoff.
-- - Do not mark an event 'processed' before the associated order/session changes
--   have committed successfully.
-- - External Meta sends cannot be rolled back with a DB transaction. Use an
--   outbox/dispatch record with its own idempotency key before sending replies.
--
-- ROLLBACK (only after separately approved use and after confirming no dependent
-- production data): DROP TABLE public.messenger_event_receipts;
-- This draft has not been executed.
