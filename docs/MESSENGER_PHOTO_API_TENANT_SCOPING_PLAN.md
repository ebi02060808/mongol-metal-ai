# Messenger photo API tenant-scoping and migration plan

Date: 2026-12-04
Branch: `messenger-webhook-event-contracts`
Status: DESIGN ONLY — no production route or database changes.

## 1. Current legacy behavior

The current `api/get-order-photos.js` route authenticates the caller, resolves the legacy owner through `admin_users.owner_user_id || user.id`, scopes the order by `orders.user_id`, and checks employee assignment/read-all access. It then finds `messenger_sessions` by `order_number`, fetches `messenger_order_photos` by session `order_id`, and creates short-lived Storage signed URLs.

The current `api/get-order-photo-statuses.js` route similarly scopes requested orders by legacy owner and employee visibility, but groups orders by Messenger order number. It then looks up sessions by those numbers and maps matching photo session IDs back to every order with that number. This can incorrectly mark multiple visible orders as having photos when order numbers collide.

Neither route has a verified company ID or Page-connection scope because the live schema currently lacks those tenant relationships. Legacy owner scoping is not equivalent to multi-company authorization.

## 2. Safe target lookup flow

The future company-aware implementation must use this sequence. Every step is server-side and must fail closed:

1. Authenticate the caller with Supabase Auth.
2. Resolve the selected active company from trusted membership rows; never trust a browser-supplied company ID or role by itself.
3. Verify the caller's required capabilities, such as `orders.read` and `messenger_photos.read`, and apply employee assignment/read-all policy.
4. Resolve the order by its primary key **and** verified company ID. Do not use `messenger_order_number` as a unique identifier.
5. Resolve exactly one active Page connection belonging to that same company.
6. Resolve the Messenger conversation/session by stable session ID plus company ID and Page-connection ID. Sender ID alone is not globally unique across Pages.
7. Resolve photo rows by company ID, order primary key, and stable session primary key.
8. Verify the photo's private Storage object path is inside the expected company/order namespace.
9. Only then create a short-lived signed URL. Do not return raw object paths or issue URLs for unverified rows.

No global fallback, first-company fallback, order-number-only join, or client-supplied storage path is allowed.

## 3. Schema and data prerequisites

The latest read-only live-schema audit found no `companies`, `company_members`, or `company_integrations` tables and no verified `company_id` columns on the current business/Messenger records.

Before route work:
- Define and review `companies`, `company_members`, and company-owned Page connection records.
- Add a stable primary key to Messenger conversations/sessions and a foreign key from photos to that stable session key.
- Add explicit `company_id` and Page-connection ownership to Messenger sessions and photo records.
- Establish a verified `company_id` ownership path for orders.
- Resolve the existing type mismatch: `messenger_order_photos.order_id` is UUID while `orders.id` is bigint. Do not create a direct foreign key or cast IDs until a reviewed mapping proves what the UUID currently represents.
- Reconcile legacy `messenger_sessions.sender_id` primary-key assumptions. Sender IDs can recur across different Facebook Pages and must not be treated as a global conversation key.
- Produce a dry-run reconciliation report with row counts, matched rows, unmatched rows, duplicate candidates, ambiguous candidates, and orphaned Storage objects. Do not mutate records during the dry run.

## 4. Route-specific requirements

### `get-order-photos`
- Accept an order primary key, but resolve it only within the authenticated company.
- Enforce order read and Messenger-photo read capability, plus employee assignment/read-all policy.
- Fetch photo rows only through the verified company/order/session/Page relationship.
- Validate private Storage object ownership before generating signed URLs.
- Return no photos for a valid order with no photos; return a generic not-found/forbidden response without leaking another company's existence.

### `get-order-photo-statuses`
- Validate and cap requested order IDs.
- Resolve all requested orders within one authorized company.
- Apply employee visibility to every order before looking for photos.
- Return photo-bearing order IDs only from direct, verified photo-to-order relationships.
- Never fan a session/photo match out to every order sharing an order number.
- Treat duplicate/ambiguous legacy mappings as unresolved; do not guess.

## 5. Required isolated tests

Before preview or production integration, prove all of the following in a disposable database with synthetic data:
- Company A cannot retrieve Company B's order photos by changing order ID, company selector, session ID, Page ID, or Storage path.
- Two companies may use the same human-readable order number without cross-linking photos.
- Two Pages may receive messages from the same sender without session collision.
- An employee cannot obtain a signed URL for an unassigned order unless the explicit read-all permission is granted.
- Suspended membership, suspended company, or inactive Page connection blocks access immediately.
- A valid order with no photos returns an empty result.
- Duplicate or ambiguous legacy associations fail closed.
- A signed URL is never created before authorization and photo ownership validation.
- RLS and Storage policies independently prevent cross-company access, even if an API filter is accidentally omitted.

Pure Node contract tests are useful but do not substitute for these database, RLS, and Storage integration tests.

## 6. Controlled rollout sequence

1. Review and approve the schema design and type-compatible photo/session relationship.
2. Create a disposable isolated test database with synthetic data only.
3. Apply draft schema and RLS there; run cross-company and Storage authorization tests.
4. Run read-only legacy reconciliation and review every ambiguous/unmatched record.
5. Build company-scoped repository functions and route adapters behind a disabled feature flag.
6. Run route tests for both APIs, including old/new decision parity for existing Mongol Metal users.
7. Verify signed URL behavior and employee assignment permissions.
8. Test a preview deployment only after confirming it points exclusively to the isolated database and uses test Page credentials.
9. Approve a rollback plan and explicit production change window before any production migration.
10. Switch traffic only after all evidence passes; monitor denied access, missing photos, duplicate associations, and signed URL errors.

## 7. Stop conditions

Do not proceed to route integration or production if:
- the UUID-to-bigint relationship is still unexplained;
- any order, session, or photo cannot be assigned to exactly one company;
- sender IDs or order numbers are being treated as globally unique;
- company membership, Page ownership, or photo ownership cannot be verified server-side;
- RLS/Storage tests fail or have not been run;
- preview infrastructure could connect to production data or production Page tokens.

## 8. Explicit safety boundary

This document is a design and migration plan only. No production API route, Supabase schema, RLS/grant/RPC, Storage bucket/policy/object, Messenger Page token, webhook setting, customer record, or deployment was changed. Production multi-company cutover remains **NO-GO** until the prerequisites and isolated integration evidence above are complete.

## 9. Code-level verification of the current routes

The earlier source-only findings below have been superseded by the containment changes on branch `messenger-webhook-event-contracts`. Current behavior is:

### `api/get-order-photos.js`
- Authenticates the bearer token through Supabase Auth.
- Resolves the `admin_users` row by the authenticated `user_id` and accepts only `admin` or `employee`.
- Resolves the legacy owner scope from that server-returned member row.
- Fetches the order with both `id` and `user_id = ownerUserId`.
- Applies employee assignment/read-all policy before any Messenger session or photo query.
- Calls the shared legacy photo mapping/signing policy. It signs only DB-returned photo rows mapped to the requested visible order; ambiguous session mapping fails closed before Storage signing.
- Does not accept a Storage path from request input and does not return the raw object path.

### `api/get-order-photo-statuses.js`
- Authenticates the bearer token and resolves the legacy member row by authenticated user ID.
- Fetches requested orders under the legacy owner scope.
- Filters employee-visible orders before Messenger session/photo lookup.
- Calls the shared mapping resolver with only visible orders, returned sessions, and photo session IDs.
- Duplicate visible order numbers or ambiguous session mapping return a generic conflict rather than marking multiple orders as photo-bearing.

### Testability and verified behavior
- Both routes expose dependency-injected handler factories for mocked HTTP-handler tests; default exports dynamically load the Supabase client.
- Shared helper and handler tests cover owner scope, authenticated member identity, admin access, employee assignment, strict boolean read-all, ambiguous mapping, unknown/malformed photo rows, and signing failure behavior.
- The full CI workflow now runs every `tests/*.test.js` file and checks syntax for all `api/*.js` and `lib/*.js` files.
- Latest full CI run `47325592643`: 224 tests passed, 0 failed. This is synthetic Node/mocked-handler evidence, not live Supabase integration.

### Remaining limitations
- Both routes still discover historical Messenger sessions using human-readable order numbers. The resolver prevents known ambiguous mappings from being returned, but it does not create a durable Page/company/draft/order relationship.
- Batch visibility logic and route query behavior are exercised with a mocked Supabase client; actual PostgREST query behavior and database authorization are not verified.
- Production schema, duplicate order-number counts, orphan UUIDs, and Storage object inventory remain unverified because the read-only Supabase connector authentication failed.
- This patch is temporary legacy containment, not multi-company support. No route has been deployed.

## 10. Webhook photo and order data-lineage findings

A source review of `api/webhook.js` confirms the legacy UUID's origin and the missing order relationship:

1. When a sender first receives a session, the webhook inserts `messenger_sessions.order_id = randomUUID()`. The session row is selected and updated by `sender_id`; the live code treats `sender_id` as the session lookup key.
2. `saveMessengerPhoto(senderId, orderId, attachment)` stores the object under a path beginning with the supplied UUID: `<orderId>/<timestamp>-<randomUUID>.<ext>`.
3. The webhook inserts each photo row with `messenger_order_photos.order_id = session.order_id`, plus `sender_id` and `file_path`. Thus this UUID is the Messenger session/order-workflow UUID, not the bigint primary key of `public.orders`.
4. `messenger_order_items.order_id` is also populated with this same UUID. Item rows are retrieved by that UUID during the Messenger workflow.
5. When the customer starts another order, the existing `messenger_sessions` row is updated with a new `order_id = randomUUID()` and a new human-readable order number. The old photo and item rows are not deleted by this reset path. The old UUID is not retained as a separate session-history row in the code reviewed.
6. On confirmation, the webhook creates a row in `orders` with its own generated bigint ID and saves `messenger_order_number` and `messenger_sender_id`, but it does not save the session UUID or a direct foreign key to the photo/item UUID. The later association is therefore indirect and currently depends on the human-readable order number and the current sender/session context.

### Consequences

- The UUID-to-bigint mismatch is explained at the code level: the UUID represents the Messenger workflow/session order key, not `orders.id`. A direct cast or foreign key from photo `order_id` to `orders.id` would be incorrect.
- The current route's order-number join is not a durable relational key. A robust migration needs to preserve a stable historical conversation/session-order record and explicitly link the confirmed `orders.id` to that record (or introduce a dedicated Messenger order draft entity that becomes the confirmed order).
- Resetting a sender's current session to a new UUID can leave historical photo/item rows whose UUID is no longer represented by the current `messenger_sessions` row. Those records may be orphaned from the route's current lookup path even though their Storage objects and photo rows remain.
- Since `messenger_sessions` is looked up and updated by `sender_id` alone in this webhook, two Facebook Pages sharing a sender ID cannot be isolated by this legacy implementation. The current global `PAGE_ACCESS_TOKEN` and lack of Page-specific routing are additional multi-tenant blockers.

### Evidence boundary

These findings are based on source code only. The Supabase read-only table query still fails authentication, so actual column constraints, row counts, existing orphaned UUIDs, and Storage object inventory have not been verified against production data. Do not run cleanup or data migration based on these source findings alone.
