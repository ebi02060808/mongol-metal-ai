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

1. The API route validates the bearer token with Supabase Auth and obtains `user.id` from `auth.getUser(accessToken)`. The route, not the browser request body, supplies this actor ID to the RPC. Never accept `actor_user_id`, role, capability, or owner identity directly from client JSON.
2. Resolve and validate that actor against `admin_users`; derive the owner from the stored employee row, not from a client-provided owner ID. This is a trusted-server boundary: a `service_role` RPC cannot independently prove which end user supplied the original bearer token, so every caller must authenticate first and pass only the server-verified actor ID.
3. Lock the target order row with `SELECT ... FOR UPDATE`, scoped to the resolved owner.
4. Re-check current status, assignment, role/capabilities, production/installation state, and all amount/date/method bounds after acquiring the lock.
5. Check and reserve the idempotency key.
6. Insert or update the confirmation income row, if this is a confirmation transition.
7. Insert remaining income, if this is a completion transition and the existing rules require it.
8. Calculate the order's paid amount and unpaid balance from the same transaction-visible finance rows.
9. Update order status and unpaid balance.
10. Write payment and status history with the authenticated actor ID as part of the same transaction. Avoid the current timestamp-window lookup followed by a separate actor update.
11. Store the final RPC response against the idempotency key.
12. Insert an outbound notification event into an outbox table, if the transition requires a Messenger notification.
13. Return the response. Any exception must roll back every database write above.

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
- Give each outbox event a unique event key so the database does not create duplicate logical events. Unless Meta provides a usable idempotency mechanism for this message type, delivery is at-least-once: a timeout after Meta accepts a message can still cause a duplicate on retry. Do not promise exactly-once external delivery.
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

The previous live audit found that the current payment RPCs accept actor/owner IDs as parameters and rely on the trusted service-role route to establish actor identity. Every future server caller must repeat that validation; a new status RPC should also re-check the stored `admin_users` row inside its transaction. Because the server uses `service_role`, the database function sees the service role rather than the end-user JWT; the actor ID parameter is therefore trusted only because it is populated after server-side bearer-token verification. Keep the RPC inaccessible to browser roles and never expose the service key.

## 7. Required schema facts before writing SQL

The Supabase MCP connection is now working for read-only project/catalog inspection. On 2026-12-04, the project reported `ACTIVE_HEALTHY` (Postgres 17.11), and verbose table inspection returned the current public table definitions. A read-only catalog query also returned both payment RPC definitions and their ACLs. The following additional facts still require inspection before SQL can be safely authored:

- Exact indexes, all constraints, and full schema for any additional tables touched by the transition. The four core tables' columns, types, defaults, primary keys, foreign keys, and listed check constraints have now been read.
- `orders` has `orders_assign_creator` (BEFORE INSERT) and `orders_capture_history` (AFTER INSERT/UPDATE/DELETE) triggers. Their bodies have now been read: `assign_new_order_to_creator()` is SECURITY DEFINER with `search_path=public,auth`; it uses qualified `public.admin_users` and `auth.uid()`, auto-assigning employee-created orders to that employee and defaulting admin-created orders to the admin when no assignee is supplied. `capture_order_history()` is SECURITY DEFINER with an empty search_path; it writes `created`/`updated`/`deleted` rows and skips updates when its selected old/new JSON fields are unchanged. It records `auth.uid()` as actor. Review whether the creator trigger should also use an empty search_path in a separately tested hardening change; do not change it as part of the RPC cutover.
- Both payment RPC definitions and ACLs have now been read: `SECURITY INVOKER` (`prosecdef=false`), owned by `postgres`, with execute grants shown only for `postgres` and `service_role`. Their helper/trigger dependencies still need review.
- Existing payment categories and the precise duplicate-income/update behavior.
- The inspected RLS policies currently include owner/admin order update/delete, member order insert/read, admin finance management, assigned-employee income read, and scoped order-history read. Review all remaining table policies and grants before implementation. The inspected four core tables report RLS enabled.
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
16. Verify Messenger notification is never sent for a rolled-back status change; separately test the at-least-once duplicate-delivery edge case.
17. Verify all old response fields and frontend status/payment displays remain compatible. In particular, inspect the current `notificationSent` response semantics: the legacy route may report `true` when a Page token exists even if the later notification request fails, so decide whether to preserve that legacy meaning or correct it behind a versioned/feature-flagged response contract.
18. Verify function ACLs and RLS/role behavior using actual database roles.

## 9. Safe implementation sequence

1. Restore a verified schema backup to an isolated development database.
2. Prioritize a reviewed grant-hardening plan for excessive anon/authenticated TRUNCATE and Messenger-table privileges; validate policy behavior in an isolated test database before changing production.
3. Implement the RPC and idempotency/outbox schema as a reviewed migration draft.
4. Execute only in the isolated database; run failure-injection and concurrency tests.
5. Run Supabase security/performance advisors and inspect function ACLs.
6. Add a feature-flagged API adapter that calls the new RPC; leave the existing route as the rollback path.
7. Compare old/new outputs using synthetic fixtures and verify UI compatibility.
8. Require explicit approval before production migration, route switch, Meta notification change, or deployment.

## 10. Explicit non-actions

- Read-only `SELECT` catalog queries and GitHub source reviews were used to inspect schema, RPC definitions/ACLs, trigger bodies, indexes/constraints, schema CREATE privileges, all public-table RLS policies/grants, effective TRUNCATE privileges, and route/database interactions; no SQL changes were executed or applied.
- No production or development Supabase table, function, trigger, grant, policy, or data was changed.
- No API route was wired to a new RPC.
- No Messenger notification or Page token behavior was changed.
- No paid Supabase branch/project or infrastructure was created.
- No production deployment was performed.
