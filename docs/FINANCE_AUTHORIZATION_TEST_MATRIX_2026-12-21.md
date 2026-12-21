# Finance Authorization Test Matrix — 2026-12-21

Branch: `company-foundation-isolated-rehearsal`

Scope: test design based on repository source review. This document does not define production policies or claim the current database passes these tests. No Supabase connection, SQL execution, production writes, or deployment occurred.

## 1. Why this matrix is needed

The existing synthetic test `tests/sql/company-foundation-graph-rehearsal.sql` checks tenant-isolated SELECT behavior, cross-company parent links, and a limited orders INSERT/UPDATE path. It does not currently exercise authenticated INSERT/UPDATE/DELETE policies for `finance_entries`, nor a company-settings write model. Its tables and policies are a proposed multi-company rehearsal model, not a recovered copy of the live schema.

The legacy dashboard currently:
- Reads finance entries using `user_id = session.user.id`.
- Inserts finance entries with `user_id` and `created_by` set to the signed-in user.
- Updates an expense payment status and deletes finance rows with the signed-in user ID filter.
- Reads order rows using `currentOwnerUserId`, which can differ from `session.user.id` when an admin record has a non-null `owner_user_id`.
- Reads/upserts `company_settings` using the signed-in user ID.
- Uses browser-side role checks, which must not substitute for database authorization.

The `api/receive-order-payment.js` route verifies the bearer token, loads the caller's employee record, checks `can_receive_payments`, and then calls `receive_assigned_order_payment` using a service-role client. Because service-role access bypasses ordinary RLS, the RPC itself must independently validate the actor, assignment, owner scope, and payment invariants. This repository source review did not recover the RPC body.

## 2. Preconditions before executable tests

Do not translate this matrix into claims about the live database until all of the following are available in a disposable environment:
1. Complete applied migration SQL and any dashboard/manual schema changes.
2. Exact DDL and constraints for `finance_entries`, `orders`, `admin_users`, `company_settings`, and `order_history`.
3. Exact RLS policy expressions for SELECT, INSERT, UPDATE, and DELETE, including UPDATE `USING` and `WITH CHECK`.
4. Effective grants, role memberships, default privileges, and function EXECUTE grants.
5. Full definitions and security modes for `receive_assigned_order_payment` and any history triggers/functions.
6. A disposable PostgreSQL/Supabase-compatible test environment with representative authenticated users and no production data.

## 3. Authenticated finance_entries test matrix

Use at least two isolated owners (A and B), one admin per owner, and staff users with distinct capabilities. All tests should run as the actual database role used by the browser Data API (normally `authenticated`), not as table owner or service role.

| ID | Scenario | Expected result |
|---|---|---|
| FIN-R1 | Owner A selects finance entries | Only A-owned rows are visible |
| FIN-R2 | Owner A selects owner B row by known ID | No row returned |
| FIN-C1 | A admin inserts a valid own finance entry | Allowed |
| FIN-C2 | A admin inserts row with `user_id = B` | Rejected by policy |
| FIN-C3 | A admin inserts row with forged `created_by = B` | Rejected or normalized by trusted DB logic |
| FIN-C4 | Employee without finance capability inserts an entry | Rejected |
| FIN-U1 | A admin updates an allowed own expense field | Allowed |
| FIN-U2 | A admin updates B's row by known ID | Zero rows or permission error; no data change |
| FIN-U3 | A admin changes own row's `user_id` from A to B | Rejected by UPDATE `WITH CHECK` |
| FIN-U4 | A admin changes immutable attribution fields (`created_by`, owner) | Rejected or controlled by explicit policy |
| FIN-D1 | A admin deletes an own row when deletion is permitted | Allowed and audited as designed |
| FIN-D2 | A admin deletes B's row by known ID | Zero rows or permission error |
| FIN-D3 | Non-admin or employee attempts delete | Rejected unless a documented capability explicitly permits it |
| FIN-L1 | Finance row references an order owned by B | Rejected even if caller can insert an A finance row |
| FIN-L2 | Finance row references a nonexistent order | Rejected by FK |
| FIN-A1 | Direct REST request bypasses hidden/disabled UI controls | Database policy still denies unauthorized operation |

For each denied write, assert both the returned result and the unchanged database state. A zero-row UPDATE/DELETE must not be misreported by the application as a successful mutation.

## 4. Owner identity consistency tests

The current source has two identity values in use: `session.user.id` and `currentOwnerUserId`. First decide the canonical ownership rule for admins and staff. Then test:

- Admin with null `owner_user_id`: order and finance list/insert scopes are consistent.
- Employee with owner A: can access only A orders and only the finance/payment actions explicitly delegated to that employee.
- Admin with non-null `owner_user_id`: either reject this state as invalid or prove all finance/settings paths consistently use the intended owner key.
- A user cannot link an A finance entry to a B order by supplying a known B order ID.
- Order detail, finance list, order selector, payment receipt, and reports all return the same intended owner scope.

Do not silently replace `session.user.id` with `currentOwnerUserId` (or vice versa) before this ownership rule is confirmed.

## 5. company_settings authorization tests

The current browser code reads and upserts settings by `session.user.id`. Confirm whether settings are personal, admin-owned, or company-wide before changing this behavior.

Required cases:
- Authorized admin can read/update the intended settings record.
- Staff cannot read or update settings unless explicitly permitted.
- Staff cannot upsert a second settings row to shadow the owner configuration.
- A caller cannot change the settings owner key to another user.
- Cross-owner settings IDs/keys cannot be read or overwritten.
- Concurrent upserts do not create duplicate logical settings records.

If the product requires company-wide settings, a company-level key and membership-based policy may be needed; that is a schema/product decision, not a safe assumption.

## 6. Service-role payment RPC tests

For `receive_assigned_order_payment`, invoke through the same server-side service-role path used by the API, while passing a separately authenticated actor identity.

- Valid assigned employee with `can_receive_payments = true` receives payment against an order in their owner scope.
- Employee without the capability is rejected.
- Employee assigned to another order cannot receive payment for an unassigned order.
- Employee from owner A cannot receive payment for owner B's order.
- Caller cannot spoof `p_actor_user_id` to an admin or another employee.
- Missing, disabled, or mismatched `admin_users` record is rejected.
- Amount must be finite and positive; upper bounds and currency precision are enforced server-side.
- Repeated requests with the same idempotency key (if supported) do not duplicate income.
- Concurrent payment requests cannot over-collect beyond the permitted order balance.
- Finance insert, order balance update, and payment history are atomic: injected failure at any step leaves no partial write.
- History actor and created-by values are derived from the verified actor, not trusted request fields.

The route's pre-check is not sufficient by itself because the RPC is invoked with service-role privileges.

## 7. Audit/history tests

If finance changes are meant to be auditable:
- Every successful create/update/delete produces exactly one intended history/audit event.
- Failed writes produce no success event.
- History rows cannot be edited/deleted by ordinary authenticated users unless a specific retention workflow permits it.
- Trigger-generated events and explicit RPC-generated events do not duplicate one another.
- Actor identity is trustworthy and timestamps are database-generated.

## 8. Exit criteria

A test is considered passed only when:
- It runs against the recovered disposable schema and actual relevant database roles.
- Both the API response and final persisted state match the expected result.
- Cross-owner negative tests are included.
- Concurrency and transaction rollback cases are exercised where applicable.
- Test logs identify the exact schema/migration revision used.

The current synthetic company graph rehearsal is useful for its stated tenant-model invariants, but it is not a substitute for this finance authorization matrix or a faithful test of the current Supabase project.
