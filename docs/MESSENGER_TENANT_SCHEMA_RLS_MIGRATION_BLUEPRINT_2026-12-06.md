# Messenger tenant schema, RLS, and legacy migration blueprint

Date: 2026-12-06
Branch: `messenger-webhook-event-contracts`
Status: design only; not executable SQL; no production changes authorized.

## 1. Decision summary

The current database is an owner-user model, not a normalized multi-company/Page model. Preserve the existing owner boundary while designing a separate tenant model. Do not rename `orders.user_id`, infer a company ID from it, or retrofit legacy Messenger rows in place.

The new model must use immutable Page-scoped conversation and order-draft identities. The existing Messenger identifiers are not interchangeable:

| Existing relation | Current identity/type | Meaning / limitation |
|---|---|---|
| `orders.id` | `bigint`, primary key | Business order identity |
| `orders.user_id` | `uuid` | Current owner-user boundary |
| `messenger_sessions.sender_id` | `text`, primary key | Sender-only key; cannot distinguish same sender on multiple Pages |
| `messenger_sessions.order_id` | `text` | Legacy workflow value; not an FK to business orders |
| `messenger_order_photos.order_id` | `uuid` | Legacy photo workflow identity; not `orders.id` |
| `messenger_order_items.order_id` | `text` | Legacy workflow value |
| `orders.quote_pdf_path` | `text` | Legacy PDF path; no dedicated metadata table found |

No FK currently connects the legacy Messenger session/photo/item records to business orders. Do not cast or directly join these identifiers. In particular, never add a FK from photo `order_id uuid` to `orders.id bigint`.

## 2. Target logical model (new records only)

Use UUID primary keys for new tenant and workflow entities unless a reviewed provider contract requires otherwise.

### 2.1 Tenant and membership

- `companies(id uuid primary key, display_name, status, created_at, ...)`
- `company_memberships(id uuid primary key, company_id uuid, user_id uuid, role, status, capabilities, created_at, ...)`
- Unique active membership rule: one active membership for a given (company_id, user_id, membership scope); enforce role values and capability constraints.
- Keep a reviewed, auditable mapping from each existing `orders.user_id` owner to a company. The mapping must be explicit and may be one-to-many only if the business owner confirms that structure.
- Do not use `admin_users.owner_user_id` as a company UUID. It is a user UUID in the existing model.

### 2.2 Page connections and conversations

- `page_connections(id uuid primary key, company_id uuid, page_id text, status, credential_secret_ref text, created_at, revoked_at, ...)`
- `page_id` is scoped to the applicable Meta integration environment. Exactly one active connection may own a Page ID in that environment.
- The actual Page token remains in a server-side secret manager; the database stores only an opaque reference. No browser role can read or write the reference.
- `messenger_conversations(id uuid primary key, company_id uuid, page_connection_id uuid, page_id text, sender_id text, status, created_at, ...)`
- Unique conversation identity: (page_connection_id, sender_id). A sender ID is never globally unique.
- Conversation company and Page connection must agree through composite FK/unique constraints, not application convention alone.

### 2.3 Immutable order drafts and attachments

- `messenger_order_drafts(id uuid primary key, company_id uuid, page_connection_id uuid, conversation_id uuid, state, created_at, ...)`
- Keep each draft/order cycle immutable. Starting another order creates a new draft; it must not overwrite the previous draft's workflow identity.
- At most one open draft per conversation, enforced with a partial unique index or equivalent transactional constraint.
- `messenger_order_draft_photos(id uuid primary key, company_id uuid, page_connection_id uuid, draft_id uuid, storage_path text, ...)`
- `messenger_order_draft_items(id uuid primary key, company_id uuid, page_connection_id uuid, draft_id uuid, ...)`
- Draft photo/item rows must reference the same company, Page connection, and draft. Use composite unique keys and composite FKs, or equivalent DB-enforced constraints.
- A confirmed draft/order relation should be represented explicitly, e.g. `messenger_draft_order_links(company_id, page_connection_id, draft_id, order_id bigint, created_at)`.
- Enforce at most one business order per draft and at most one Messenger draft per business order unless a separately reviewed business requirement says otherwise.
- The target order reference must use the actual business key `orders.id bigint`; do not overload legacy `order_id` columns.

### 2.4 Quote PDF metadata and webhook receipts

- `messenger_quote_pdfs(id uuid primary key, company_id uuid, page_connection_id uuid, order_id bigint, storage_path text, created_at, ...)`
- PDF metadata is authoritative for v2 delivery. `orders.quote_pdf_path` remains the legacy field during transition.
- `messenger_webhook_receipts(id uuid primary key, page_connection_id uuid, provider_event_id text, received_at, processing_state, ...)`
- Unique idempotency key: (page_connection_id, provider_event_id). Do not make provider event IDs global across unrelated Pages.
- Avoid storing raw webhook payloads, tokens, signatures, private customer text, or unnecessary phone data in receipts/logs.

## 3. Database integrity rules

Before writing migrations, prove the exact key types, nullability, uniqueness, and delete/update semantics in a disposable database.

1. Every tenant-owned child row has `company_id` and `page_connection_id` where Page context applies.
2. Every Page connection references exactly one company; connection identity is immutable and never reassigned.
3. Conversation references a Page connection from the same company and carries the exact Page ID from that connection.
4. Draft references a conversation and Page connection from the same company.
5. Photo/item references a draft from the same company and Page connection.
6. Draft/order link references a business order whose company mapping matches the draft's company. If `orders` itself does not yet have a company key, use a reviewed owner-to-company mapping in the isolated design; do not add a production column by assumption.
7. PDF metadata references the same company and a business order belonging to that company.
8. Revocation is stateful and blocks reads, signing, download, webhook dispatch, and sends.
9. Unique constraints reject duplicate active Page ownership, duplicate open drafts, duplicate provider receipts, and ambiguous draft/order links.
10. No cascading delete may silently remove business records or legacy media. Retention and deletion behavior must be explicit.

## 4. RLS and privilege design

RLS is enabled on the nine inspected application tables, but the legacy Messenger policies are admin-only and do not provide company/Page isolation. The storage buckets are private; the metadata audit returned no Storage policies, so actual object authorization remains unverified.

### 4.1 Role matrix to implement and test

| Principal | Company data | Draft/session data | Photo/PDF access |
|---|---|---|---|
| Company owner/admin | Only own active company | Manage within own company | Only own company and active Page |
| Assigned employee | Only assigned orders and permitted fields | Only associated authorized draft | Only assigned order media |
| Unassigned employee | No order-specific data | No order-specific draft/session data | Denied |
| Other company's admin/employee | Denied | Denied | Denied |
| Revoked Page connection | No Page operations | No Page operations | Denied |
| Unauthenticated user | Denied | Denied | Denied |
| Server worker | Explicit server-side scope only | Exact verified Page and company | Exact metadata row only |

### 4.2 Policy implementation constraints

- Resolve the caller from `auth.uid()`; never accept a caller-supplied company ID, role, owner ID, Page ID, sender ID, order ID, or Storage path as proof of authorization.
- Membership checks must require active membership and the relevant capability. Employee assignment checks must be applied to the business order before any media lookup or signing.
- Avoid recursive RLS policy dependencies. If a narrowly scoped `SECURITY DEFINER` membership helper is needed, set a fixed safe `search_path`, schema-qualify referenced objects, restrict EXECUTE grants, avoid dynamic SQL, and review owner/BYPASSRLS behavior.
- Do not use `service_role` as an end-user authorization shortcut. It bypasses RLS; every server route using it must perform explicit authentication, membership, order, assignment, Page, and metadata checks.
- Browser roles must not read Page secret references, provider credentials, raw webhook receipts, internal routing metadata, or unrestricted storage paths.
- Keep the existing manual payment policies and RPCs unchanged in this migration scope.
- Do not broaden the legacy Messenger policies to authenticated users as a shortcut.
- Test both RLS-visible rows and actual API behavior; a pure helper or mocked RLS rehearsal is not proof of live policy enforcement.

### 4.3 Required RLS negative tests

For every new table, test SELECT/INSERT/UPDATE/DELETE as:
- company A admin;
- company A assigned employee;
- company A unassigned employee;
- company B admin and employee;
- revoked Page connection;
- unauthenticated role;
- trusted server role with deliberately mismatched tenant keys.

Every cross-company or cross-Page attempt must return no rows or a safe authorization error. Direct client attempts to alter company/Page/draft/order ownership must fail.

## 5. Storage access design

- Keep `messenger-photos` and `quote-pdfs` private.
- New paths are generated server-side under a canonical prefix such as `{company_id}/orders/{order_id}/...`; draft-stage photos may instead use `{company_id}/drafts/{draft_id}/...` until order confirmation.
- The path is not an authorization token. Resolve the metadata row under the authenticated tenant scope first; then sign/download exactly that row's object.
- Reject absolute paths, empty segments, dot segments, traversal, unexpected prefixes, duplicate metadata, missing metadata, and objects that do not exist.
- Test storage access through actual authenticated roles and the server role in a disposable Supabase project. Test direct object URL access as well as signed URL creation and expiry.
- Required negative tests: company A cannot sign company B object; Page A cannot access Page B object; one order cannot access another order's object; unassigned employee cannot sign; revoked Page cannot sign; quarantined legacy record cannot sign; path traversal cannot sign.
- Never log signed URLs or return raw Storage paths unnecessarily.

## 6. Legacy data reconciliation

### 6.1 No destructive in-place conversion

Keep all legacy columns and objects intact until the v2 path has passed isolated parity tests and a rollback rehearsal. Do not rename or cast:
- session `order_id text`;
- photo `order_id uuid`;
- item `order_id text`;
- business `orders.id bigint`.

The current session row is keyed only by sender ID and is mutable; a later order cycle may replace the current workflow ID/order number. This means current session state alone cannot prove historic photo-to-business-order lineage.

### 6.2 Reconciliation inventory

In an isolated read-only inventory, enumerate:
- legacy sessions and their current workflow IDs/order numbers;
- photo rows and their UUID workflow IDs;
- item rows and their text workflow IDs;
- business orders and their Messenger sender/order-number fields;
- quote PDF paths in `orders.quote_pdf_path`;
- private Storage object paths and object existence.

Do not extract or place customer message text, phone numbers, sender IDs, signed URLs, tokens, or file contents in the migration report. Produce aggregate counts and stable reason codes only.

### 6.3 Classification and eligibility

Classify each legacy row as one of:
- `unique_match`
- `ambiguous`
- `orphaned`
- `invalid`
- `manual_review`

A row may be marked `unique_match` only when independent durable evidence proves exactly one company, Page connection, historical workflow/draft identity, business order (where applicable), and expected Storage object path. Sender ID, phone, current session, or human-readable order number alone is insufficient.

Backfill only `unique_match` rows into a separate mapping table. Quarantine all other rows without deleting, moving, or rewriting source rows or objects. Manual review must be auditable and must not silently convert ambiguity into a match.

## 7. Phased migration and cutover plan

### Phase A — schema contract
- Review target entities, key types, composite constraints, RLS policy ownership, secret reference lifecycle, and storage path rules.
- Produce migration SQL as a clearly labeled non-executable draft only after the contract is reviewed.
- Verify every proposed FK against actual parent unique keys and types.

### Phase B — isolated database rehearsal
- Create a disposable Supabase/Postgres project with synthetic company A/B, Pages, members, orders, drafts, photos, PDFs, and collisions.
- Apply candidate migrations only there.
- Run RLS, privilege, trigger, storage, duplicate-key, revocation, and rollback tests.
- Confirm no existing production manual order, payment, finance, history, or staff workflow is changed.

### Phase C — legacy dry-run
- Take a separately approved, protected backup/snapshot before any future production inventory.
- Generate aggregate reconciliation counts and reason codes.
- Review every proposed unique match and quarantine counts with the business owner.
- Do not write production mapping rows during dry-run.

### Phase D — shadow reads
- Only after explicit approval, implement a server-only v2 read path behind a disabled feature flag.
- Compare v2 and legacy results without exposing v2 data to users or sending messages.
- Fail closed on mismatch; never silently fall back from a selected v2 path to sender/phone/order-number matching.

### Phase E — controlled cutover
- Requires a fresh explicit approval covering the exact migration, routes, storage, Meta configuration, and deployment actions.
- Use a maintenance window, verified backup, staged migration, monitored cutover, and tested rollback.
- Keep legacy data and old route available until acceptance criteria and retention requirements are met.

## 8. Rollback and stop conditions

Stop immediately and do not cut over if:
- any tenant, Page, order, conversation, or media mapping is ambiguous;
- a unique constraint fails or an unexpected duplicate exists;
- RLS or Storage negative tests return unauthorized data;
- a Page is inactive/revoked or credential reference resolution is ambiguous;
- signed URL or Meta send can occur before authorization;
- row counts, object counts, or ownership aggregates differ unexpectedly;
- rollback cannot restore the previous read behavior without widening access.

Rollback must:
1. Disable the v2 feature flag and stop v2 webhook dispatch.
2. Restore the legacy route/read selection without deleting v2 audit data.
3. Preserve new objects and metadata for investigation; do not bulk-delete during incident response.
4. Revoke newly introduced server credentials/secret references only through a separately reviewed process.
5. Verify the old single-company behavior and confirm no cross-tenant data was exposed.
6. Record aggregate reconciliation and incident reason codes without logging customer content or secrets.

## 9. Route integration blockers still present

The current live routes are not multi-company safe:
- `api/webhook.js` still uses the global `PAGE_ACCESS_TOKEN` and does not route every Page event through a trusted Page-connection lookup.
- `api/send-quote-pdf.js` still uses the global Page token and has a phone-based session lookup path that is not scoped to a verified company/Page connection.
- The photo APIs use legacy session/order-number lookup and have no trusted company/Page columns in the legacy Messenger tables.
- `orders.quote_pdf_path` is still the legacy PDF pointer; there is no dedicated tenant-scoped PDF metadata table.

Pure resolver/boundary tests are useful contract evidence only. They do not prove live Supabase RLS, Storage authorization, Meta credentials, or production route isolation.

## 10. Approval boundary and current state

This document is a design blueprint only. It does not authorize or perform:
- production schema, RLS, trigger, RPC, Auth, or Storage changes;
- legacy row backfill, quarantine writes, object movement, or deletion;
- API route or webhook integration;
- Meta Page credential changes or secret-manager setup;
- QPay/payment changes;
- production deployment or cutover.

Current decision: **NO-GO** for multi-company activation and production cutover. Proceed only with code review, design refinement, synthetic tests, and isolated rehearsals until the business owner gives fresh, explicit approval for a specific production action.
