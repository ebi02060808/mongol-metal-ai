# Stable Messenger Order Draft and Historical Link Model

Date: 2026-12-04
Branch: `messenger-webhook-event-contracts`
Status: DESIGN ONLY — not wired to webhook/API and not applied to Supabase.

## 1. Problem being solved

The legacy webhook creates a random UUID for a Messenger order workflow. Photo and item rows use that UUID. When the sender starts another order, the current session row is updated with a new UUID. On confirmation, `orders` receives a separate bigint ID, and the confirmed order does not retain the workflow UUID as a durable relation.

Consequently, a later lookup through the current session/order number is not a reliable historical relationship. Do not cast the legacy UUID to bigint, do not join on order number alone, and do not delete/rewrite legacy rows during the first migration.

## 2. Target entities

### A. Page connection
Use the proposed `messenger_page_connections` table as the tenant-owned Facebook Page identity. A Page connection belongs to exactly one company.

### B. Conversation
Use `messenger_conversations_v2`, unique by `(page_connection_id, sender_id)`. The same sender may legitimately have separate conversations with different Facebook Pages.

### C. Order draft
Create one immutable-identity `messenger_order_drafts` row for every distinct Messenger order workflow:
- `id uuid`: stable draft ID, generated once and never replaced.
- `company_id`, `page_connection_id`, `conversation_id`: tenant-safe ownership path.
- `legacy_workflow_uuid uuid nullable`: the old Messenger workflow UUID, retained only as a reconciliation hint.
- `legacy_order_number text nullable`: human-readable legacy number, not a key.
- `draft_status`: open, confirmed, cancelled, abandoned.
- `order_snapshot jsonb`: safe structured snapshot of customer-provided order fields, subject to data-minimization review.
- timestamps.

A conversation can have many historical drafts, but at most one open draft at a time. Starting a new order creates a new draft row; it never changes the ID of an older draft.

### D. Draft items and photos
New tenant-aware item/photo rows reference `(draft_id, company_id)`, never the mutable current session key. Each photo stores a private Storage object path and metadata only. The bucket remains private. Signed URLs are issued only after server-side authorization of company, order, draft, Page, and photo.

The first implementation should write to v2 draft child tables. Do not repurpose legacy `messenger_order_items.order_id` or `messenger_order_photos.order_id` until reconciliation and regression testing are complete.

### E. Confirmed order relation
Use a dedicated `messenger_order_draft_orders` relation table to connect a confirmed business order to its stable Messenger draft:
- `company_id`
- `draft_id uuid`
- `order_id bigint`
- one draft can confirm to at most one order; one order can originate from at most one Messenger draft.
- composite foreign keys enforce that draft and order belong to the same company.

This relation is intentionally blocked until `orders.company_id` and a unique `(id, company_id)` key exist and are verified. Do not add a plain FK to the current production `orders` table.

The pure reconciliation helper also requires `draft_status = 'confirmed'` before returning a candidate link. This is application-level defensive logic only. The composite foreign keys and unique constraints in the SQL draft do **not** enforce the draft lifecycle state. Before implementation, draft-to-order linking must be performed only through a reviewed server-side transaction/RPC (or equivalent database trigger) that locks the draft, verifies its company/Page/conversation context and confirmed state, checks the order is the intended confirmed business record, inserts the one-to-one relation, and updates the draft atomically. Direct client writes to the relation table must remain denied.

## 3. Lifecycle

1. Incoming event resolves exactly one active Page connection.
2. Resolve/create conversation by Page connection + sender ID.
3. If no open draft exists, create a new draft UUID. Never recycle a prior draft.
4. Save order items and photos against the stable draft ID.
5. When a new order begins, mark the previous draft cancelled/abandoned as appropriate and create a new draft. Preserve all old items/photos and the old draft identity.
6. On confirmation, create the existing business order using the established order workflow, then insert exactly one draft-to-order relation in the same database transaction where feasible.
7. Mark the draft confirmed. If confirmation retries, the unique relation and event receipt make the operation idempotent.
8. Read order photos through the confirmed order -> relation -> draft -> photo rows path, constrained by company and employee access. Never infer the relation from a human-readable order number.

## 4. Legacy reconciliation — no automatic guessing

For existing records, `legacy_workflow_uuid`, sender ID, Page ID (if available), and order number are candidate evidence only.

A row can be backfilled only when all available evidence resolves exactly one draft and exactly one confirmed order in the same company/Page context. Any duplicate order number, sender mismatch, unknown Page, multiple candidate draft, orphan photo, or conflicting evidence must be quarantined for manual review. Do not infer Page ownership from sender ID or assign all old rows to Mongol Metal by default.

The reconciliation output must contain counts for:
- uniquely matched drafts/orders/photos/items;
- unmatched legacy rows;
- duplicate/ambiguous candidates;
- orphaned Storage objects;
- rows requiring manual review.

Do not include message body, raw tokens, or unnecessary customer PII in reports.

## 5. Constraints and security

- All v2 tables are tenant-owned and must have RLS enabled before exposure.
- Use composite foreign keys containing `company_id` to prevent cross-company links.
- Page connection and conversation references must resolve to the same company.
- `orders` relation must use a composite FK `(order_id, company_id)`; prerequisite unique key `orders(id, company_id)` must be added only in a separately reviewed schema step.
- No client-supplied company ID, Page ID, draft ID, sender ID, or Storage path is authorization.
- Server routes must authenticate the user, resolve active membership/capability, verify company ownership, apply employee assignment rules, then create signed URLs.
- Page tokens remain server-side secrets; only opaque secret references may appear in database records.
- Event receipt claiming must be atomic. In-memory duplicate checks are not enough.
- Keep legacy routes and records unchanged until v2 integration is tested in an isolated database.

## 6. Required synthetic tests

1. A conversation on Page A and the same sender on Page B produce separate conversations.
2. Two successive drafts in one conversation have different immutable IDs.
3. Starting a second draft does not change the first draft's photos or items.
4. A photo from draft A cannot appear on draft B or another company's order.
5. One draft can link to no more than one confirmed order.
6. One order can link to no more than one draft.
7. Cross-company draft/order relation is rejected by composite FK.
8. Same human-readable order number across companies does not collide.
9. Duplicate legacy order numbers are unresolved, not guessed.
10. Legacy sender mismatch, Page mismatch, missing order, multiple candidates, and orphan photo all fail closed.
11. A retry of the same confirmed event cannot create a second order relation.
12. Employee assignment/read-all policy is enforced before photo URL signing.
13. Suspended company, membership, or Page connection blocks access.
14. Storage object path supplied by a client is ignored; path is loaded from an authorized photo row.

Pure JavaScript tests verify mapping logic only; they do not replace PostgreSQL FK, RLS, Storage, transaction, and concurrent webhook integration tests.

## 7. Rollout gates

1. Review this model and the SQL draft.
2. Verify the live `orders.id` type and add company ownership only after the company foundation is approved.
3. Build a disposable isolated database with synthetic data. No production or paid project.
4. Apply schema and RLS only in that isolated database; run all tests above.
5. Produce a read-only legacy reconciliation report; manually resolve ambiguous records.
6. Implement v2 webhook writes behind a disabled feature flag; do not alter legacy behavior.
7. Validate order creation, item/photo capture, confirmation, retries, staff access, and historical photo retrieval.
8. Only after explicit approval consider a production migration and controlled cutover.

## 8. Current blockers and explicit non-actions

The live project schema previously inspected has no company foundation, Page connection v2 tables, or tenant-aware order relation. The read-only Supabase connector failed authentication, so production rows and orphan counts remain unknown. Local disposable Supabase testing is not available on the user's current iPhone-only setup.

This proposal does not create tables, change API routes, alter existing Messenger behavior, move Storage objects, update Meta settings/tokens, deploy code, or modify production data. Production cutover remains NO-GO.
