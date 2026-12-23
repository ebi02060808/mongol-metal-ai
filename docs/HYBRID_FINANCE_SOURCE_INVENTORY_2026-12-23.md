# Hybrid Finance Source Inventory — 2026-12-23

Branch: `company-foundation-isolated-rehearsal`

Scope: repository-only inspection of the current branch source. No Supabase connection, production query, SQL execution, production data access, code changes, Meta/QPay calls, or deployment occurred.

## 1. Confirmed product direction

The approved direction is one company-wide finance ledger with per-user accountability. This inventory maps current source behavior to that direction; it does not implement it.

## 2. Source inventory

### `dashboard.html`

| Area | Current source behavior | Relevance to hybrid model |
|---|---|---|
| Session/owner setup | Stores `currentUserId = session.user.id`; sets `currentOwnerUserId = admin.owner_user_id || session.user.id` | Actor and company owner are implicitly represented by different IDs, but no explicit company identity contract is documented in source |
| Finance ledger list | `finance_entries` SELECT filters `user_id = session.user.id` | Admin ledger view is tied to signed-in user ID, not necessarily the resolved company owner |
| Finance order selector | `orders` SELECT filters `user_id = currentOwnerUserId` | Can show company-owner orders beside a ledger queried under actor ID |
| Manual finance insert | Writes `user_id = session.user.id` and `created_by = session.user.id` | Both ledger owner and actor are set to the signed-in user; inconsistent with company-owned ledger for delegated users |
| Expense paid status | UPDATE filters by `session.user.id`; browser-side admin check | Needs DB-enforced admin/capability policy and company owner scope |
| Finance delete | DELETE filters by `session.user.id`; browser-side admin check | Hard-delete exists; proposed baseline prefers audited reversal/correction |
| Order detail finance | Some order-linked finance reads filter by `currentOwnerUserId` | Different scope from the main finance list |
| Company settings | SELECT/upsert keyed by `session.user.id` with conflict key `user_id` | Settings ownership remains a separate unresolved product decision; do not change automatically |

### `api/receive-order-payment.js`

- Verifies bearer token using server-side Supabase auth.
- Loads the caller's `admin_users` record and requires `role === "employee"` plus `can_receive_payments === true`.
- Calls `receive_assigned_order_payment` through a service-role client and passes the authenticated actor ID as `p_actor_user_id`.
- The RPC implementation is not present in the inspected repository source. Actor, company scope, order assignment, balance cap, idempotency, atomic ledger/history behavior and function grants therefore remain unverified.
- Because service-role access bypasses ordinary RLS, the RPC must enforce the actor and owner rules itself.

### `api/update-order-status.js`

- Resolves `ownerUserId = admin.owner_user_id || user.id` after bearer-token authentication and employee/admin lookup.
- Reads/writes order-linked finance rows under `ownerUserId` and records `created_by = user.id` for new finance rows.
- Confirmation and remaining-income paths perform multiple finance/order/history requests, with compensating deletes or updates in some failure branches.
- Order status is updated separately from finance writes.
- Payment-history inserts occur after the order update; errors are logged but do not roll back the already completed finance/order mutation.
- Existing-payment lookup and duplicate checks are application-level read-then-write sequences; concurrency safety is not established by source inspection.
- The `mark_order_unpaid_balance_paid` RPC is called for the final unpaid balance path; its database function body is not present in the inspected repository source.

### `api/update-work-progress.js`

- Work progress and history are separate requests in the existing handler.
- The existing source audit records that history insertion failure is logged while the route can still return HTTP 200.
- This is adjacent to finance because order lifecycle and payment records must not disagree, but it is not itself a finance-ledger owner implementation.

## 3. Confirmed source-level risks vs unverified database behavior

**Confirmed in source**
1. Main finance list/manual insert/expense-paid update/delete use the signed-in user's ID.
2. Order list and several order-linked finance operations use the resolved owner ID.
3. New order-linked finance rows in order-status handling store owner ID in `user_id` and actor ID in `created_by`.
4. The dashboard has a direct browser finance insert, update and delete path.
5. Some payment/order/history work spans multiple requests rather than one visibly atomic operation in the route source.

**Not established**
1. Whether current live RLS prevents cross-owner reads/writes.
2. Whether database constraints or triggers prevent duplicate payments.
3. Whether the two payment RPCs correctly validate actor, owner, assignment, amount and idempotency.
4. Whether payment/history trigger behavior duplicates or omits audit events.
5. Whether company settings should be company-wide or remain per-user.

No conclusion about exploitability or production data corruption can be drawn without exact schema, policies, grants and RPC/trigger bodies in a disposable environment.

## 4. Next tests prioritized from this inventory

1. **Owner resolution:** admin with null/non-null owner ID; employee with valid, stale or missing owner mapping.
2. **Ledger visibility:** company admin sees all and only company rows; employee visibility follows explicit capability.
3. **Actor attribution:** actor ID is derived from verified session, never accepted from request body.
4. **Order linkage:** finance row cannot reference another company's order.
5. **Payment atomicity:** finance row, order balance and payment history commit or roll back together.
6. **Concurrency/idempotency:** simultaneous and retried payment requests cannot create duplicate income or overpay.
7. **Mutation policy:** staff cannot edit/delete ledger entries by default; admin corrections use an audited reversal path.
8. **Report/export scope:** totals, exports and order-detail views use the same canonical company scope.
9. **History correctness:** exactly one intended event per successful operation; no success response when required audit persistence failed.

## 5. Required inputs before faithful executable tests

- Complete applied migration SQL archive and any manual schema changes.
- Exact DDL, constraints and indexes for `finance_entries`, `orders`, `admin_users`, `order_history`, and `company_settings`.
- Exact RLS policies and effective grants.
- Full definitions and security metadata for `receive_assigned_order_payment`, `mark_order_unpaid_balance_paid`, and history trigger functions.
- A disposable PostgreSQL/Supabase-compatible environment with synthetic Company A/B users and orders.

## 6. Explicit exclusions

This is a source inventory only. No application code or tests were changed, no database was queried, no SQL was run, no production data/schema/policies/grants/Auth were changed, and no Meta, QPay, Vercel or deployment actions were taken.
