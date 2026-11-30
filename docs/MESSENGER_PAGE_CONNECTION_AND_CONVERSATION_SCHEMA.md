# Company-specific Facebook Page and Messenger Data Model

Status: design-only proposal. This document does not authorize a production schema change, deployment, Meta webhook switch, or token migration.

## Goals

- Route each Meta webhook event to exactly one company through the Facebook Page ID.
- Keep each company's Page connection, conversations, event receipts, orders, and staff access isolated.
- Preserve legacy Messenger records until their ownership and order relationships are reconciled.
- Never expose Page access tokens to browser clients, logs, or ordinary table reads.

## 1. Dedicated Page connection table

Use `messenger_page_connections` rather than a generic integration row for Meta Page-specific state.

Proposed fields:
- `id uuid primary key`
- `company_id uuid not null`
- `facebook_page_id text not null unique` — globally unique across connected and disconnected records; prevents one Page being assigned to two tenants at once.
- `page_name text`
- `connection_status text not null` — constrained to `pending`, `active`, `disconnected`, `revoked`, or `error`.
- `page_token_secret_ref text` — opaque reference to a server-side secret; never the raw token.
- `verify_token_secret_ref text` — opaque reference to the Page-specific webhook verification secret; never the raw verify token.
- `connected_by uuid`, `created_at timestamptz`, `updated_at timestamptz`, `disconnected_at timestamptz`.

Constraints:
- Composite unique `(id, company_id)` to support tenant-safe composite foreign keys.
- Foreign key `company_id -> companies(id)`.
- Do not permit a Page ID to be assigned to another company merely by changing status. Reassignment must be an explicit, audited platform-admin operation after the previous connection is disconnected and ownership is confirmed.
- Meta App Secret remains app-level server configuration, not a per-Page token. Do not store it in this table.

Secret handling:
- The DB stores only secret references. A trusted server-side secret manager or encrypted secret store must hold the actual Page token and verify token.
- Secret lookup must happen only in server code after resolving the trusted Page connection.
- Never return secret refs or secret values from public/admin list endpoints unless a narrowly scoped server operation requires the opaque reference.
- Rotate/revoke tokens on disconnect or suspected compromise; redact authorization headers and token-bearing provider errors.

## 2. New conversation table; do not mutate legacy sessions yet

The live legacy `messenger_sessions` table uses `sender_id` as its primary key and has no tenant or Page-connection columns. Do not repurpose that key or add a guessed company assignment.

Create a separate `messenger_conversations_v2` table for new tenant-aware traffic:
- `id uuid primary key default gen_random_uuid()`
- `company_id uuid not null`
- `page_connection_id uuid not null`
- `sender_id text not null`
- `conversation_state jsonb not null default '{}'`
- `last_message_at timestamptz`, `created_at timestamptz not null default now()`, `updated_at timestamptz not null default now()`
- optional `linked_order_id bigint` only after the order relationship and authorization model are confirmed.

Required constraints:
- Composite FK `(page_connection_id, company_id) -> messenger_page_connections(id, company_id)`.
- Unique `(page_connection_id, sender_id)`, so one sender has one conversation per Facebook Page connection.
- Index `(company_id, last_message_at desc)` for tenant-scoped inbox queries.
- Any linked order must be tenant-safe. Prefer a composite FK to an order table that also has `(id, company_id)`; do not add a plain cross-tenant order reference.

The existing `messenger_sessions`, `messenger_order_items`, and `messenger_order_photos` remain untouched until a separate migration plan has verified each row's Page, company, sender, and order mapping.

## 3. Event receipt relationship

The event receipt table should reference `messenger_page_connections`, not a generic `company_integrations` row:
- `company_id`
- `page_connection_id`
- `provider_event_key`
- `event_type`
- `processing_status`
- receipt and retry timestamps / safe error code.

Use a composite FK `(page_connection_id, company_id)` to the Page connection and a unique key `(company_id, page_connection_id, provider_event_key)`. Claiming a receipt must be atomic (insert-on-conflict) in the database; the existing pure JavaScript duplicate-check helper is not concurrency-safe.

## 4. Webhook routing sequence

1. Verify the raw request body with the app-level Meta App Secret before processing.
2. Normalize the event and extract the recipient Page ID.
3. Look up exactly one Page connection by `facebook_page_id`; require `connection_status = 'active'`.
4. Resolve its company from the trusted database row. Never accept `company_id` from the webhook body as authority.
5. Validate the event recipient/Page ID against that connection.
6. Atomically claim the event receipt using the connection and stable provider event key.
7. Create/update the tenant-scoped conversation using `(page_connection_id, sender_id)`.
8. Process business actions through company-scoped server authorization and an outbox/retry design.
9. A duplicate receipt must not repeat order creation, payment, or other side effects.

Unknown, disconnected, revoked, or ambiguous Page IDs must be rejected without falling back to the legacy global Page token.

## 5. Migration gates

No legacy row is automatically assigned to Mongol Metal merely because it currently exists in the single-company installation. Before migration:
- Establish a trusted mapping from each legacy Messenger session to its Facebook Page ID and sender.
- Establish the true relationship between legacy Messenger item/photo rows and `orders`.
- Resolve the observed type mismatch: `messenger_order_photos.order_id` is UUID while `orders.id` is bigint. Do not cast, truncate, or join these values by assumption.
- Produce counts for matched, unmatched, and ambiguous rows without exposing message content or customer PII.
- Require a reviewed, reversible backfill plan and a reconciliation report.
- Keep legacy reads available until the new inbox has been validated.

## 6. Security and rollout gates

- RLS must scope every tenant-owned row by active company membership; a company ID supplied by a client is only a selector, never proof of membership.
- Use composite foreign keys to prevent cross-company references.
- No browser-side direct access to Page tokens or secret references.
- No webhook route wiring until Page lookup, receipt claim, tenant-scoped conversation writes, and outbox behavior are implemented and tested against a non-production database.
- No Meta webhook subscription change until a safe Preview environment is available and verified.
- Existing production orders, payments, finance, staff, and Messenger records must remain unchanged throughout this design phase.

## Explicit non-actions

This proposal creates no tables, policies, secrets, functions, or production changes. It is a logical design for review only.
