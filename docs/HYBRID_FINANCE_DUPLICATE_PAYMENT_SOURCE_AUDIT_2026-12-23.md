# Hybrid Finance Duplicate-Payment Source Audit — 2026-12-23

Branch: `company-foundation-isolated-rehearsal`

Scope: repository-only source review of `dashboard.html`, `api/receive-order-payment.js`, `api/update-order-status.js`, their focused Node tests, and the synthetic payment SQL rehearsals. No production Supabase connection, production data access, schema change, deployment, or live payment call was performed.

## Executive result

The repository contains several useful duplicate-prevention checks, but the normal order-confirmation and order-completion flows still use separate read/insert/update operations rather than one database transaction. Their read-before-insert checks are not concurrency-safe by themselves. The employee payment RPC route delegates the critical mutation to a database function whose body is not present in the repository; the HTTP route does not pass a request/idempotency key, so the existing synthetic request-key rehearsal cannot be treated as proof that this actual route is idempotent.

This is a code-level risk assessment, not evidence that duplicate payments have occurred in production.

## Findings

### F-1 — Employee payment RPC route does not pass a request key

In `api/receive-order-payment.js`, the route authenticates the user, checks employee role and `can_receive_payments`, then calls `receive_assigned_order_payment` with only:

- `p_order_id`
- `p_actor_user_id` (derived from the authenticated user)
- `p_amount`
- `p_entry_date`
- `p_description`

There is no request UUID/idempotency key in the route arguments or request validation. The SQL function body is not recovered in this repository, so its internal duplicate handling, transaction behavior, and balance locking cannot be verified here.

The focused route test `tests/receive-order-payment-handler.test.js` verifies authentication, employee capability, actor identity, validation, and RPC argument mapping. It does not verify retry behavior or a request-key contract.

**Risk:** after a client/network timeout, a repeated request can reach the RPC again. Whether it is harmless depends entirely on the unavailable RPC implementation and any database constraints.

### F-2 — Confirmation income uses read-then-insert / update

In `api/update-order-status.js`, the `Баталгаажсан` path:

1. Reads existing order-linked income rows for the owner/order and two categories.
2. For an admin, updates one existing row if found, or inserts a new income row if none is found.
3. Separately reads all income rows to calculate the unpaid balance.
4. Separately updates the order status and balance.
5. Writes payment history in later independent statements.

These steps are not wrapped in a transaction by the route. Two concurrent admin requests can both observe no existing income before either inserts. If the historical partial unique index on `(user_id, order_id, category)` remains present, it may reject a same-category duplicate, but it does not make the whole sequence atomic and does not prevent distinct deposit/full-payment categories from both being inserted. Current deployed index presence has not been verified.

### F-3 — Completion / remaining income also uses read-then-insert

In the `Дууссан` path, the route calculates the outstanding amount from a prior income read, then checks whether a `Үлдэгдэл орлого` row exists, inserts if absent, and only afterward updates the order. It attempts compensating deletes if the order update fails.

This is not a single transaction. Concurrent requests can calculate against the same stale balance. A unique index, if still present, could reject duplicate remaining-income rows, but cannot by itself guarantee that the order status, unpaid balance, finance row, and history event commit together.

### F-4 — Payment history is written after the financial/order mutations

The route inserts or updates finance rows and updates the order before writing `payment_received` history events. History insert failures are logged, but the route still returns HTTP 200. Therefore the financial state may be saved while the corresponding payment history event is absent. This is an audit-trail completeness gap, not necessarily a duplicate-income gap.

### F-5 — Dashboard manual finance entry has no client-side retry key

In `dashboard.html`, manual finance entry directly inserts into `finance_entries` with `user_id`, `created_by`, `entry_type`, amount, category, optional order link, and other fields. The browser code has no idempotency/request key. The actual database uniqueness and RLS constraints must be recovered before concluding whether duplicate manual submissions are blocked.

The finance dashboard list also queries entries with `session.user.id`, while related order data uses `currentOwnerUserId`. This mixed scope was already recorded in the owner-scope audit and remains a separate hybrid-model consistency issue.

## Existing SQL rehearsals: what they do and do not prove

- `tests/sql/payment-request-idempotency-rehearsal.sql` creates a temporary synthetic receipt table keyed by actor + request UUID and checks same-key retry / changed-payload conflict behavior.
- `tests/sql/payment-atomicity-rehearsal.sql` creates temporary synthetic order, receipt, finance, and history tables and simulates rollback / replay behavior.
- These scripts test a proposed contract in isolated temporary tables. They do not invoke the actual `receive_assigned_order_payment` or `mark_order_unpaid_balance_paid` function bodies.
- The actual `receive-order-payment` route currently sends no request UUID, so the request-key rehearsal is not wired to that HTTP contract.
- `tests/update-order-status-handler.test.js` exercises the `mark_order_unpaid_balance_paid` RPC branch and authorization/argument mapping. It does not cover the ordinary confirmation-income or completion-income multi-write paths.
- `tests/receive-order-payment-handler.test.js` does not cover idempotent retries.

## Hybrid finance model implications

For the selected company-wide ledger with employee actor attribution:

1. Every payment mutation should carry a server-validated company scope and authenticated actor.
2. A retry-safe request identifier should be generated once per payment intent and reused for retries; same key + same payload returns the original result, while same key + changed payload conflicts.
3. The database transaction should atomically claim the request, lock/check the order balance, insert exactly one finance row, update order balance/status, and append the payment history event.
4. Database constraints should independently prevent duplicate request claims and enforce any intended one-row-per-order/category invariant. A category uniqueness rule must not be mistaken for installment-level idempotency.
5. Manual finance entries need an explicit policy: either intentionally permit multiple distinct entries (with a request key per submission) or prevent accidental double submission using a server/database idempotency contract.
6. The finance dashboard's owner/company scope must be consistent across finance rows, orders, and actor attribution.

## Required evidence before implementation

Do not implement schema-dependent changes until the exact applied schema is recovered. Required items:

- Complete definitions for `receive_assigned_order_payment` and `mark_order_unpaid_balance_paid`.
- Current `finance_entries` indexes, constraints, triggers, grants, and RLS expressions.
- Current order/history triggers and their interaction with route-written history.
- A disposable Supabase-compatible restore for integration and concurrency tests.

## Safe next tests after schema recovery

- Two simultaneous identical employee payment requests: one finance row, one balance change, one history event, identical replay response.
- Same request key with changed amount/order/date: conflict, no writes.
- Two different request keys competing for the same remaining balance: row lock prevents overpayment.
- Concurrent admin confirmation requests with same and different payment categories.
- Failure injected after each write boundary: all-or-nothing rollback.
- Repeated completion request and history-trigger interaction.
- Cross-company and actor-forgery attempts under actual RLS and grants.

## Verification boundary

This audit is based on repository source and synthetic tests only. It does not establish the live Supabase schema, deployed policy/index state, RPC function behavior, or production readiness. No production resource was read or changed.
