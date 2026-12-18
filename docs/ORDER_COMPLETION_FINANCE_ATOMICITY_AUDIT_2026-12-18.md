# Order completion finance atomicity — focused audit

Date: 2026-12-18
Branch: `messenger-webhook-event-contracts`
Status: read-only source audit; no API, SQL, production schema, data, grants, or deployment changed.

## Scope reviewed

- `api/update-order-status.js`
- `api/receive-order-payment.js`
- `docs/PAYMENT_RECEIPT_API_SECURITY_AUDIT.md`
- `docs/LIVE_PAYMENT_RPC_AUTHORIZATION_AUDIT.md`
- `tests/sql/payment-atomicity-rehearsal.sql`

## Important distinction

The employee installment-payment path is already implemented through `receive_assigned_order_payment`. The existing audit records that this RPC locks the order and performs the finance entry, unpaid-balance update, and payment-history insert in one PostgreSQL function transaction. The employee API passes the authenticated actor ID and the RPC rechecks employee payment permission and assignment.

The completed-order final-balance action in `update-order-status.js` also uses the `mark_order_unpaid_balance_paid` RPC. Existing audit records that this function locks the order and performs the final income/balance/history writes in one transaction, returning safely when the balance is already zero.

Therefore, it would be inaccurate to describe all payment recording as a sequence of independent writes.

## Confirmed remaining risk: legacy order-status completion path

The `newStatus === "Дууссан"` path in `api/update-order-status.js` still has a separate `remainingIncome` flow:

1. It reads prior income rows and calculates the expected outstanding amount.
2. It checks whether a `Үлдэгдэл орлого` row exists.
3. If absent, it inserts that finance row directly from the API.
4. It then updates the order status and `unpaid_balance` in a separate database request.
5. If the order update fails, it attempts a compensating delete of the inserted income row.

This is not one atomic transaction. A process interruption after the income insert but before the order update can leave a finance row without the corresponding order completion. The compensating delete only runs when the handler remains alive and receives an update error; it cannot guarantee rollback after a crash or lost process.

The pre-insert existence check is also a read-then-write sequence. Without a database uniqueness/transactional guard specific to this path, simultaneous completion requests can race. The route does query for an existing `Үлдэгдэл орлого` row, but that check by itself is not a concurrency guarantee.

## Separate, previously documented retry risk

The payment receipt audit documents that `receive_assigned_order_payment` is transactionally atomic but does not have a stable request idempotency key. A lost HTTP response followed by retry can represent the same intended installment as a second valid installment because the RPC cannot distinguish retry from a new intentional payment. This is a different issue from partial writes: the RPC's writes are atomic, but the request itself is not idempotent.

## Safe remediation direction

- Route the legacy completion-time remaining payment through a reviewed database RPC that atomically locks the order, validates the outstanding amount, records the remaining income, sets the completed status/balance, and writes history.
- Alternatively, consolidate order completion and final payment into a single transaction boundary; do not rely on compensating deletes in JavaScript for atomicity.
- Ensure a unique database constraint or locked transactional logic protects the final-balance income category.
- Add isolated PostgreSQL tests for concurrent completion, injected failure after finance insertion, process/request interruption semantics, and exactly-once history/finance outcomes.
- Keep request-id idempotency as a separate requirement for employee installment payments and any retryable final-payment action.

## Explicit non-actions and limits

- No API code was changed.
- No production SQL, schema, data, grants, policies, credentials, Meta settings, or Vercel deployment was changed.
- The SQL rehearsal in `tests/sql/payment-atomicity-rehearsal.sql` uses synthetic temporary tables; it demonstrates a proposed atomicity pattern, not proof that the legacy API completion path is atomic.
- This source audit does not certify the entire finance system or prove hosted production behavior beyond the facts recorded in the existing read-only live RPC audit.
