# Live payment RPC authorization audit

Date: 2026-11-30  
Branch: `messenger-webhook-event-contracts`  
Status: READ-ONLY LIVE DATABASE INSPECTION. No function, grant, table, policy, or data was changed.

## Functions inspected

- `public.receive_assigned_order_payment(bigint, uuid, numeric, date, text)`
- `public.mark_order_unpaid_balance_paid(bigint, uuid, uuid, date)`

Definitions were read from PostgreSQL's system catalog. Function ACLs and security mode were checked separately.

## Verified live facts

| Property | receive_assigned_order_payment | mark_order_unpaid_balance_paid |
|---|---|---|
| SECURITY DEFINER | No | No |
| Volatility | volatile | volatile |
| EXECUTE: anon | No | No |
| EXECUTE: authenticated | No | No |
| EXECUTE: service_role | Yes | Yes |
| Function owner | postgres | postgres |
| search_path | `public, pg_temp` | empty string |

Only `service_role` and `postgres` have EXECUTE according to the live ACL check. Browser roles `anon` and `authenticated` cannot call these RPCs directly through the Data API.

## Function behavior

### receive_assigned_order_payment

The function:
- Requires actor ID, order ID, positive amount within the configured ceiling, and a date.
- Loads an `admin_users` row for the supplied actor ID, requires role `employee` and `can_receive_payments = true`.
- Loads the order under that employee's `owner_user_id` and requires `assigned_to = actor ID`, locking the order row.
- Prevents payment above the current outstanding amount.
- Updates/creates finance income, order unpaid balance, and payment history in one database transaction.
- Handles completed-order balance receipts separately and delegates exact final balance payment to `mark_order_unpaid_balance_paid`.

### mark_order_unpaid_balance_paid

The function:
- Locks the order by supplied order ID and owner ID.
- Requires the order status to be `Дууссан`.
- Reads the outstanding balance and returns idempotently if it is already zero.
- Checks for an existing final-balance income row, inserts one if absent, zeroes the order balance, and writes payment history.

## Security interpretation

The RPCs are not callable by browser roles directly. This is an important positive control.

However, both functions receive actor/owner IDs as parameters. They do not independently bind those IDs to the JWT caller via `auth.uid()`. Because the API routes call them using the server secret/service role, the route is the trusted authorization boundary:

- `receive-order-payment.js` verifies Supabase Auth, checks the caller's legacy employee row and payment permission, then passes the authenticated `user.id` to the RPC. The RPC independently rechecks employee permission and assignment.
- `update-order-status.js` checks the caller is an admin before it calls `mark_order_unpaid_balance_paid`. The RPC itself verifies order owner and completed status but does not independently prove the caller is an admin.

Therefore, every future server route or server-side job with service-role access must enforce actor identity, role/capability, and company scope before calling either RPC. Never expose the service-role key or RPC parameters as a client-authorized substitute.

## Follow-up hardening recommendations (not applied)

1. For any new company-aware RPC, accept a verified actor identity from a trusted server context where possible, and enforce company membership/capability in the database transaction rather than trusting arbitrary actor/company parameters.
2. Keep EXECUTE revoked from `PUBLIC`, `anon`, and `authenticated`; grant only the server role that actually needs it.
3. Consider setting `receive_assigned_order_payment` to an empty search path and schema-qualifying every referenced object, following the existing pattern in `mark_order_unpaid_balance_paid`.
4. Add isolated-database tests for wrong owner, wrong actor, missing employee, disabled permission, unassigned order, overpayment, duplicate/retry, concurrent payments, completed-order partial/final payments, and cross-company attempts.
5. Before multi-company migration, update the RPC data model and predicates to include the verified company scope; the current live schema has no `companies` or `company_members` tables.

## Explicit non-actions

No SQL writes were executed. No grants or function definitions were changed. No API code or production deployment was changed. This audit is not a certification of the entire finance system.
