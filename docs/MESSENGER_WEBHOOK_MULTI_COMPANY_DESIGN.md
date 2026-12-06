# Multi-company Messenger webhook design

Date: 2026-11-30  
Branch: `multi-company-foundation`

## Current source findings

Read-only review of `api/webhook.js` found:

- GET verification compares a single global `VERIFY_TOKEN`.
- POST reads `req.body` and processes it without checking `X-Hub-Signature-256`.
- The handler logs the complete webhook body.
- Outbound Messenger text, PDF, and attachment requests use the global `PAGE_ACCESS_TOKEN`.
- Event processing does not first resolve `entry.id` to a Page connection and company.
- New orders choose a global first admin row and use that user's ID as the owner.
- Session lookups use `sender_id` alone; photo paths and quote PDF paths use legacy owner/order identifiers rather than a company namespace.
- Message sends and database writes happen inside the event loop before a trusted company context exists.

These are source-code findings, not a live webhook test.

## Required request processing order

1. **GET subscription verification**
   - Require `hub.mode=subscribe`.
   - Compare the verify token using a server-only secret and a constant-time comparison where practical.
   - Return the exact challenge only after successful verification.
   - Do not use the verify token as a POST authentication mechanism.

2. **POST authenticity**
   - Read the exact raw request bytes before JSON parsing.
   - Verify `X-Hub-Signature-256` as `sha256=` plus HMAC-SHA256(rawBody, META_APP_SECRET).
   - Reject missing, malformed, or mismatched signatures before parsing or processing the event.
   - Use a timing-safe comparison after validating the signature format and byte length.
   - On Vercel, configure the API route body parser off and collect the raw stream with a strict size limit; only then parse JSON. Confirm the runtime/request adapter preserves raw bytes before implementation.
   - Never log the raw body, signature, app secret, access token, or customer message contents.

3. **Resolve Page and company**
   - For each `entry.id`, query trusted server-side Page connection data.
   - Require exactly one active connection and an active company.
   - Unknown, duplicate, inactive, or ambiguous mappings fail closed. Never fall back to a first admin or a global Page token.
   - Resolve the Page connection once per entry and pass its company ID, connection ID, Page ID, and secret reference as trusted context to downstream functions.

4. **Resolve the Page credential**
   - Store Page tokens in a server-only secret manager or encrypted secret store.
   - The company database record may contain a secret reference, but never a plaintext token readable by browser clients.
   - Retrieve the token only after signature verification and successful Page/company resolution.
   - Never accept credentials from the webhook payload, request body, URL, or browser.
   - Do not retain a global `PAGE_ACCESS_TOKEN` fallback in multi-company mode.

5. **Company-scoped data**
   - Include company ID and Page connection ID in Messenger sessions, messages/items, photos, and related order associations.
   - Every read/update must scope by company and the receiving Page connection, not only sender ID, phone, order number, or sender-provided IDs.
   - Ensure parent order, session, photo, quote PDF, and actor belong to the same company before mutation or file access.
   - Keep storage buckets private. Use paths such as `company_id/orders/order_id/photos/file` and `company_id/orders/order_id/quotes/file.pdf`.
   - Verify the database association before downloading a private object or issuing a signed URL.

6. **Idempotency and delivery**
   - Persist provider event/message IDs with a unique constraint scoped by Page connection (or Page ID).
   - A repeated event must not create duplicate sessions, orders, photos, payments, or outbound actions.
   - Acknowledge only after the event is durably accepted or queued. Define retry handling for transient database/Meta failures.
   - Do not treat timestamp + sender alone as a guaranteed unique event ID. Events without stable provider IDs need a separately designed deduplication rule.

7. **Observability**
   - Log only safe metadata: event type, Page connection ID, company ID, processing result, and a correlation ID.
   - Redact access tokens, signatures, raw payloads, customer names, phone numbers, message text, and attachment URLs.
   - Apply rate/size limits and alert on invalid signatures, unknown Page IDs, duplicate mapping, and repeated processing failures.

## Pure contract helper added

- `lib/messenger-page-routing.js` resolves exactly one active Page connection to an active company and builds a Page-scoped key when Meta supplies a message ID.
- `lib/messenger-webhook-dispatch-plan.js` combines event normalization with Page resolution and returns an all-or-nothing list of events carrying trusted company and Page-connection IDs. An unknown or ambiguous Page rejects the entire plan; no partial event list is returned.
- `tests/messenger-page-routing.test.js` tests unknown/duplicate/inactive Page mappings, missing or ambiguous companies, and Page-scoped idempotency keys.
- `tests/messenger-webhook-dispatch-plan.test.js` tests multi-Page routing, fail-closed behavior, malformed batches, and omission of customer message text.
- These helpers are deliberately pure and are not imported by `api/webhook.js`. They do not verify HMAC signatures, query Supabase, retrieve Page credentials, call Meta, or authorize production traffic. The caller must supply trusted database rows only after signature verification.

## Safe migration sequence (not performed)

1. Create/approve company Page connection and secret-reference schema.
2. Design encrypted token storage and key rotation/revocation process.
3. Backfill the existing Mongol Metal Page connection and token reference without exposing or copying the current token into public tables.
4. Add company/Page IDs to Messenger session, order, photo, and PDF relations; reconcile existing records before enforcing constraints.
5. Implement raw-body signature verification and Page resolution behind a disabled feature flag or separate test endpoint.
6. Add database uniqueness for provider event IDs and integration tests for signature, routing, replay, and cross-company access.
7. Only after review and explicit approval, switch the existing webhook and remove legacy global-token behavior.

## Not changed

No production webhook code, database schema, RLS policies, tokens, Meta settings, storage objects, existing customer data, or deployment was changed. This design and its tests do not prove live Meta signature verification or production tenant isolation.

## Status correction — 2026-12-06

This section supersedes any conflicting statements in the historical findings above.

A later source review confirms that the current branch has added request authentication and bounded raw-body parsing:

- `api/webhook.js` calls `verifyAndParseMetaWebhookRequest` with the server-side `META_APP_SECRET` before using the parsed payload.
- `lib/meta-webhook-request.js` reads raw request-stream bytes, rejects missing/invalid signatures, checks the body size (default 1 MiB), verifies the HMAC before JSON parsing, and rejects malformed JSON.
- The current handler logs the number of entries rather than logging the full webhook body.
- Contract tests in `tests/meta-webhook-request.test.js` cover valid chunked raw bytes, missing/invalid signatures, oversized bodies, malformed content length, unavailable raw streams, and signed malformed JSON.

Therefore, the historical statements that POST currently skips signature verification and logs the complete webhook body are no longer current. They describe an earlier revision and must not be used as findings about this branch's present code.

The following production blockers remain confirmed in the current branch:

1. The webhook still sends messages and files through the single global `PAGE_ACCESS_TOKEN`; it does not select a Page credential using a verified, trusted Page connection.
2. The handler still processes `entry.messaging` directly and does not resolve each Page ID to exactly one active company before performing data access or side effects.
3. Legacy session lookup remains keyed by `sender_id` alone, and legacy photo/order/PDF operations are not consistently scoped by trusted `company_id` plus `page_connection_id`.
4. PDF postback and quick-reply paths query orders using sender ID without a trusted Page/company boundary.
5. The pure Page-routing, tenant-graph, and event-normalization helpers remain unconnected to the production webhook path.

This correction is a documentation-only update. It does not alter the webhook, credentials, Supabase schema/data, Meta settings, or deployment. Signature contract tests do not prove that the deployed Vercel runtime preserves raw request bytes or that the live Meta webhook is correctly configured; those require a separately authorized integration/deployment verification.


## Tenant-scoped read resolver contract — 2026-12-06

`lib/messenger-tenant-record-resolver.js` adds a pure read-side contract for future order, session, and photo handlers. It accepts a verified active Page-connection record and filters records by exact `company_id`, `page_connection_id`, and Page ID links. Sessions linked to orders outside that company or carrying a mismatched Page ID are excluded; photos must match the tenant session and its exact order, and their storage path must remain under the exact company/order prefix without empty, dot, or traversal segments. Rows without explicit tenant ownership are excluded rather than inferred from sender ID, phone, or order number. Duplicate tenant order/session IDs fail closed.

`tests/messenger-tenant-record-resolver.test.js` covers two companies sharing the same order number, sender ID, and phone; legacy rows without tenant keys; cross-company order/session/photo links; mismatched Page IDs; unsafe storage paths; inactive or incomplete connection input; and duplicate IDs.

This is a pure helper only. The caller must authenticate/verify the webhook, load the Page connection from trusted server-side storage, and perform database-side tenant filtering/RLS. The helper is not imported by production API routes, does not query Supabase, and does not make the legacy schema tenant-safe. No schema, RLS, credentials, Meta settings, or production data were changed.
