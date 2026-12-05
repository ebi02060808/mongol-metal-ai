-- DESIGN DRAFT ONLY. DO NOT RUN AGAINST PRODUCTION.
-- Proposed Mongol Metal-only QPay storage model.
-- Requires review against the live schema and explicit approval before migration.
-- No production table, policy, grant, trigger, or RPC is created by this file.

create table if not exists public.qpay_invoice_intents (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id),
  order_id bigint not null references public.orders(id),
  actor_user_id uuid not null references auth.users(id),
  request_id uuid not null,
  payload_fingerprint text not null,
  sender_invoice_no text not null,
  qpay_invoice_id text,
  amount_mnt bigint not null check (amount_mnt > 0),
  currency text not null default 'MNT' check (currency = 'MNT'),
  status text not null default 'creating'
    check (status in ('creating','pending','paid','expired','cancelled','failed','review_required')),
  expires_at timestamptz,
  verified_payment_id text,
  paid_amount_mnt bigint check (paid_amount_mnt is null or paid_amount_mnt > 0),
  verified_payment_date date,
  payment_result jsonb,
  review_reason_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_user_id, actor_user_id, request_id),
  unique (sender_invoice_no),
  check (
    (status = 'paid' and verified_payment_id is not null and paid_amount_mnt = amount_mnt)
    or status <> 'paid'
  )
);

create unique index if not exists qpay_invoice_intents_provider_invoice_uidx
  on public.qpay_invoice_intents (qpay_invoice_id)
  where qpay_invoice_id is not null;

create unique index if not exists qpay_invoice_intents_verified_payment_uidx
  on public.qpay_invoice_intents (verified_payment_id)
  where verified_payment_id is not null;

create table if not exists public.qpay_callback_receipts (
  id uuid primary key default gen_random_uuid(),
  invoice_intent_id uuid not null references public.qpay_invoice_intents(id),
  provider_event_key text,
  received_at timestamptz not null default now(),
  verification_status text not null default 'received'
    check (verification_status in ('received','verified','rejected','duplicate','review_required')),
  verified_payment_id text,
  safe_error_code text,
  payload_fingerprint text,
  created_at timestamptz not null default now()
);

create unique index if not exists qpay_callback_receipts_provider_event_uidx
  on public.qpay_callback_receipts (invoice_intent_id, provider_event_key)
  where provider_event_key is not null;

create unique index if not exists qpay_callback_receipts_payment_uidx
  on public.qpay_callback_receipts (verified_payment_id)
  where verified_payment_id is not null;

-- Security review required before implementation:
-- * Keep tables inaccessible to anon/authenticated browser roles.
-- * Use a narrowly scoped server-only service path after explicit actor/owner checks.
-- * Do not add broad grants or client-side RLS policies as a shortcut.
-- * Store the canonical request fingerprint and original verified payment result for safe replay.
-- * Payment verification and finance/order/history writes must be one atomic DB operation.
-- * Confirm whether gen_random_uuid() and referenced column types match the deployed project.
