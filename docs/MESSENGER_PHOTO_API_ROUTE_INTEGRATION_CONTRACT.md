# Messenger Photo API — Route Integration Contract

Date: 2026-12-04
Branch: `messenger-webhook-event-contracts`
Status: LEGACY CONTAINMENT PATCH IMPLEMENTED ON THIS BRANCH ONLY. Not deployed; production behavior is unchanged.

## 1. Scope

This contract covers:
- `GET /api/get-order-photos?orderId=<orders.id>`
- `POST /api/get-order-photo-statuses` with `orderIds`

The current handlers are legacy single-company endpoints. They authenticate with Supabase Auth, resolve `admin_users.owner_user_id || auth user id`, scope orders by legacy `orders.user_id`, and apply employee assignment/read-all checks. These gates must remain in place during any short-term legacy containment patch.

This contract does not certify company isolation. The production schema has no verified company/Page relationship for these rows.

## 2. Immediate legacy containment (implemented on this branch)

The two legacy API handlers now call `resolveLegacyPhotoOrderMapping` after the existing authentication, owner-scope, and employee-visibility checks. The single-order route performs no Storage signing unless the mapping succeeds, and filters photo rows to the uniquely matched session. The batch route returns only resolver-mapped visible order IDs and returns a generic 409 conflict for ambiguous mappings.

### Single-order photo route
1. Authenticate caller and resolve legacy admin/member as today.
2. Fetch exactly one order scoped by both primary key and `user_id = ownerUserId`.
3. Enforce employee assignment/read-all rule before touching photo metadata.
4. If the order has no Messenger order number, return an empty photo list.
5. Fetch sessions by that order number.
6. Fetch photo metadata for those session UUIDs.
7. Call the pure resolver with only the already-authorized order, fetched sessions, and photo session UUIDs present in photo rows.
8. If the resolver returns an ambiguity/error, do not sign any URL; return a generic safe error and log only a non-sensitive reason code.
9. Sign only photo rows whose session UUID is mapped to the requested order. Never sign a path from request input.
10. Preserve the existing private bucket and short URL expiry. Do not return storage object paths.

### Batch photo-status route
1. Authenticate and resolve the legacy member as today.
2. Fetch requested orders scoped by owner; apply assignment/read-all policy per order.
3. Build a list of only authorized visible orders.
4. Fetch sessions for the visible order numbers.
5. Fetch only photo `order_id` values for those sessions.
6. Call the pure resolver with visible orders, fetched sessions, and photo session UUIDs.
7. If the resolver rejects duplicate visible order numbers or ambiguous session matches, return a generic conflict/error rather than marking multiple orders as photo-bearing.
8. Return only mapped visible order IDs.

### Limitations
- This is a defensive containment measure, not a durable fix. It still uses human-readable order number to locate a legacy session.
- A missing historical session means old photos remain undiscoverable by this route; do not guess a replacement mapping.
- It does not prove Page ownership, company ownership, Storage namespace ownership, or database RLS.
- It must not be described as multi-company support.

## 3. Future v2 query contract

Once tenant schema and isolated database tests are approved, the v2 routes must use the stable draft relation:

`authenticated member -> active company membership -> capability -> employee order visibility -> company order -> messenger_order_draft_orders -> messenger_order_drafts -> draft photos`

Every relation must constrain `company_id`. The draft must belong to the same Page connection and conversation. The relation table must enforce one-to-one draft/order association and composite foreign keys.

### Single-order photo route
- Resolve the order by `id` and `company_id`.
- Enforce `orders.read` and `messenger_photos.read` (or the final approved capability names).
- Enforce employee assignment/read-all policy before photo lookup.
- Resolve exactly one relation row by `order_id, company_id`.
- Resolve photos by `draft_id, company_id`.
- Fetch bucket/path from the authorized photo row only.
- Verify the expected private bucket and object namespace policy before signing.
- Sign only after all authorization checks; return photo ID, signed URL, and timestamp.
- No fallback to legacy order-number lookup after v2 selection.

### Batch status route
- Reject malformed IDs, empty arrays, duplicate IDs if the API contract chooses strict input, and requests above the documented cap.
- Resolve all requested orders within one selected active company.
- Apply visibility policy to each order before resolving photos.
- Use direct relation existence / photo-row existence, grouped by order ID.
- Return only requested, authorized, photo-bearing order IDs.
- Do not join by sender ID, Page display name, human-readable order number, or mutable current session UUID.

## 4. Error and information-disclosure policy

- Unauthenticated: 401.
- Authenticated but insufficient role/capability/assignment: 403 (or generic 404 if resource-existence concealment is the chosen consistent policy).
- Invalid request shape: 400.
- Ambiguous legacy mapping: fail closed; never issue signed URLs or fan out photo status.
- Database/Storage internal failure: generic 500 response; logs contain route, correlation ID, and safe error code only.
- Never log bearer tokens, Page tokens, message bodies, signed URLs, or raw customer attachments.

## 5. Test matrix

| Case | Single photo API | Batch status API |
|---|---|---|
| Owner/admin reads own order | Only directly mapped photos | Only requested visible order ID |
| Employee assigned to order | Allowed | Allowed for that order |
| Employee unassigned, no read-all | 403 / concealed 404 | Excluded or whole request rejected per API contract |
| Employee read-all enabled | Allowed | Allowed for visible company orders |
| Order belongs to another legacy owner | 404 | Not returned |
| Duplicate visible order numbers | Not applicable if one order | Fail closed; no fan-out |
| Two sessions match one order number | No URLs signed | No status fan-out |
| Photo row has unknown session UUID | Ignored | Ignored |
| Order has no Messenger order number | Empty list | No status |
| Expired/revoked membership (v2) | Denied before Storage signing | Denied before photo lookup |
| Inactive Page connection (v2) | Denied | Denied |
| Same sender on two Pages (v2) | Isolated by Page connection | Isolated by Page connection |
| Same order number in two companies (v2) | Isolated by company FK | Isolated by company FK |
| Client submits Storage path (v2) | Ignored | Not accepted |

## 6. Validation and remaining acceptance gates

### Current branch implementation
- Both legacy routes now use shared member/assignment policy helpers from `lib/legacy-photo-api-policy.js`.
- Single-photo route checks authenticated membership, owner-scoped order, and employee assignment before querying Messenger sessions/photos or signing Storage URLs.
- Batch route checks authenticated membership, owner scope, and employee visibility before querying sessions/photos; ambiguous duplicate order-number mapping fails closed.
- Single-photo signing uses `signAuthorizedLegacyOrderPhotos`; malformed rows, unknown sessions, ambiguous mappings, and signing failures do not expose Storage paths.
- Both route handlers expose dependency-injected factories for mocked HTTP tests; production default exports still load the Supabase client dynamically.
- PostgreSQL `bigint` order IDs are normalized as bounded decimal strings, avoiding unsafe JavaScript `Number` rounding and rejecting zero/out-of-range values.
- The jsPDF dependency is upgraded to `^4.2.1`; a PDF API/output smoke test is included. Webhook logs no longer print raw customer messages, sender IDs, photo filenames, or PDF Storage paths.
- The legacy staff-assignment, work-progress, and Messenger PDF quick-reply paths use bounded PostgreSQL bigint ID normalization. Static source contracts cover admin monitor, staff management, work progress, PDF sending, and webhook signature/logging guards.
- The stable-draft reconciliation helper refuses to link drafts unless `draft_status === "confirmed"`, but this remains a pure helper guard, not a database-enforced lifecycle constraint.

### Verified CI evidence
- GitHub Actions run `47327754235` completed successfully on commit `44d35a0a0cbfcafdbc5fb43f6d7778c94a571007`.
- CI installed runtime dependencies, verified the dependency tree, ran `npm audit --omit=dev` with 0 vulnerabilities, and checked JavaScript syntax for every `api/*.js` and `lib/*.js` file.
- CI ran every `tests/*.test.js` file: **244 tests passed, 0 failed**.
- This complete run includes the mocked photo API handler tests and the previously separate company-action, legacy compatibility, and static API security contract tests.
- The mocked photo route suite currently contains 16 HTTP-handler cases. These validate the mocked query/client behavior only; they do not execute against PostgreSQL or Supabase.

### Still not proven / required gates
- No live Supabase integration, PostgreSQL FK/RLS/GRANT, Storage policy, RPC transaction, concurrency, or real Meta webhook integration test has been run.
- The mock Supabase query builder is not a substitute for actual PostgREST semantics, database constraints, or authorization policies.
- The legacy routes still discover historical Messenger sessions by human-readable order number. The containment resolver rejects ambiguous mappings, but the relationship is not yet a durable company/Page/draft/order FK.
- The live schema still lacks the proposed company foundation and v2 Messenger tables; production data and orphan counts remain unverified because the read-only connector authentication failed.
- Keep v2 implementation disabled until tenant schema exists in an isolated database.
- Prove PostgreSQL constraints, RLS, Storage policy, transaction behavior, and concurrency in disposable test infrastructure.
- Compare existing Mongol Metal behavior and ensure no legitimate photo is hidden without a review path.
- Obtain explicit production migration approval before deployment.

## 7. Non-actions

Selected legacy API routes, shared helpers, tests, workflow configuration, and documentation were changed on this development branch only. No production data, Supabase schema, Storage policy/object, Meta setting/token, or deployment was changed.
