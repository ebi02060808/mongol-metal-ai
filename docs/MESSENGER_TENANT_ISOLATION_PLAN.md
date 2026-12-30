# Messenger tenant-isolation remediation plan

Status: audit/design only. This document does not change the production database, Meta configuration, Vercel environment, or live Messenger behavior.

## Verified current-state findings

- `public.messenger_sessions` has `sender_id` as its sole primary key. It has no `page_id` or company-owner column.
- `public.messenger_order_items` stores `order_id` and `sender_id`, but has no `page_id` or company-owner column.
- `public.messenger_order_photos` stores `order_id`, `sender_id`, and `file_path`, but has no `page_id` or company-owner column.
- `public.admin_users` uses `owner_user_id` to associate employees with an owner account. This is the current company boundary in the dashboard model.
- `public.orders` uses `user_id` as its owner boundary.
- The production webhook reads sessions by `sender_id` alone, and Messenger send/upload requests use one global `PAGE_ACCESS_TOKEN`.
- The production webhook's POST path, as audited, does not validate `X-Hub-Signature-256`.
- The production webhook creates orders by selecting the first admin row, rather than resolving the company from the receiving Facebook Page.
- Photo lookup currently joins sessions by order number only in the photo API, which is unsafe when order numbers collide across companies.

## Required routing model

1. Treat Meta webhook `entry.id` as the receiving Page ID. Do not infer the company from the sender ID.
2. Resolve the Page ID to exactly one active company integration. Unknown, inactive, or duplicate Page mappings must fail closed; never fall back to a default company or token.
3. Resolve the company owner from that integration and create all orders with `orders.user_id = owner_user_id`.
4. Scope every Messenger conversation by the pair `(page_id, sender_id)`. A person messaging two different Pages must have two independent sessions.
5. Scope every item, photo, order lookup, PDF lookup, and signed-storage path to the same company and Page/session. Do not use order number or sender ID alone as a tenant join.
6. Select the Page access token by the verified Page ID for every text reply, attachment upload, and PDF send. Never use a single global token for all companies.
7. Verify the raw request body against `X-Hub-Signature-256` with the Meta App Secret before parsing or processing events. Reject missing or invalid signatures.
8. Store Page credentials only in a server-side secret facility (for example Supabase Vault or an equivalent managed secret store); never expose tokens to browser clients, logs, or ordinary table reads.

## Suggested schema direction (not executable migration)

- Add a company/Page integration registry with a unique `page_id`, `owner_user_id`, active state, and a reference to a server-side secret for the Page token.
- Add `page_id` and `owner_user_id` to Messenger sessions, items, and photos.
- Change session identity from sender-only to a unique composite key on `(page_id, sender_id)`. Preserve existing sessions only after a verified one-company/one-Page backfill; do not guess which Page owns old sessions.
- Add composite foreign keys or equivalent constraints so items/photos cannot reference a session from another Page/company.
- Store photo objects under a tenant-scoped path such as `owner_user_id/page_id/session_id/...`; enforce Storage object policies against the same owner boundary.
- Add tenant predicates to every authenticated RLS policy. Service-role API code must still enforce ownership explicitly because service-role access bypasses RLS.

## Mandatory synthetic tests before production

- Same sender ID messages Page A and Page B: two separate sessions, no shared items/photos.
- Page A order creation always uses Company A owner; Page B always uses Company B owner.
- Unknown/inactive Page ID: no session, order, upload, or outbound message.
- Duplicate Page ID mapping: fail closed.
- Invalid/missing webhook signature: reject before any database write.
- Page A reply and PDF upload use only Page A token; Page B uses only Page B token.
- Same order number in two companies: photo and PDF endpoints return only the correct tenant's objects.
- Cross-company admin/staff attempts to read another tenant's sessions, photos, orders, or storage objects are denied.
- Legacy sessions without a known Page mapping remain quarantined until explicitly reconciled; no automatic assignment to the first admin.

## Release gates

- Build and run tests against a disposable database restored from a verified schema baseline and synthetic fixtures only.
- Verify the full migration chain against the current production schema before writing any migration.
- Run CI and inspect all test/job results.
- Review the exact production diff and rollback plan.
- Only then prepare a narrow pull request. No production schema changes or deployment are authorized by this design note alone.

## Additional endpoint audit (2026-12-30)

The follow-up source review confirms the release blockers are present in the current application code, not only in the schema:

- `api/webhook.js` reads `req.body` directly, logs the full event body, and processes POST events without validating `X-Hub-Signature-256`.
- The webhook resolves sessions using `sender_id` alone and inserts new sessions with no Page or company identifier.
- Webhook text replies and PDF attachment upload/send use the single `PAGE_ACCESS_TOKEN` environment variable.
- `api/get-order-photos.js` first checks the order owner, but then finds sessions by `order_number` alone and retrieves photos by session `order_id`. This can cross-match if order numbers collide between companies.
- `api/get-order-photo-statuses.js` also finds sessions by order number alone after owner-scoping the requested orders; it then maps matching photo session IDs back to every visible order sharing that number.
- `api/send-quote-pdf.js` scopes existing orders by owner, but its fallback lookup of `messenger_sessions` by phone is not owner- or Page-scoped. It can identify a sender from another company's session when phone numbers overlap or only one match exists. It also sends with the global Page token.

These are release blockers. Do not enable multiple companies on the live Messenger integration until the Page registry, session key migration, token routing, signature verification, tenant-scoped photo/PDF joins, and corresponding endpoint tests are implemented together.

## Implementation sequencing

1. Establish a verified disposable schema baseline and add the Page integration registry design/migration only in an isolated branch.
2. Add pure, unit-tested helpers for Page resolution, active/unique mapping, signature verification, and tenant-scoped lookup contracts.
3. Integrate the webhook so each event is routed by `entry.id`; do not send any reply until Page mapping and signature verification succeed.
4. Update photo, photo-status, and quote-PDF endpoints to use explicit tenant and Page/session identity. Remove order-number-only and phone-only cross-tenant joins.
5. Add endpoint-level synthetic tests for two companies, duplicate order numbers, same phone, same sender across Pages, invalid signatures, and token selection.
6. Only after all tests pass, prepare a narrow PR and review rollback steps. Production schema changes and deployment remain separately gated.

## Validation progress (2026-12-30)

- Added isolated helper module `lib/messenger-tenant.js` for exact-one active Page integration resolution and constant-time Meta HMAC signature comparison.
- Added `tests/messenger-tenant.test.js` covering Page A/B owner+token separation, unknown/inactive/duplicate/incomplete mappings, valid signatures, modified payloads, malformed signatures, and missing secrets.
- Added `tests/tenant-isolation-reference.sql` to exercise the reference RLS boundary with two synthetic owners.
- Added `tests/messenger-page-migration-reference.sql` to model the observed legacy identifier differences, the target Page/session composite identity, child-row foreign keys, tenant-scoped photo paths, and legacy quarantine. This is a disposable reference fixture, not a production migration.
- The latest CI run `52679965929` completed successfully. Both jobs passed: JavaScript syntax and Messenger helper tests; PostgreSQL 17 tenant-isolation and Page migration reference tests.
- These helpers and schema fixtures are not yet integrated into `api/webhook.js` or the other Messenger endpoints. They do not establish production protection until raw-body signature capture, Page registry, session migration, and endpoint integrations are implemented and tested together.
- Current branch comparison: `safe-validation-2026-12-30` is 16 commits ahead of `main`, 0 behind. The branch contains only the isolated workflow, documentation, helper, and tests; no production application code or schema has been changed.

## Migration blueprint added (2026-12-30)

See `docs/MESSENGER_PAGE_MIGRATION_BLUEPRINT.md` for the detailed design-only plan covering the Page integration registry, composite session identity, child-row foreign keys, legacy quarantine, raw-body signature verification, Page-token routing, endpoint cutover, synthetic acceptance matrix, and rollback.

The schema review identified a critical compatibility detail: `messenger_sessions.order_id` is `text`, while `messenger_order_photos.order_id` is `uuid`; `orders.id` is `bigint`. These identifiers are not interchangeable. The blueprint therefore separates the conversation/session identity from the business order ID and requires explicit reconciliation rather than blind casting or backfill.

No production SQL, webhook, credential, storage policy, or live-site changes were made.
