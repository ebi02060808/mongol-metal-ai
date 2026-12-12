# Messenger Order Confirmation Retry and Idempotency Audit — 2026-12-12

## Scope

Read-only review of the legacy confirmation path in `api/webhook.js` on branch `messenger-webhook-event-contracts`.

This audit does not change the route, database schema, production data, Meta configuration, Storage, payment flows, or deployment. It records the behavior visible in the current source and identifies follow-up work that needs a separately approved design.

## Observed confirmation sequence

The current handler performs these operations in order:

1. Loads the order's Messenger session items.
2. Looks up one admin user's `user_id`.
3. Builds the order status string from `session.order_number`.
4. Searches `orders` using `status = orderStatus` and `user_id = admin.user_id`.
5. If no row is found, inserts a row using `buildMessengerOrderInsertRecord(...)`.
6. Reuses the existing PDF path when present; otherwise builds a PDF, uploads it to `quote-pdfs`, and updates `orders.quote_pdf_path`.
7. Updates `messenger_sessions` to `step = completed`, filtered by `sender_id` and `step = confirm`.
8. If that update returns no row, it logs that the order was already confirmed and exits this event without sending the admin/customer confirmation messages.
9. Otherwise sends the admin notification, customer confirmation, and (when available) the PDF quick-reply question.

The existing-order lookup is not scoped by `messenger_sender_id` or `session.order_id`; its current lookup key is the generated status string plus admin user ID.

## Failure and retry observations

| Failure point | Persisted state / retry behavior visible in source |
|---|---|
| Existing-order lookup fails | The handler sends an error and exits before insert. |
| Order insert fails | The handler sends an error and exits. |
| PDF build/upload/path update fails | The order row may already exist. The handler sends a PDF error message, then continues to the session completion update. |
| Session completion update fails | The order row may already exist. The handler sends an error and exits; a later confirmation attempt may find and reuse the existing order. |
| Session completion update returns no row | The handler exits without sending the admin/customer confirmation messages. |
| Admin/customer Messenger send fails after session completion | The session may already be completed. A later duplicate event will not necessarily replay the missing notification; the completed-session branch sends a generic response instead. |
| PDF quick-reply send fails | The handler sends a text fallback, but the session and order remain completed. |

## Risks and limitations

### 1. Lookup-then-insert is not an atomic idempotency guarantee

The current duplicate check and insert are separate database requests. Two concurrent deliveries can both observe no matching row and both attempt an insert. The source does not show a unique database constraint or atomic reservation keyed to the Messenger confirmation/session.

The current lookup also uses `status + user_id`, rather than a dedicated immutable idempotency key. A collision in the generated order number/status, or multiple matching rows, can make `maybeSingle()` return an error rather than identify one authoritative row.

### 2. Persistence and outbound notifications are not one transaction

The order row and PDF path are persisted before the session is marked completed. Outbound Messenger notifications happen after that completion update. There is no durable notification outbox or retry record in this path, so a send failure after completion can leave a confirmed order without a reliably replayable notification.

### 3. PDF failure does not prevent order completion

A PDF build/upload/path-update error is caught and reported to the customer, but the handler continues to mark the session completed. This is a deliberate-looking partial-success path in the current code, not proof that the PDF is eventually repaired.

### 4. Existing-row ownership lookup is broader than the session identity

The order lookup does not additionally filter by the current sender or session order ID. The status string includes the session order number, which narrows the search, but it is not a substitute for a database-enforced unique session/idempotency key.

## Recommended follow-up design (not implemented)

1. Define a stable confirmation idempotency key, preferably tied to the Messenger session/order identity and tenant/Page connection identity.
2. Enforce uniqueness atomically in the database (for example, a unique constraint plus an insert-or-get RPC/transaction). A route-level pre-check alone cannot close the concurrency race.
3. Record notification delivery as durable outbox work in the same transaction as confirmation state. Deliver and retry notifications independently from the customer/session state transition.
4. Make PDF generation a recoverable job/state with explicit pending/ready/failed status, rather than inferring readiness only from a nullable path.
5. Scope every order/session lookup by the verified tenant, Page connection, sender/session identity, and immutable order identity.
6. Add mock integration tests for concurrent duplicate confirmation, insert success followed by PDF failure, session-update failure, and each notification failure point.

These changes likely require a database migration/RPC and a broader webhook orchestration change. They must be reviewed separately before implementation. No schema migration or production operation is authorized by this audit.

## Verification boundary

- Reviewed source: `api/webhook.js`, including the existing order lookup/insert, PDF persistence, session completion, and notification sequence.
- This is a source-level audit only; it does not prove runtime provider behavior or exercise live services.
- No production Supabase reads/writes, schema/RLS/Auth/settings changes, Meta Graph API calls, Page token use, Storage operations, QPay activity, or Vercel deployment were performed.
