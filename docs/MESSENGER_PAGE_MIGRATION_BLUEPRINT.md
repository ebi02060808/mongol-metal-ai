# Messenger Page isolation — migration blueprint (design only)

Date: 2026-12-30  
Status: Draft for isolated review; **not an executable migration**.

## Scope and non-goals

This blueprint describes the future multi-company Messenger data model and a safe transition from the current single-Page implementation. It does not change the production database, webhook, Messenger credentials, or live site. No SQL migration is authorized by this document.

The current tenant owner convention is `orders.user_id`; employee membership maps through `admin_users.owner_user_id`. Messenger Page ownership must resolve to this same company-owner UUID.

## Verified current schema constraints

The live schema audit found:

- `messenger_sessions.sender_id` is the sole primary key. The same person cannot have independent rows for two Facebook Pages.
- `messenger_sessions` has no `page_id` or `owner_user_id`; its `order_id` is `text`.
- `messenger_order_items` has no Page or owner columns; it carries `order_id text` and `sender_id text`.
- `messenger_order_photos` has no Page or owner columns; it carries `order_id uuid` and `sender_id text`.
- Therefore, session/photo/item joins cannot be safely migrated by assuming that the current `sender_id` or `order_id` identifies a tenant. The text/UUID mismatch also means that any conversion must validate UUID syntax and exact matching before it is attempted.
- `orders.id` is `bigint`, while the Messenger session `order_id` is a generated UUID-like text value. It is not the same identifier as `orders.id`.
- `admin_users.owner_user_id` is the existing company membership relationship. Do not select the first admin row to determine Page ownership.

These facts rule out a blind in-place primary-key change and blind historical backfill.

## Target identity model

### Page integration registry

Proposed logical record:

| Field | Purpose |
|---|---|
| `id uuid` | Internal integration identity |
| `page_id text` | Facebook Page ID; unique across all active and inactive records |
| `owner_user_id uuid` | Company owner; references `auth.users(id)` |
| `active boolean` | Explicit enable/disable switch |
| `page_token_secret_id uuid` | Reference to a server-side secret; never the token itself |
| `created_at / updated_at` | Audit timestamps |

Rules:
- Enforce a unique constraint on `page_id` (including inactive integrations) so an old Page cannot be accidentally assigned to another company.
- Resolve exactly one record by `entry.id`; unknown, inactive, duplicate, ownerless, or secretless mappings fail closed.
- Do not infer ownership from sender ID, phone, order number, the first admin, or a default token.
- Keep the Page token and Meta App Secret in a server-side secret facility such as Supabase Vault or managed server environment secrets. Store only a secret reference in the integration record. Verify the actual Vault schema/extension and retrieval permissions before selecting an implementation.
- The registry must not be readable or writable by `anon` or ordinary `authenticated` users. If the existing Vercel server accesses it through PostgREST, explicitly design a narrow server-only access path; do not expose a broad private schema or a general-purpose SECURITY DEFINER lookup. Any privileged function must pin `search_path`, validate caller/role, and revoke EXECUTE from PUBLIC, anon, and authenticated.

### Conversation and child records

Canonical conversation identity is `(page_id, sender_id)`, with a generated internal `session_id uuid` primary key.

Every session must carry:
- `session_id uuid`
- `page_id text`
- `owner_user_id uuid`
- `sender_id text`
- existing conversation fields (step, product, dimensions, contact details, quote mode, timestamps)

Enforce:
- unique `(page_id, sender_id)`
- unique `(session_id, page_id, owner_user_id)` to support composite tenant-safe foreign keys.

Every Messenger item and photo row must carry `session_id`, `page_id`, and `owner_user_id`. Add composite foreign keys to the session's `(session_id, page_id, owner_user_id)` key. Keep `sender_id` only as event/customer metadata, not as the relationship key.

Keep the existing Messenger conversation `order_id` as a separately named legacy/conversation correlation value until all code is cut over. Do not confuse it with `orders.id bigint`. Photo storage paths must include tenant and Page scope, e.g. `owner_user_id/page_id/session_id/object`; object policies must verify the same owner boundary.

For Messenger-created `orders`, set `orders.user_id = owner_user_id` resolved from the Page integration. Store a stable Page/session relationship on the order (or an explicit integration/session foreign key) so later PDF and photo endpoints can verify the exact tenant without order-number-only matching.

## Migration approach: expand, reconcile, cut over, contract

### Phase 0 — preflight and backup

1. Capture a fresh schema-only snapshot and exact row counts for sessions, items, photos, storage objects, and orders immediately before the change.
2. Verify the complete migration chain and compare it with the live schema. The currently recorded migration history is not sufficient evidence that a clean database can be recreated.
3. Take and verify a recoverable backup. Test restore in a disposable PostgreSQL 17 environment.
4. Inventory current Page token, Meta App Secret, webhook configuration, and storage paths without printing secrets into logs or Git.
5. Schedule a short Messenger intake pause for the cutover window; do not allow writes while legacy rows are being snapshotted and reconciled.

### Phase 1 — additive schema only

1. Create the Page integration registry with unique Page ID and owner FK.
2. Add nullable Page/owner/session identity columns and a generated UUID session key to the existing Messenger tables, or create parallel v2 tables if a safe compatibility window cannot be achieved.
3. Add new indexes and composite constraints as NOT VALID where PostgreSQL supports it; validate only after data reconciliation.
4. Do not drop the current sender-only primary key until all application code is ready for the new identity and the migration has a tested rollback.
5. Do not enable any new Page mapping until the endpoint integration and synthetic tests are complete.

### Phase 2 — legacy quarantine and reconciliation

1. Copy all existing sessions, items, photos, and their relevant metadata into immutable, access-restricted legacy/quarantine tables or a verified backup.
2. Mark each legacy record as `unresolved_legacy`; do not assign a Page or company based solely on sender ID, phone, order number, creation order, or the first admin.
3. Reconcile only when there is independent, auditable evidence tying a record to exactly one Page and one company owner. Record the evidence and operator decision.
4. If a record cannot be proven, leave it quarantined and do not expose it to the new multi-company endpoints. Preserve it for manual review/export.
5. Validate UUID-shaped legacy `order_id` values before any conversion. Reject malformed or ambiguous mappings; never silently cast all rows.

### Phase 3 — application cutover

1. Capture the raw HTTP request bytes and validate `X-Hub-Signature-256` with the Meta App Secret before JSON parsing, logging, database writes, or outbound messages.
2. For every webhook entry, resolve `entry.id` to exactly one active integration; bind owner, Page ID, and Page token to that event's processing context.
3. Read/write sessions only by `(page_id, sender_id)`; write child records with the resolved `session_id/page_id/owner_user_id`.
4. Create orders only with the resolved `owner_user_id`; no first-admin fallback.
5. Use the same Page-scoped token for text replies, attachment uploads, and PDF sends.
6. Update photo, photo-status, and quote-PDF APIs to join by explicit order/session/owner/Page identities. Remove order-number-only and phone-only cross-tenant lookups.
7. Store files under tenant-scoped paths and enforce matching Storage policies. Service-role API code must still enforce owner checks explicitly because service-role access bypasses RLS.
8. Stop logging full webhook bodies, access tokens, signatures, customer phone numbers, or attachment URLs. Log only safe event IDs, Page ID, result code, and redacted correlation IDs.

### Phase 4 — verify and contract

Only after all endpoints are on the new model:
1. Run the full two-company synthetic test matrix below against a disposable database.
2. Run database security advisors and inspect all RLS policies, table grants, function ACLs, and Storage policies.
3. Compare production and migration schema; review exact DDL and rollback plan.
4. Run a monitored single-Page canary with synthetic/test Page credentials before enabling a second company.
5. Keep legacy tables read-only for an agreed retention period. Drop legacy keys/columns only in a separate reviewed migration after confirming no code references remain.

## Required synthetic acceptance matrix

| Scenario | Expected result |
|---|---|
| Same sender writes to Page A and Page B | Two independent sessions |
| Page A event | Order owner and all child rows belong only to Company A |
| Page B event | Order owner and all child rows belong only to Company B |
| Unknown/inactive/duplicate Page | Fail closed; no database write, file upload, or outbound message |
| Missing/invalid signature or altered raw bytes | Reject before processing |
| Valid signature over exact raw bytes | Continue to Page resolution |
| Page A text/PDF send | Page A token only |
| Page B text/PDF send | Page B token only |
| Same order number in two companies | Photo/status/PDF endpoints return only the requested tenant's records |
| Same phone number in two companies | No cross-company session fallback |
| Same sender on multiple Pages | No session collision |
| Cross-company staff/admin | Cannot read or mutate other tenant's session, item, photo, order, or object |
| Unresolved legacy session | Remains quarantined and invisible to new endpoints |
| Duplicate webhook delivery | Idempotent processing; no duplicate order or duplicate outbound quote |
| Storage path from another tenant | Access denied |

## Rollback strategy

- Before cutover: rollback is application-independent; remove only additive objects/columns in a later cleanup after confirming they are unused.
- During cutover: disable new Page integrations and restore the previous single-Page handler only if the previous single-Page security boundary is still valid; do not route a multi-Page event through the old global token handler.
- If any event is ambiguous, pause Messenger intake and queue/retry safely; never guess a tenant.
- Restore database backup only through a rehearsed procedure. Do not replay unverified migration files against production.
- Keep the old schema and quarantined records until the new path is stable and backup restoration has been tested.

## Release blockers

- No verified disposable copy of the current full schema and migration chain yet.
- No Page registry or per-Page secret retrieval implementation yet.
- No raw-body capture/signature validation wired into the live webhook yet.
- No Page-scoped session schema or child-table composite constraints yet.
- No endpoint-level synthetic tests for photo/status/PDF APIs yet.
- Current helper tests validate pure helper behavior only; they do not prove live webhook protection.
- Production DB, webhook, credentials, and live site remain unchanged.

## References

- Supabase Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase Vault: https://supabase.com/docs/guides/database/vault
- Supabase database functions and function privileges: https://supabase.com/docs/guides/database/functions
