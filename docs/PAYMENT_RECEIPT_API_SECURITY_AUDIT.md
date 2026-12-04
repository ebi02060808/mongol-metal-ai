# Payment Receipt API Security and Correctness Audit

Branch: `messenger-webhook-event-contracts`
Scope: read-only source and live-schema inspection; this document records findings and a safe remediation plan. No API behavior, production schema, data, grants, or deployment changed.

## Inspected components

- `api/receive-order-payment.js`
- Live RPC: `public.receive_assigned_order_payment(bigint, uuid, numeric, date, text)`
- Live RPC: `public.mark_order_unpaid_balance_paid(bigint, uuid, uuid, date)`
- Live `finance_entries.amount`: `numeric(14,2)`
- Live `orders.unpaid_balance`: `numeric(14,2)`
- Live partial unique index: `finance_entries_one_income_per_order` on `(user_id, order_id, category)` for income rows with an order ID.

## Controls that are currently present

1. The API accepts POST only and requires a bearer token.
2. It validates the token with Supabase Auth and looks up the caller's `admin_users` row.
3. The route permits only an employee with `can_receive_payments = true`.
4. The RPC independently checks that the actor is an employee with payment permission.
5. The RPC scopes the order to the employee's `owner_user_id` and exact `assigned_to` actor.
6. The RPC locks the order row with `FOR UPDATE`, checks the remaining balance, and prevents an amount larger than the remaining balance.
7. Finance entry update/insert, order balance update, and `order_history` insert execute inside the same PostgreSQL function transaction. A failure in the function rolls the transaction back.
8. The completed-order balance RPC also locks the order and avoids recording a second completed-balance income entry when the balance is already zero.
9. Both RPCs are SECURITY INVOKER, use restricted EXECUTE grants (postgres and service_role only), and are not executable by anon or authenticated. Preserve this boundary.
10. Payment history records `actor_user_id`, amount, category, entry date, description, total received/balance where applicable.

## Findings requiring attention

### P1 — Retried payment request can be recorded twice

The API has no payment submission/idempotency key. The RPC serializes concurrent requests by locking the order, but it cannot distinguish a legitimate second installment from an HTTP retry of the same installment.

Example: an order has 500,000 ₮ remaining. A 100,000 ₮ payment succeeds, but the response is lost. If the client retries the same request, the RPC sees 400,000 ₮ remaining and records another 100,000 ₮. The row-level unique index does not prevent this because the existing advance row is updated by adding the new amount.

**Recommendation:** introduce a client-generated stable payment request UUID that is reused for retries, and persist/claim it under a unique database constraint in the same transaction as finance entry, balance and history writes. A duplicate key must return the original result without applying money again. Do not rely on a frontend disabled button or a time-window heuristic. Design and rehearse this in an isolated database before any production migration.

### P2 — More than two decimal places are accepted

The API accepts any finite positive JavaScript number. The RPC calculates using the supplied numeric value, while `finance_entries.amount` and `orders.unpaid_balance` store two decimal places. PostgreSQL can round values when writing those columns, so the calculated balance/history and stored financial entry can diverge for inputs with more than two fractional digits.

**Recommendation:** define a strict money input contract with at most two fractional digits, reject excess precision before the RPC, and repeat the validation inside the RPC. Prefer a decimal string transport over floating-point arithmetic. Add tests for values such as 1.001, 1.005, 1.01, zero, negative, and the maximum accepted amount.

### P2 — API returns raw RPC error message to the caller

On RPC failure, the route returns `paymentError.message` directly. Current function exceptions are mostly Mongolian business messages, but this couples the public response to database exception text and may expose implementation details after future database changes.

**Recommendation:** map known business error codes/messages to safe client messages and return a generic message for unknown database errors. Keep detailed diagnostics server-side with sensitive values redacted.

### P3 — Date validation is format-only at the API boundary

The route checks only the `YYYY-MM-DD` shape. Calendar-invalid dates pass this check and then fail during PostgreSQL date conversion. This is rejected by the database rather than silently stored, but produces a less controlled error path.

**Recommendation:** validate a real calendar date before calling the RPC and retain the database type check as defense in depth.

## Atomicity and audit trail

The inspected RPCs perform the financial entry mutation, order balance update and history insert within one function invocation. PostgreSQL transaction semantics make those database writes atomic. The order row lock also serializes concurrent payment calculations for the same order.

The audit trail includes the explicit actor ID and payment amount. This is stronger than the separate-write patterns found in some other legacy endpoints.

## Important limits

- No live payment was created or modified during this audit.
- No production SQL, grants, policies, schema, credentials, Meta settings, or Vercel deployment changed.
- No live HTTP request or concurrent payment simulation was performed.
- Source inspection does not prove the frontend retries or payment UI behavior; the missing server-side idempotency contract is sufficient to establish the retry risk.
- The current API remains legacy single-company authorization and is not yet wired to the proposed company capability system.

## Recommended implementation order

1. Add a stable payment request ID contract and isolated PostgreSQL rehearsal for duplicate and concurrent submissions.
2. Add strict two-decimal amount validation at both API and RPC boundaries.
3. Normalize safe public errors and validate calendar dates.
4. Add handler and SQL tests for duplicate retry, concurrent same-key submissions, distinct installment IDs, overpayment, precision, actor/assignment denial, rollback when history insertion fails, and completed-balance payment.
5. Only after those tests pass, prepare a separately reviewed production migration. Do not change current RPC EXECUTE grants or SECURITY INVOKER behavior.
