# Live Supabase schema recovery and hybrid finance reassessment — 2026-12-28

## Scope and safety

- Project inspected: `mongol-metal-ai` (PostgreSQL 17.12).
- Access was read-only: catalog queries, migration-history reads, table metadata, and function definitions.
- No application table rows were queried. No schema, data, Auth, Storage, Edge Function, Meta, QPay, or production settings were changed.
- SQL recovered below is archival evidence only. Do not replay it against the live project.
- This document is a point-in-time audit note, not a claim that the application is production-ready.

## Recovery result

The live `supabase_migrations.schema_migrations` table contains 26 migration records. All 26 records have stored SQL `statements` arrays (one statement entry per record in this project); no rollback statements were stored.

The recovered history is archived in:
- [Recovered migration history](./recovered-live-migration-history-2026-12-28.md)

The current public catalog snapshot is archived in:
- [Live public-schema catalog snapshot](./LIVE_PUBLIC_SCHEMA_CATALOG_SNAPSHOT_2026-12-28.md)

The first recorded migration is `20261108065955_add_order_quantity_and_unit_pricing`. It alters an existing `public.orders` table rather than creating it. The history also alters the pre-existing `public.admin_users` table. Therefore, the 26-record history is valuable and substantially restores the applied change log, but it is **not by itself a complete clean-install baseline**. The original creation DDL for pre-existing objects and any out-of-band changes must still be accounted for before replay or clean restore.

## Current public schema inventory

Catalog snapshot captured:
- 9 public application tables.
- RLS enabled on all 9.
- FORCE RLS disabled on all 9.
- 32 constraints, 22 indexes, 15 RLS policies, 5 public functions, and 2 public triggers.

No application row contents were read.

## Hybrid finance evidence

### Finance table contract

Current `public.finance_entries` columns include:
- `user_id`: ledger owner/company scope in the existing single-owner model.
- `created_by`: actor attribution.
- `order_id`, `entry_type`, `amount`, `category`, `description`, `entry_date`, payment method/counterparty/due date/status fields.

Current partial unique index:
`(user_id, order_id, category)` where `entry_type = 'income'` and `order_id IS NOT NULL`.

This allows different income categories for one order while preventing duplicate income rows for the same owner/order/category. It is not a general request-idempotency key.

### Current finance RLS

- Admin finance policy grants all operations only when the finance row's `user_id = auth.uid()` and the authenticated user has `admin` role.
- Employee finance policy is SELECT-only, and only for income rows linked to an order assigned to that employee, when `can_receive_payments = true`.
- The authenticated role has table-level SELECT/INSERT/UPDATE/DELETE grants, but row policies still constrain which rows can be read or written. Employees do not have a finance write policy in the captured policy set.
- The current policy model remains owner-user scoped, not yet the selected company-wide hybrid ledger contract. A canonical company identity/membership mapping still needs a separately designed migration and verified backfill.

### Payment RPC bodies are now recovered

`public.receive_assigned_order_payment(...)`:
- SECURITY INVOKER; EXECUTE is granted to `service_role` and `postgres`, not `anon` or `authenticated`.
- Checks the supplied actor is an employee with `can_receive_payments = true`.
- Checks the order belongs to that employee's `owner_user_id` and is assigned to the actor.
- Locks the order row with `FOR UPDATE`.
- Updates/inserts the finance entry, recalculates `unpaid_balance`, and writes payment history inside the same RPC transaction.
- Does not accept a request idempotency key. A repeated request can be processed as another payment if the order still has enough outstanding balance. The row lock serializes competing requests and protects the balance calculation, but it does not identify a retry of the same real-world payment.

`public.mark_order_unpaid_balance_paid(...)`:
- SECURITY INVOKER; EXECUTE is granted to `service_role` and `postgres`, not `anon` or `authenticated`.
- Locks the order row, validates the completed status, checks any existing balance-income entry, records income if needed, zeroes the balance, and writes history in one RPC transaction.
- Returns an already-paid result when the outstanding balance is already zero. This protects the ordinary retry after successful completion of this balance-payment operation.

Both RPCs accept actor/owner identifiers as arguments and rely on the trusted server-side caller for the authenticated identity boundary. The API route's bearer-token verification, employee/admin membership checks, and server-derived actor/owner identifiers remain security-critical. Do not expose either RPC to client roles.

## Privilege hardening observation

Catalog privilege checks show:
- Some existing public tables have `TRUNCATE` privilege for `anon` and/or `authenticated`, including orders, employee/admin configuration, and Messenger tables.
- RLS does not filter TRUNCATE in the way it filters row-level SELECT/INSERT/UPDATE/DELETE.
- Supabase's current API-security documentation explains that default table privileges can include TRUNCATE, REFERENCES, TRIGGER, and (on PostgreSQL 17) MAINTAIN; those privileges are not used by the ordinary Data API endpoints, but SQL executed under those roles can use them. See [Supabase: Securing your API — Default privileges](https://supabase.com/docs/guides/api/securing-your-api#default-privileges).
- The public function inventory currently shows no function executable by `anon` or `authenticated`; the two payment RPCs are service-role-only, and trigger functions are not callable by those client roles. Therefore this audit did **not** establish a direct current REST/API path that lets an ordinary client invoke TRUNCATE.
- Treat the broad privileges as a least-privilege hardening item and recheck the complete exposed-schema function surface before changing grants. Do not describe it as a confirmed remote exploit based on this evidence alone.

## Remaining risks and next safe work

1. Build a complete clean-install baseline by combining the 26 stored migration statements with the original pre-migration table definitions and any out-of-band object changes.
2. Add request-level idempotency to assigned employee payment receipt. A stable payment operation key must be stored and constrained uniquely within the correct company/order scope.
3. Preserve the order-row lock and transaction boundary for payment mutations; add disposable-database concurrent tests proving no overpayment, no duplicate history, and correct rollback.
4. Keep company ledger scope and employee actor attribution separate. The selected target is one company ledger with every transaction attributed to its authenticated employee actor.
5. Design a reversible legacy mapping/backfill from current owner-user IDs to canonical company IDs before any production schema change.
6. Review default privileges and current explicit grants; prepare a least-privilege patch only after confirming the full API/RPC surface and testing it in a disposable database.

## Status

- Migration history recovered and archived on the isolated Git branch.
- Live public catalog snapshot captured and archived on the isolated Git branch.
- Read-only inspection only; no production mutation or deployment.
- Not yet a clean-install restore, not a production security remediation, and not final approval for launch.
