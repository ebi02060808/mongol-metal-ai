# Live Supabase schema and security read-only audit — 2026-12-28

## Scope and safety

- Project: `mongol-metal-ai` (project ref `sqywsxbaknjznvohnsim`).
- Branch for this report: `company-foundation-isolated-rehearsal`.
- This was a metadata/catalog-only inspection using Supabase project metadata, `pg_catalog`, `information_schema`, `pg_policies`, function definitions and the Supabase security linter.
- No table rows were queried for customer/order/finance content. No SQL DDL/DML, migration, Auth setting, Storage setting, Edge Function, Meta, QPay, Vercel, or deployment operation was performed.
- Supabase table metadata included approximate row counts; these are not reproduced here.
- This report is a point-in-time observation, not a backup or a complete migration archive.

## 1. Current public schema inventory

The live project reports 9 public application tables, all with RLS enabled:

1. `orders`
2. `admin_users`
3. `finance_entries`
4. `order_history`
5. `company_settings`
6. `admin_monitor_reads`
7. `messenger_sessions`
8. `messenger_order_items`
9. `messenger_order_photos`

The current catalog includes employee permission flags in `admin_users`, including `can_view_all_orders`, `can_create_orders`, `can_edit_orders`, `can_confirm_orders`, `can_receive_payments`, `can_close_orders`, and production/installation status permissions.

Current finance columns include:
- `user_id` — finance/company owner scope
- `created_by` — creator/actor
- `order_id`
- `entry_type`, `amount`, `category`, `description`, `entry_date`
- `payment_method`, `counterparty`, `due_date`, `payment_status`

Current order columns include `user_id`, `assigned_to`, `status`, `price`, `unpaid_balance`, source and production/installation status fields.

All 9 tables have RLS enabled. Catalog inspection reported `relforcerowsecurity=false` for ordinary public tables: RLS is enabled but not forced for table owners. This is not by itself proof of a user-facing bypass; role ownership and execution paths still matter.

## 2. Migration ledger

Supabase currently reports 26 migration version/name records, from `20261108065955` through `20261127210838`.

The migration ledger records version/name metadata only in this inspection. It does not provide the original SQL file bodies. The GitHub branch/history recovery search previously found no complete checked-in migration chain. Therefore:
- migration history is now identified more precisely;
- original migration SQL remains unrecovered;
- do not reconstruct or replay migrations from names alone.

## 3. Current RLS policy observations

Catalog query returned policies for all application tables except that no policy rows were returned for some tables only if none exist; the current result showed the following policy groups:

- `admin_users`: authenticated user may select own membership row.
- `company_settings`: authenticated admin may select/insert/update only own user-keyed settings.
- `finance_entries`: admin manages own owner-keyed entries; employees with `can_receive_payments` may select income rows for orders assigned to them, where order and finance owner IDs match.
- `orders`: authenticated members may read within the owner scope and assigned-order/permission rules; members may insert only permitted initial statuses; admins may update/delete within owner scope.
- `order_history`: company members may read history subject to owner, role/permission, and assigned-order predicates.
- Messenger tables: authenticated admins may manage `messenger_sessions`, `messenger_order_items`, and `messenger_order_photos`.
- `admin_monitor_reads`: service-role-only policy.

Policy predicates were retrieved from `pg_policies`. They should be preserved verbatim in a separate export before any policy change. A policy's presence does not neutralize table-level privileges such as TRUNCATE, which is not governed by row-level policies.

## 4. Table privilege findings requiring remediation design

A catalog privilege check for `anon`, `authenticated`, and `service_role` found:

### High-priority finding: TRUNCATE grants

The following public tables report TRUNCATE privilege for `anon` and/or `authenticated`:
- `admin_users`: anon and authenticated
- `company_settings`: authenticated
- `messenger_order_items`: anon and authenticated
- `messenger_order_photos`: anon and authenticated
- `messenger_sessions`: anon and authenticated
- `orders`: anon and authenticated

TRUNCATE is a table-level privilege and is not filtered by RLS policies. This is a serious least-privilege concern if the relevant roles can reach the Data API. Do not assume RLS blocks TRUNCATE. Confirm API exposure and role grants, then remove unnecessary TRUNCATE privileges in a reviewed, separately approved migration. No grants were changed during this audit.

### Other notable table grants

- `messenger_order_items`: anon and authenticated report SELECT/INSERT/UPDATE/DELETE privileges; current RLS policy is authenticated-admin-only. Anon has no matching policy in the current policy inventory, but its broad grants remain unnecessary exposure and should be reduced.
- `messenger_sessions`: anon and authenticated report SELECT/INSERT/UPDATE/DELETE privileges; current policy is authenticated-admin-only. Review and reduce grants, especially for anon.
- `orders`: anon reports SELECT and DELETE grants; authenticated reports SELECT/INSERT/DELETE. RLS policy predicates restrict the rows/actions, but unused grants should be removed as defense in depth.
- `finance_entries`: authenticated reports SELECT/INSERT/UPDATE/DELETE; RLS limits admins to their own entries and permits a narrow employee income-read policy. Review whether direct browser writes remain intended under the hybrid ledger design.
- `company_settings`: authenticated SELECT/INSERT/UPDATE grants are policy-limited to admins' own settings.
- `admin_users`: authenticated SELECT is policy-limited to own membership; anon has no matching policy.

The privilege query showed service_role broad access in expected server-side paths. Treat service_role as highly privileged and keep it server-side only.

## 5. Payment RPC definitions recovered

Two current function definitions were retrieved from the live catalog:

### `public.receive_assigned_order_payment(bigint, uuid, numeric, date, text)`

Observed properties:
- `SECURITY INVOKER` (not SECURITY DEFINER).
- Owner: postgres.
- EXECUTE ACL: postgres and service_role only; no anon/authenticated EXECUTE.
- Search path: `public, pg_temp`.
- Validates actor, order, positive amount, date and amount ceiling.
- Requires employee membership and `can_receive_payments = true`.
- Locks the assigned order row with `FOR UPDATE`, scoped to the employee's `owner_user_id` and `assigned_to`.
- Writes/updates finance entry, order unpaid balance and order history within the function transaction.
- Completed-order balance payments call `mark_order_unpaid_balance_paid`.

### `public.mark_order_unpaid_balance_paid(bigint, uuid, uuid, date)`

Observed properties:
- `SECURITY INVOKER` (not SECURITY DEFINER).
- Owner: postgres.
- EXECUTE ACL: postgres and service_role only; no anon/authenticated EXECUTE.
- Empty search path (`search_path = ''`) and fully qualified object references.
- Locks the order row with `FOR UPDATE`, scoped to order ID and supplied owner ID.
- Requires order status `Дууссан`.
- Records the outstanding balance as income, sets `unpaid_balance=0`, and inserts one `payment_received` history event in the function transaction.
- If a matching balance-income row already exists with a different amount, it raises an exception.

### Remaining payment risks / test gaps

- The employee payment RPC has no request idempotency key. Row locking helps serialize concurrent operations and prevent stale-balance overpayment, but it does not distinguish a legitimate second payment from a retried duplicate request after the first request succeeded.
- The RPC trusts `p_actor_user_id` as a parameter, then checks membership/assignment against it. The API route currently authenticates the bearer token and supplies the authenticated user ID; direct invocation is restricted by EXECUTE ACL, but the service-role path and any future callers must preserve this invariant.
- The balance RPC accepts owner and actor IDs as parameters. Its current callers must authenticate admin authority and resolve the canonical owner server-side before invoking it. Direct EXECUTE is service_role-only; service-role call sites still require review.
- SQL function atomicity does not prove end-to-end API retry idempotency or correctness of every route/caller.
- No authenticated Data API, RPC invocation, or two-session live concurrency test was run. Those tests belong in a disposable restored environment, not production.

## 6. Supabase security linter

The current security check returned one warning:
- `auth_leaked_password_protection`: leaked-password protection is disabled.

Supabase documentation: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

No setting was changed. Enabling this should be considered separately after impact and rollout review.

## 7. Hybrid finance model implications

The selected model remains:
- one company-wide consolidated financial ledger;
- canonical company owner scope on every company finance record;
- `created_by` as the authenticated human actor;
- staff actions limited by explicit capabilities;
- one authoritative payment record per real payment, not duplicated per employee/order view.

The live schema already has an owner/actor split in `finance_entries.user_id` and `created_by`, and employee membership records link `user_id` to `owner_user_id`. The assigned-payment RPC uses this pattern. However, dashboard/manual finance paths previously audited still use the signed-in user's ID in some places. This creates a source-level mismatch with the desired company-wide ledger and must be corrected only after a disposable test baseline exists.

## 8. Required next steps — no production changes

1. Export and preserve a complete schema-only dump including tables, indexes, constraints, policies, grants/default privileges, functions, triggers, extensions and storage policies. The migration ledger is not a substitute.
2. Save the exact catalog outputs in a restricted audit artifact; do not include customer or transaction rows.
3. Restore the schema into a disposable Supabase/Postgres project or local Postgres instance.
4. Build synthetic Company A and Company B users, admins, staff, orders and finance entries.
5. Test anon/authenticated/service_role privilege boundaries, especially TRUNCATE and Messenger table grants.
6. Test both payment RPCs for unauthorized actor/owner IDs, assigned-order enforcement, rollback, duplicate retries, partial/full balance payment and concurrent sessions.
7. Test hybrid ledger reads/writes across admin and staff sessions; verify company-wide totals and actor attribution without cross-company leakage.
8. Only after tests pass, prepare a proposed migration for human review. Do not apply it to production without renewed explicit approval.

## 9. Verification and safety statement

- Inspection was read-only and limited to catalog/schema/security metadata and function definitions.
- No customer/order/finance row content was queried or changed.
- No production SQL write, migration, Auth setting change, Storage policy change, Meta call, QPay call, Vercel configuration change, or deployment was performed.
- This report does not certify production security or readiness. The privilege findings require careful review and a separately approved remediation.
