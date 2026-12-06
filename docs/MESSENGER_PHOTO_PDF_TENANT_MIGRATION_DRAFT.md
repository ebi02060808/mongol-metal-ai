# Messenger photo and quote-PDF tenant migration draft

Date: 2026-12-06
Branch: `messenger-webhook-event-contracts`
Status: design only — not an executable migration

## Purpose

Define the minimum data contract needed before connecting the pure tenant resolver to dashboard photo APIs, quote-PDF delivery, or the production webhook. This draft deliberately does not assume legacy sender IDs, phone numbers, or order numbers are globally unique.

No production schema, RLS, storage object, customer record, credential, Meta setting, or deployment is changed by this document.

## Trusted Page connection

A server-only Page connection record must provide:

- `id`: immutable primary key for this Page connection.
- `company_id`: owning company/tenant.
- `page_id`: Meta Page ID, stored as text.
- `status`: only `active` connections may receive events or send messages.
- `credential_secret_ref`: reference to a secret manager entry; never a plaintext Page token.
- timestamps and revocation metadata.

Required integrity rules:

- A Page ID may resolve to exactly one active connection for the applicable integration environment.
- Connection IDs are immutable and never reassigned to another company or Page.
- Revoked/inactive connections cannot be used for reads, sends, or webhook dispatch.
- The secret reference is not selectable by browser clients and the underlying token is never returned by an API.

## Tenant ownership columns

The target model requires explicit tenant ownership on every relation in the photo/PDF chain.

| Relation | Required keys | Notes |
| --- | --- | --- |
| Orders | `company_id` | Must match the company of the authenticated dashboard membership. Keep the current order primary key during transition. |
| Messenger sessions | `company_id`, `page_connection_id`, `page_id` | Session identity must be unique within its Page connection, not globally inferred from sender ID. |
| Messenger order photos | `company_id`, `page_connection_id`, `session_id`, `order_id`, `storage_path` | The session and order must belong to the same company and Page connection. |
| Quote PDF metadata | `company_id`, `page_connection_id`, `order_id`, `storage_path` | Delivery recipient must be resolved from a session in that exact Page connection. |
| Webhook event receipt | `page_connection_id`, provider event/message ID | Unique idempotency key scoped to the Page connection. |

Use foreign keys or equivalent database-enforced constraints for company, Page connection, session, order, and photo/PDF associations. Where a composite foreign key is needed to prevent cross-tenant links, include the tenant key in both the referenced unique key and the referencing constraint.

## Storage contract

- Keep photo and quote-PDF buckets private.
- New object paths must be generated server-side under `{company_id}/orders/{order_id}/...`.
- The database row is authoritative; do not authorize from a caller-supplied object path.
- Before signing or downloading, verify the authenticated member, company, order, Page connection, and metadata row all agree.
- Reject absolute paths, traversal segments, empty path segments, and paths outside the exact company/order prefix.
- Do not move or delete legacy objects until every legacy row has been reconciled and a rollback/retention plan is approved.

## Authorization contract

Dashboard reads must first authenticate the user and resolve one active company membership. Then:

1. Confirm the order belongs to that company.
2. Apply the existing employee assignment/capability rule.
3. Resolve only sessions with the same `company_id` and `page_connection_id`.
4. Resolve photo/PDF metadata only through the selected session and exact order.
5. Sign only the database-returned private object after all checks pass.

Webhook sends must first verify the Meta HMAC against raw request bytes, resolve each `entry.id` to exactly one active Page connection, and retrieve that connection's credential from the server-only secret store. There must be no global `PAGE_ACCESS_TOKEN` fallback in multi-company mode.

## Backfill and cutover gates

Do not backfill by sender ID, phone, or order number alone. Before any migration:

1. Inventory every legacy session, photo, order, and quote-PDF association.
2. Identify authoritative evidence linking each legacy row to a company and Page connection.
3. Classify each row as uniquely matched, ambiguous, orphaned, or invalid.
4. Backfill only uniquely matched rows; quarantine the rest for manual review.
5. Compare row counts, ownership distributions, and object-path ownership before/after in an isolated database.
6. Add constraints only after orphan/duplicate reports are clean.
7. Test RLS as company A, company B, assigned employee, unassigned employee, revoked Page, and unauthenticated caller.
8. Verify signed URLs cannot be obtained for cross-company, cross-Page, cross-order, or quarantined records.
9. Prepare rollback that restores the old read path without exposing cross-company data.
10. Obtain explicit approval before production migration, Meta credential changes, webhook cutover, or deployment.

## Required integration tests

- Two companies use the same phone, sender ID, and order number; no cross-company lookup or send occurs.
- One company has two Pages; a session/photo/PDF from Page A cannot be read or sent through Page B unless the data model explicitly associates it with both.
- Inactive, revoked, missing, or ambiguous Page connections fail closed.
- An order, session, photo, or PDF with mismatched company/Page/order keys cannot be signed, downloaded, or sent.
- Legacy rows without trusted tenant keys are excluded.
- Duplicate provider event IDs are idempotent within a Page connection but independent across different Page connections.
- Page token lookup never falls back to a global environment token.
- No customer message, phone, access token, signature, or raw webhook body appears in logs.

## Current implementation boundary

The current pure helper `lib/messenger-tenant-record-resolver.js` checks a supplied verified connection and in-memory records. It does not query Supabase, enforce RLS, authenticate a dashboard user, sign storage objects, retrieve credentials, or call Meta.

The current photo APIs still use legacy `messenger_sessions.order_number` lookup. The quote-PDF route still resolves a sender from legacy phone-matched sessions and uses the global Page token. The webhook still uses the global Page token. These routes must not be described as multi-company safe.

## Approval boundary

This is a planning artifact only. It does not authorize or perform production database changes, RLS changes, legacy data backfill, storage migration, token management, Meta configuration, webhook cutover, payments, or deployment.


## Live schema delta verified 2026-12-06 (read-only)

The connected production schema was inspected through metadata-only SELECT queries after the original draft was written. This section supersedes any assumptions that legacy IDs share a type or are already linked by database constraints.

| Live relation | Actual identity columns |
|---|---|
| `orders` | `id bigint` primary key; `user_id uuid` owner key |
| `admin_users` | `user_id uuid` primary key; `owner_user_id uuid NOT NULL` |
| `messenger_sessions` | `sender_id text` primary key; `order_id text`; `order_number text` |
| `messenger_order_photos` | `id uuid` primary key; `order_id uuid`; `sender_id text`; `file_path text` |
| `messenger_order_items` | `id bigint` primary key; `order_id text`; `sender_id text` |
| `orders` quote path | `quote_pdf_path text`; no separate quote-PDF metadata table was found |

Additional confirmed facts:

- No dedicated `companies` or `page_connections` table currently exists in `public`.
- No FK currently links Messenger sessions, photos, or items to `orders`; the Messenger table relationships are application-level conventions.
- The current `messenger_sessions` primary key is only `sender_id`, which is not sufficient for multi-Page sender isolation.
- Both relevant Storage buckets exist and are private: `messenger-photos` (10 MiB, JPEG/PNG/WebP) and `quote-pdfs` (5 MiB, PDF).
- No Storage policies were returned by the metadata query against `pg_policies`; actual object access must be tested in a disposable environment with the real authenticated and service roles.
- The legacy photo `order_id` is UUID while session `order_id` is text and business `orders.id` is bigint. A textual UUID value may be present in the session, but that semantic link has not yet been proven by the schema alone.

### Migration design consequence

Do not add a direct FK from legacy `messenger_order_photos.order_id` to `orders.id`. Do not cast IDs to force a join. The v2 design must create immutable draft/conversation identities and an explicit, auditable mapping from legacy workflow identity to business order identity. Backfill only uniquely evidenced mappings; leave ambiguous/orphaned rows unchanged and quarantined. Keep the legacy columns in place until the replacement path is independently rehearsed and approved.
