# Atomic order-completion RPC — isolated design draft

Date: 2026-12-18  
Branch: `messenger-webhook-event-contracts`  
Status: design proposal only. No production SQL, API, schema, grants, data, or deployment changed.

## 1. Source contract observed

The current `api/update-order-status.js` completion path:
- authenticates the user and resolves the owner scope;
- checks employee assignment/capability (admins bypass employee-only checks);
- requires production and installation statuses to be `Дууссан`;
- reads all income rows for the order and computes the outstanding amount;
- validates `remainingIncome.amount + unpaidBalance` against that outstanding amount;
- inserts `finance_entries` category `Үлдэгдэл орлого` when a positive remaining payment is supplied;
- separately updates `orders.status` and `orders.unpaid_balance`;
- then separately inserts a `payment_received` row in `order_history` when this request inserted the income row.

The route attempts to delete the newly inserted income if the order update fails. That compensation cannot run after process termination, and the history insert happens after the order update. The read-before-insert check is not a concurrency guarantee.

The existing employee installment and completed-order final-balance RPCs are separate, already-transactional paths. This proposal concerns only the legacy transition that changes a not-yet-completed order to `Дууссан` while optionally recording `Үлдэгдэл орлого`.

## 2. Proposed transaction boundary

Design a new server-only RPC (example name: `complete_order_with_remaining_income`) called once by the API for the completion transition. The exact SQL signature and function body must be derived from the live schema and trigger definitions in an approved disposable database before implementation.

Required inputs:
- order ID;
- owner user ID;
- authenticated actor user ID;
- remaining-income amount as an exact decimal/numeric value;
- resulting unpaid balance as an exact decimal/numeric value;
- payment date, payment method, and bounded description.

The RPC must perform the following inside one PostgreSQL transaction:

1. Lock the owner-scoped order row with `SELECT ... FOR UPDATE`.
2. Recheck actor authorization and company/owner scope using the current authorization model. Do not trust actor/owner IDs merely because they are RPC parameters; the API must authenticate and authorize, and the database function must revalidate all facts available to it.
3. Require the order not already completed and repeat the production/installation completion preconditions.
4. Read and sum all existing income rows for this owner/order while holding the order lock.
5. Validate the exact numeric invariant:
   `remaining_income + unpaid_balance = max(order.price - prior_income_total, 0)`.
   Reject overpayment, negative values, malformed dates/methods, and amounts beyond the current application ceiling.
6. Check for a pre-existing `Үлдэгдэл орлого` row. If one exists while the order is not completed, fail closed with a reconciliation error; do not silently treat a possibly orphaned row as a successful retry. A stable request-id receipt can be added in a separately reviewed idempotency change.
7. Insert `finance_entries` only when the remaining amount is positive.
8. Update `orders.status = 'Дууссан'` and `orders.unpaid_balance`.
9. Insert the `order_history` payment event for a newly recorded positive payment. Preserve the existing order-status history behavior only after inspecting the actual trigger definition; if the trigger creates a status history row, ensure the actor is assigned within the same transaction rather than by a later API request.
10. Return a structured result only after every required write succeeds.

A failure at any point must roll back the finance row, order update, status-history effects, and payment-history row together.

## 3. API integration contract (future work, not applied)

After the RPC is implemented and rehearsed in an isolated database:
- keep the current HTTP authentication and capability/assignment checks;
- call the RPC once for the completion transition instead of directly inserting `Үлдэгдэл орлого` and updating `orders`;
- remove the compensating-delete logic for this completion flow;
- do not separately insert the same payment-history event in JavaScript;
- keep Messenger notifications outside the transaction and send them only after the RPC reports success;
- handle database errors with stable, non-sensitive client messages and redacted server logs.

Do not integrate until the live table definitions, constraints, trigger behavior, RPC grants, and every API call site have been reviewed. The existing order-status history trigger is a specific integration gate: this draft does not assume its implementation.

## 4. Concurrency and retry rules

The order row lock serializes two completion attempts for the same order, provided all completion writers use this RPC. A second caller must re-read the order after obtaining the lock and fail safely if it is already completed.

This is not a complete HTTP idempotency solution. A lost response and retry can still receive a conflict rather than the original response. If exact replay semantics are required, add a stable client-generated request UUID and a receipt row in the same transaction, following `PAYMENT_REQUEST_IDEMPOTENCY_ATOMIC_INTEGRATION_DRAFT.md`. Do not generate a new UUID on every HTTP retry.

A unique database constraint for one `Үлдэгдэл орлого` row per owner/order may be considered only after auditing existing duplicate data and confirming the intended business rule. Do not add it blindly to production.

## 5. Required isolated tests

- successful completion with positive remaining income;
- successful completion with zero remaining income;
- injected failure after finance insertion: no finance/order/history state remains;
- injected failure after order update: no finance/order/history state remains;
- injected failure during payment-history insertion: full rollback;
- mismatch between expected outstanding and supplied payment + unpaid balance;
- overpayment, negative amount, invalid method/date, and invalid order price;
- wrong owner, unauthorized actor, wrong assignee, missing order, and incomplete work stages;
- pre-existing orphan `Үлдэгдэл орлого` row: fail closed;
- two simultaneous completion requests in separate PostgreSQL sessions: only one completion succeeds;
- old API route/call-site inventory confirms no alternate writer can bypass the lock/transaction.

The accompanying SQL rehearsal uses temporary synthetic tables only. It demonstrates rollback and validation shape, not the production schema, real authorization, trigger behavior, or two-session concurrency. Concurrency must be tested with separate PostgreSQL sessions.

## 6. Explicit non-actions

- No live Supabase DDL/DML or SQL execution.
- No production function, table, index, grant, RLS policy, or data changed.
- No API/frontend code changed.
- No Meta live call, QPay flow, secret, Vercel setting, or deployment changed.
- This is a design draft, not proof of production readiness.
