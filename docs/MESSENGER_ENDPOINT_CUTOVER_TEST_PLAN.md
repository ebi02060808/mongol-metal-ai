# Messenger endpoint cutover test plan

Status: implementation gate / test specification only. No production endpoint has been changed by this document.

## Why endpoint tests are not yet safe to claim as passing

The current endpoint code is not wired to the isolated Page-routing helper:

- `api/webhook.js` still reads session state by `sender_id` alone, and its order-confirmation path selects the first admin row with role `admin` rather than resolving the owner from Meta's receiving Page ID.
- The webhook's send-message, PDF attachment upload, and PDF send helpers still use the global `PAGE_ACCESS_TOKEN`.
- The POST handler does not verify the raw request bytes against `X-Hub-Signature-256` before processing.
- `api/get-order-photos.js` and `api/get-order-photo-statuses.js` resolve Messenger sessions by order number without Page/session ownership constraints.
- `api/send-quote-pdf.js` searches Messenger sessions by phone without constraining the query to the authenticated owner's Page integration, then sends through the global token.

A test that only invokes the pure helper functions cannot establish that these endpoints are tenant-safe. Endpoint acceptance must be tested after dependency injection and the actual handlers call the Page-routing and tenant-scope contracts.

## Required endpoint contract

### Webhook POST

1. Capture exact raw request bytes before JSON parsing.
2. Reject missing/invalid `X-Hub-Signature-256` before any database read/write or outbound Messenger request.
3. For every Meta `entry`, use `entry.id` as the receiving Page ID.
4. Resolve exactly one active Page integration. Unknown, inactive, duplicate, or incomplete mappings fail closed.
5. Use the resolved owner for every order insert and session/item/photo operation.
6. Query/update a session by both `page_id` and `sender_id`; never by sender alone.
7. Use the resolved Page token for every reply, quick reply, attachment upload, and attachment send.
8. Never log full webhook payloads, Page tokens, signatures, or customer message contents. Log safe correlation identifiers only.

### GET order photos

1. Authenticate user and resolve owner from membership.
2. Query requested orders by both requested IDs and owner.
3. Resolve photo/session rows by stable internal session ID plus the same owner and Page; do not use order number as the join key.
4. Return only objects whose session, order, and storage path all match the authenticated tenant.
5. Return an empty result or a non-disclosing authorization response for cross-tenant references.

### GET order photo statuses

1. Authenticate user and resolve owner.
2. Build the order ID to canonical session ID relation from owner-scoped order/session links.
3. Query photos by canonical session IDs with the same owner/Page scope.
4. Never map a photo to all visible orders sharing an order number.

### POST send quote PDF

1. Authenticate user and resolve owner.
2. Resolve a target Messenger conversation only through an explicit order-to-session relation scoped to that owner and active Page integration.
3. Remove phone-only global session search. If no unambiguous owner-scoped conversation exists, stop and ask the user to establish/confirm the conversation.
4. Use the Page token resolved from that order's Page integration for upload, attachment send, and confirmation text.
5. Keep PDF object paths tenant-scoped and verify the stored path belongs to the same owner/order before download or overwrite.

## Mandatory automated acceptance matrix

| Scenario | Expected result |
|---|---|
| Same PSID writes to Page A and Page B | Two independent sessions |
| Valid signature + active Page A | Only Company A records are written; Page A token is used |
| Invalid/missing signature | Reject before DB writes and outbound calls |
| Unknown/inactive/duplicate Page mapping | Fail closed; no fallback owner/token |
| Page A and Page B use same order number | Photos/status/PDF remain isolated by canonical session/order identity |
| Same phone appears in both companies | PDF endpoint never guesses a sender across tenants |
| Company A requests Company B order/photo | No data or storage object disclosed |
| Page A session is supplied with Page B owner ID | Foreign-key/authorization check rejects it |
| Page A token unavailable | Fail closed; do not use a global/default token |
| Legacy session has no verified Page mapping | Remains quarantined; no inferred owner/Page assignment |
| Duplicate webhook delivery | Idempotent order/session handling; no duplicate order or outbound side effect where feasible |

## Test harness requirements

- Refactor each handler to accept injected dependencies (database client, Page integration resolver, Messenger transport, storage, clock/UUID where relevant).
- Keep the Vercel default export as a thin adapter; unit-test the same handler function used in production.
- Use synthetic Page A/Page B tenants and fake tokens only.
- Assert both positive and negative side effects: database writes, reads, storage operations, and outbound Graph API calls.
- Add a disposable PostgreSQL integration test for tenant constraints and a Node test for each handler contract.
- Do not use production credentials, customer data, or live Facebook Pages in CI.

## Cutover / rollback gate

Do not deploy until all handler tests pass, the migration chain is reconciled against a verified disposable schema restore, secret storage is implemented and permission-reviewed, and the complete diff/rollback plan is reviewed. Production schema migration, live Messenger cutover, and deployment each require separate explicit approval.
