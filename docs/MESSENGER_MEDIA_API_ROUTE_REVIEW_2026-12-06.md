# Messenger photo/PDF API route review

Date: 2026-12-06
Branch: `messenger-webhook-event-contracts`
Status: static review only; no route behavior changed.

## Scope inspected

- `api/get-order-photos.js`
- `api/get-order-photo-statuses.js`
- `api/send-quote-pdf.js`
- `api/webhook.js`
- `lib/legacy-photo-api-policy.js`
- `lib/messenger-media-boundaries.js`

## Findings

### 1. Photo retrieval route

`api/get-order-photos.js` authenticates the bearer token with Supabase Auth, resolves the caller's `admin_users` record, fetches the business order under `orders.user_id = owner_user_id`, and checks employee assignment/read-all permission before signing any photo URL.

The legacy Messenger lookup is still based on `messenger_sessions.order_number`, followed by `messenger_order_photos.order_id`. The shared policy helper fails closed for ambiguous order-number/session mappings and signs only database-returned photo rows with non-empty paths and IDs.

Remaining limitation: this is legacy single-owner mapping, not company/Page-scoped multi-tenant access. The route does not query a verified active Page connection or constrain sessions/photos by `company_id`, `page_connection_id`, and `page_id`.

### 2. Photo status route

`api/get-order-photo-statuses.js` authenticates the caller, loads owner-scoped orders, filters employee-visible assignments, then resolves legacy Messenger order-number/session/photo mappings. The shared mapping helper rejects duplicate visible order numbers and ambiguous mappings.

Remaining limitation: its Messenger session/photo reads remain legacy order-number/order-id lookups and are not company/Page scoped. The request caps the batch at 200 IDs, and bigint IDs are normalized as decimal strings to avoid JavaScript number precision loss.

### 3. Quote PDF send route

`api/send-quote-pdf.js` authenticates the user and checks the member role and `can_create_orders` permission before processing a quote. It validates the request UUID, customer name/phone, item count, dimensions, quantity, price bounds, and PDF base64 payload size/signature.

Multi-company blockers confirmed in the current implementation:
- Uses the global `PAGE_ACCESS_TOKEN` for Meta attachment upload and message send.
- Resolves a Messenger recipient using phone-matched legacy order/session data rather than a verified Page connection plus a tenant-scoped conversation/session.
- Legacy lookup is not a trusted `company_id + page_connection_id + page_id + order_id` scope.
- The route is not wired to `runQuotePdfDeliveryBoundary` or a server-side Page credential resolver.

Do not enable multi-company delivery through this route until these boundaries are redesigned and independently tested.

### 4. Webhook route

`api/webhook.js` remains the legacy single-Page handler:
- Uses the global `PAGE_ACCESS_TOKEN` for outbound Messenger calls.
- Does not resolve each inbound recipient Page ID to exactly one active company Page connection before processing.
- Uses legacy sender/session identity and global owner/admin assumptions in its workflow.

It is not safe to enable multi-company webhook processing or connect multiple business Pages to this route.

## Existing test boundary

`lib/messenger-media-boundaries.js` and `tests/messenger-media-boundaries.test.js` exercise dependency-injected photo/PDF orchestration with mocked repository, signing, storage, secret lookup, and Meta operations. These tests are useful contract tests but are not imported by the current API routes and do not establish real Supabase/Meta behavior.

The synthetic PostgreSQL Storage-object RLS rehearsal passed in CI run [47607734443](https://github.com/ebi02060808/mongol-metal-ai/actions/runs/47607734443). It models metadata/RLS decisions only; it does not test hosted `storage.objects`, Storage API calls, or signed URLs.

## Required gates before route integration

1. Approve the tenant schema and migration plan separately.
2. Add a real server-only Page connection repository with strict active-state and company ownership checks.
3. Resolve inbound Page identity from the verified webhook envelope; reject unknown, ambiguous, or revoked Page connections before side effects.
4. Add database adapters that apply tenant/Page/order filters in the query itself, not only in post-query JavaScript filtering.
5. Replace global Page-token use with a secret-reference resolver scoped to the verified Page connection. Never expose credentials to browser code or logs.
6. Migrate legacy photo/PDF references only when the relationship is uniquely proven; quarantine ambiguous/orphaned records.
7. Add route-level integration tests with mocked Supabase/Meta adapters, including cross-company collisions, duplicate sender IDs across Pages, revoked Pages, assignment denial, malformed paths, duplicate PDF metadata, and provider failure.
8. Separately validate real Supabase RLS/Storage policies in a dedicated non-production project before any production cutover.
9. Obtain explicit approval before any production schema, Storage policy, Meta configuration, or deployment change.

## Change and environment statement

This review changed documentation only. No API route, production database/schema/data, Storage object/policy, Supabase Auth setting, Meta credential/configuration, or deployment was modified.
