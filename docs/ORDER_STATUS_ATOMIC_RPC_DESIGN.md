# Order status and payment atomicity — implementation design

Date: 2026-12-04  
Branch: `messenger-webhook-event-contracts`  
Status: DESIGN ONLY — not executable SQL, not wired to an API route  
Production: no database, route, token, or deployment changes

## 1. Decision

Do not rewrite the existing payment RPCs without evidence. The earlier read-only live audit documented that:

- `public.receive_assigned_order_payment(bigint, uuid, numeric, date, text)` locks the assigned order and updates/creates finance income, unpaid balance, and payment history within one PostgreSQL transaction.
- `public.mark_order_unpaid_balance_paid(bigint, uuid, uuid, date)` locks the completed order, records final balance income, zeroes the balance, and writes payment history in one transaction; it returns idempotently when the balance is already zero.
- Both RPCs were documented as executable only by `service_role` and `postgres`, not by browser roles.

The remaining atomicity gap is primarily in `api/update-order-status.js`. Its confirmation/completion paths perform multiple separate PostgREST requests for finance entries, order status/balance, and payment history. Compensating deletes/restores reduce some failure cases but cannot provide a single transaction across those requests.

## 2. Existing behavior to preserve

The new operation must preserve all current route rules and user-visible behavior:

- Supabase Auth bearer token validation.
- Legacy `admin_users` role and `owner_user_id` resolution.
- Employee assignment check and capability flags:
  - `can_confirm_orders`
  - `can_receive_payments`
  - `can_close_orders`
- Employee cannot change a completed order; confirmed orders may only move to completion; only assigned employees may update their assigned order.
- Admin-only actions: unpaid-balance correction and marking a completed order's balance as paid.
- Existing allowed status values and the no-rollback workflow checks.
- Completion is blocked until production and installation are both complete.
- Confirmation payment type (deposit/full), amount, date, payment method, description, and calculated paid/unpaid totals.
- Completion-time remaining payment, expenses behavior outside this endpoint, and manually entered unpaid balance.
- Existing finance categories and report semantics.
- Existing order_history records, actor identity, and status/payment event semantics.
- Existing API response fields consumed by the frontend.

No new RPC may silently broaden an employee's permissions or bypass assignment checks.

## 3. Proposed transaction boundary

Create one narrowly scoped server-only database operation for the status transition. It should own every database write that must succeed or fail together:

1. Resolve and validate the actor against `admin_users`; derive the owner from the stored employee row, not from a client-provided owner ID.
2. Lock the target order row with `SELECT ... FOR UPDATE`, scoped to the resolved owner.
3. Re-check current status, assignment, role/capabilities, production/installation state, and all amount/date/method bounds after acquiring the lock.
4. Check and reserve the idempotency key.
5. Insert or update the confirmation income row, if this is a confirmation transition.
6. Insert remaining income, if this is a completion transition and the existing rules require it.
7. Calculate the order's paid amount and unpaid balance from the same transaction-visible finance rows.
8. Update order status and unpaid balance.
9. Write payment and status history with the authenticated actor ID as part of the same transaction. Avoid the current timestamp-window lookup followed by a separate actor update.
10. Store the final RPC response against the idempotency key.
11. Insert an outbound notification event into an outbox table, if the transition requires a Messenger notification.
12. Return the response. Any exception must roll back every database write above.

A PostgreSQL function call is a single database transaction; several independent `supabase.from(...)` requests from JavaScript are not one transaction. Use a database function/RPC for the multi-statement operation.

## 4. Idempotency and concurrency

The API should require a UUID request key generated once per user action and reused on network retry. The database should enforce uniqueness for the authenticated actor + request key.

Store a canonical request fingerprint with the key:
- Same actor + same key + same fingerprint: return the previously stored response without creating another payment, status history event, or notification event.
- Same actor + same key + different fingerprint: reject with a conflict.
- Different keys attempting the same transition: serialize on the order row lock, re-read the current order state, and reject or return the appropriate already-completed response without duplicating finance entries.
- Concurrent payment attempts must re-check the current outstanding balance after the order lock; no request may overpay the order.
- A failed transaction must leave no committed idempotency result, finance row, order change, history row, or outbox event.

Do not rely only on an application-side "check then insert"; two requests can pass that check concurrently. The unique constraint and row lock must enforce the rule in PostgreSQL.

## 5. Messenger side effects

Do not call Meta from inside the database transaction.

The current quote-question path can send the Messenger message before the later database writes complete. That creates a risk that a customer receives a message even though the status transition subsequently fails.

Instead:
- Commit an outbox event in the same transaction as the status transition.
- A separate server worker/API delivery step reads pending outbox events and sends the message after commit.
- Mark an event delivered only after a successful provider response; retry transient failures with a bounded policy.
- Give each outbox event a unique event key so retries cannot create duplicate logical messages.
- Do not put message text, sender IDs, tokens, or private Storage paths in logs.
- Keep the current global Page token limitation explicit; do not use this work as a shortcut to enable multi-Page routing.

If an outbox worker is not available yet, keep notification delivery outside the RPC and document that it is best-effort. Do not send before commit.

## 6. RPC security requirements

- Keep the RPC server-only. Revoke execution from `PUBLIC`, `anon`, and `authenticated`; grant only to the server role that calls it.
- Prefer `SECURITY INVOKER`; the server route already uses the server secret role. Do not introduce `SECURITY DEFINER` merely to bypass RLS.
- Use a fixed empty `search_path` and schema-qualify every relation and helper if the function is implemented with that setting.
- The function must independently validate actor role, owner relationship, employee capabilities, assignment, order status, and amount bounds. A server-only route check is not a substitute for transaction-time validation.
- Never accept client-supplied role, capability, owner identity, paid amount, or calculated balance as authority.
- Do not weaken or broaden the existing RPC grants for payment operations.

The previous live audit found that the current payment RPCs accept actor/owner IDs as parameters and rely on the trusted service-role route to establish actor identity. Every future server caller must repeat that validation; a new status RPC should also re-check the stored `admin_users` row inside its transaction.

## 7. Required schema facts before writing SQL

The live read-only Supabase connector currently fails authentication for its read-only database user (`28P01`). Therefore the following must be inspected in a working isolated database before SQL can be safely authored:

- Exact column types, nullability, defaults, constraints, and indexes for `orders`, `finance_entries`, `order_history`, and `admin_users`.
- Exact trigger definitions and side effects for `orders` and `order_history`, especially the existing history capture trigger.
- Current definitions and ACLs for both payment RPCs, including all referenced helpers.
- Existing payment categories and the precise duplicate-income/update behavior.
- Existing constraints that may already prevent duplicate finance rows.
- Existing Meta notification behavior and whether an outbox table/worker exists.
- Existing API response contract and frontend request payloads.

Do not infer any of these from a partial table list or invent a migration based on guessed schema.

## 8. Test plan before route cutover

Run in an isolated database with synthetic Company A / Company B fixtures and no production data:

1. Admin confirmation with deposit.
2. Admin confirmation with full payment.
3. Existing confirmation income updated using the legacy behavior.
4. Employee confirmation with every capability combination; reject missing confirmation or payment capability.
5. Reject an employee who is not assigned to the order.
6. Completion with remaining payment and with zero remaining payment.
7. Reject completion until production and installation are complete.
8. Reject rollback after work has started.
9. Reject overpayment and invalid amount/date/payment method.
10. Inject a failure after each write step; assert every table remains unchanged.
11. Repeat the same idempotency key and payload; assert exactly one finance row, one logical history event, one outbox event.
12. Reuse the same key with a different payload; assert conflict.
13. Run concurrent same-key requests; assert one logical result.
14. Run concurrent different-key payment requests against the same balance; assert no overpayment and no duplicate payment.
15. Verify wrong actor, wrong owner, missing employee row, disabled capability, and cross-company/foreign order all fail closed.
16. Verify Messenger notification is never sent for a rolled-back status change.
17. Verify all old response fields and frontend status/payment displays remain compatible.
18. Verify function ACLs and RLS/role behavior using actual database roles.

## 9. Safe implementation sequence

1. Restore a verified schema backup to an isolated development database.
2. Restore access to read-only catalog inspection; retrieve exact schema, triggers, functions, and grants.
3. Implement the RPC and idempotency/outbox schema as a reviewed migration draft.
4. Execute only in the isolated database; run failure-injection and concurrency tests.
5. Run Supabase security/performance advisors and inspect function ACLs.
6. Add a feature-flagged API adapter that calls the new RPC; leave the existing route as the rollback path.
7. Compare old/new outputs using synthetic fixtures and verify UI compatibility.
8. Require explicit approval before production migration, route switch, Meta notification change, or deployment.

## 10. Explicit non-actions

- No SQL was executed or applied.
- No production or development Supabase table, function, trigger, grant, policy, or data was changed.
- No API route was wired to a new RPC.
- No Messenger notification or Page token behavior was changed.
- No paid Supabase branch/project or infrastructure was created.
- No production deployment was performed.
