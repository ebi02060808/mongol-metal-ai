# Multi-Company Messenger Worker — Database Design Draft

**Status:** architecture proposal only. No production migration, Supabase DDL, grants, RLS policies, secrets, Meta settings, or deployment changes were made.

**Branch:** `messenger-webhook-event-contracts`

## 1. Goal and boundaries

Prepare a tenant-safe database contract for a future Messenger worker while preserving the existing Mongol Metal order, finance, and Messenger workflows.

This design is not enabled in the production webhook. The current webhook remains a legacy single-company path using a global Page token; do not route additional Pages to it.

## 2. Proposed logical model

All identifiers below are UUIDs unless otherwise noted. Every tenant-owned row carries `company_id`. A Page connection is an immutable tenant-scoped identity; reconnecting a Page should create a new connection record or an explicitly audited credential version, not silently change ownership.

### `companies`
- `id`, `name`, `status` (active / suspended / closed), timestamps.
- Company status is checked on every trusted server operation and immediately before an outbound send.

### `company_memberships`
- `company_id`, `user_id` (Auth user), `role` (owner / admin / manager / employee), status, timestamps.
- Unique `(company_id, user_id)`; index `(user_id, status)`.
- Do not treat client-editable user metadata as authorization. Role and membership status come from trusted database rows.
- Keep granular capabilities in a normalized permission mapping or a validated server-side permission catalogue. Do not let a client submit arbitrary permission JSON and have it become authoritative.

### `page_connections`
- `id`, `company_id`, `facebook_page_id`, `connection_status` (pending / active / revoked / error), safe display metadata, timestamps.
- Unique `(company_id, id)` to support tenant-preserving composite foreign keys.
- A Page ID should have at most one active connection across all companies (partial unique index on `facebook_page_id` where status = active). Duplicate or ambiguous mappings fail closed.
- Do not expose credential columns in this table or in browser-readable views.

### Protected Page credentials
- Store credential material separately in a private, non-API-exposed schema or external secret manager.
- Prefer envelope encryption with a managed key outside the database; the encryption key must not be stored beside the ciphertext.
- Only the trusted server worker can decrypt at send time. Never put tokens in browser responses, logs, webhook receipts, outbox payloads, analytics, or error messages.
- Rotation/revocation must be auditable. A credential lookup must match the exact active `page_connection_id` and `company_id`.

### `messenger_event_receipts`
- `id`, `company_id`, `page_connection_id`, `provider_event_key`, event type, status, received/processing/processed timestamps, attempt count, sanitized error code.
- Unique `(page_connection_id, provider_event_key)`.
- Composite FK `(company_id, page_connection_id)` → `page_connections(company_id, id)`.
- Do not store raw webhook bodies, message text, access tokens, App Secret, or unnecessary sender identifiers.
- The current normalizer only has a stable idempotency key for message events with Meta `mid`. Events without a stable provider ID must not trigger non-idempotent business actions until their deduplication contract is defined.

### `messenger_outbox`
- `id`, `company_id`, `page_connection_id`, `event_receipt_id`, effect type, recipient ID, deterministic effect key, minimal payload, status, attempt count, next attempt, lease expiry, lease token, sent timestamp, sanitized error code, timestamps.
- Composite FK `(company_id, page_connection_id)` → `page_connections(company_id, id)`.
- Composite FK linking `event_receipt_id` to a receipt with the same company and Page connection.
- Unique `(company_id, page_connection_id, outbox_key)`.
- Claim index should support due pending/retryable rows and expired processing leases. Validate the final index with representative `EXPLAIN (ANALYZE, BUFFERS)` before production use.
- Payload contains only the intended outbound text/quick-reply data or a stable attachment reference. No credential-like fields, raw inbound payloads, or unnecessary personal data.

## 3. Tenant integrity rules

1. Resolve `entry.id` / recipient Page ID to exactly one active Page connection using trusted server-side rows.
2. Derive `company_id` from that connection. Never trust a company ID, user ID, Page token, or tenant selector supplied by the webhook body or browser.
3. Require company active + Page connection active before processing and re-check both immediately before dispatch.
4. Every child record carries `company_id` and uses composite foreign keys where the parent is tenant-scoped. A normal FK on a globally unique UUID alone does not prove that the child and parent belong to the same tenant.
5. Unknown, duplicate, suspended, revoked, or mismatched Page connections fail closed. There is no fallback to the legacy global `PAGE_ACCESS_TOKEN`.
6. Conversation identity includes Page connection plus sender ID; sender ID alone is not globally unique across Pages.

## 4. Transaction and worker lifecycle

### Webhook transaction
- Verify raw-body HMAC and enforce body-size limits before JSON parsing.
- Normalize and validate Page recipient consistency.
- In one database transaction: claim the stable event receipt, perform the business database mutation, and insert the corresponding outbox intent(s).
- Commit all three together. If any step fails, roll back all database effects.
- Do not make external Meta calls inside this transaction.

### Worker
- Claim a bounded batch in a short transaction using row locks with `FOR UPDATE SKIP LOCKED`; commit before network I/O.
- A claim sets a fresh unpredictable lease token, expiry, processing status, and increments attempt count.
- Reclaim an expired lease only after the database confirms expiry; replace the token on every reclaim.
- Resolve current active company/Page and its credential immediately before sending.
- Call Meta outside the database transaction.
- Persist sent/retryable-failed/dead-letter only with a compare-and-set predicate matching the current row ID, processing state, and lease token. A zero-row update means the worker lost ownership and must not overwrite the newer state.
- Clear lease token and expiry on terminal or retryable transition.
- Use bounded exponential backoff and a maximum attempt count. Keep error codes sanitized; do not log raw Meta responses or secrets.

### Delivery semantics
The outbox provides durable at-least-once attempts, not exactly-once delivery. A remote Meta send may succeed while its response is lost. Retrying an ambiguous timeout can duplicate a message. Classify ambiguous outcomes separately; for effects where duplication is harmful, send them to operator review rather than retrying blindly.

## 5. RLS, grants, and service boundary

- Enable RLS on every table in an exposed schema. Prefer putting credential material and worker-only tables in a private, non-exposed schema.
- Browser roles receive only the minimum table grants needed for safe company-scoped reads/writes. For Messenger receipts, raw outbox, and credential material, default to no direct `anon` or `authenticated` access; expose only safe server-validated projections or endpoints where required.
- Membership policies must verify the authenticated user against trusted `company_memberships` rows. Use `TO authenticated` plus explicit membership/ownership predicates; authentication alone is not authorization.
- Any UPDATE policy needs both `USING` and `WITH CHECK` so a row cannot be reassigned to another tenant.
- Avoid views that accidentally bypass RLS. On PostgreSQL 15+, use `security_invoker = true` for views intended to respect caller privileges and underlying RLS.
- Do not create broad `SECURITY DEFINER` functions as a shortcut. If a narrowly scoped privileged function is unavoidable, use a fixed safe `search_path`, fully qualified object names, explicit caller/tenant validation, and revoke default PUBLIC/anon execute privileges.
- A service-role worker bypasses RLS. It must therefore enforce tenant predicates in every query and use composite foreign keys/unique constraints as defense in depth. Never expose service-role or secret keys to the browser.
- Granting access to a table and enabling RLS are separate controls. Supabase's Data API no longer automatically exposes new public tables by default for all projects after the 2026-10-30 rollout; explicitly review required grants and API exposure rather than assuming either access or inaccessibility.

## 6. Suspension, disconnect, and credential rotation

- Suspending a company blocks new event processing and outbound dispatch; existing outbox rows remain durable but are not sent while suspended.
- Revoking a Page connection blocks dispatch immediately, even if an outbox row is already pending or leased.
- A worker re-checks status just before the Meta call. If status changes after the check while a request is in flight, the remote effect may still complete; record this operational limitation.
- Credential rotation is bound to one Page connection. Never reuse a token across companies or Pages.
- Reconnection and reassignment require an audited administrative workflow; do not silently transfer a Page connection between tenants.

## 7. Required isolated tests before any production proposal

### Referential integrity and uniqueness
- Cross-company Page/receipt/outbox references rejected by composite FKs.
- Duplicate Page ID active connection rejected.
- Duplicate event receipt and duplicate effect rejected within one Page scope.
- Same provider key on a different Page remains a separate event.

### Authorization
- Anonymous and authenticated browser roles cannot read raw credentials or worker outbox rows.
- Company A member cannot read or mutate Company B memberships, Page connections, receipts, or outbox.
- Employee permissions are narrower than company admin permissions.
- Tenant reassignment through INSERT/UPDATE is rejected.
- Worker-only operations succeed only through the trusted server boundary.

### Concurrency and failure
- Concurrent receipt claims create one receipt.
- Concurrent workers cannot own the same live lease.
- Expired lease recovery replaces the token.
- A stale worker cannot mark a reclaimed item sent, retryable, or dead-letter.
- Failure between business write and outbox insert rolls back both.
- Meta definite rejection, transient error, timeout/ambiguous outcome, and max-attempt dead-letter paths are covered.
- Company suspension/Page revocation blocks a pending or reclaimed dispatch.

### Regression and rollout gates
- Existing Mongol Metal quote, order, payment, PDF attachment, and quick-reply flows pass regression tests.
- Verify all browser bundles, server routes, scheduled jobs, external integrations, and manual workflows before tightening legacy table grants.
- Review backup/restore and rollback plan.
- Real Meta test Pages and credentials are used only in a later explicitly approved test phase.
- Production migration and deployment require separate explicit approval.

## 8. Current state and non-goals

- Existing JavaScript helpers and ephemeral PostgreSQL rehearsals remain contract tests only.
- The production webhook is still single-tenant and still uses the legacy global Page token.
- No tenant tables or `company_id` columns have been added to production.
- No live Supabase DDL, data, grants, RLS policies, token storage, Meta configuration, or Vercel deployment was changed.
- This document is a reviewable design draft, not executable migration SQL and not a production-readiness claim.
