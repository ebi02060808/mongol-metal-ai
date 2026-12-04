# Live Supabase Schema Inventory (Sanitized)

**Project:** Mongol Metal AI  
**Read date:** 2026-12-04  
**Source:** Read-only PostgreSQL catalog queries against the existing Supabase project  
**Status:** inventory only; NOT a migration or a complete restorable baseline

## Safety

- Only PostgreSQL system catalogs and schema metadata were queried.
- No application rows, customer information, auth users, tokens, storage objects or secrets were exported.
- No DDL, DML, grants, policy, trigger, RPC, Auth, Storage or deployment changes were made.
- This document must not be used as a production migration.

## Public application table inventory

The live `public` schema contains these nine application tables:

| Table | RLS enabled | FORCE RLS |
|---|---:|---:|
| `admin_monitor_reads` | yes | no |
| `admin_users` | yes | no |
| `company_settings` | yes | no |
| `finance_entries` | yes | no |
| `messenger_order_items` | yes | no |
| `messenger_order_photos` | yes | no |
| `messenger_sessions` | yes | no |
| `order_history` | yes | no |
| `orders` | yes | no |

The live database is PostgreSQL 17.11 and the Supabase project status was `ACTIVE_HEALTHY` at inspection time.

## Important structural facts verified

- `admin_users.user_id` is the primary key; the role check permits only `admin` and `employee`.
- `orders.assigned_to` references `auth.users(id)` with `ON DELETE SET NULL`.
- `finance_entries.order_id` references `orders(id)` with `ON DELETE SET NULL`.
- `finance_entries` has a partial unique index for one income row per `(user_id, order_id, category)` when `order_id` is not null.
- `orders` has indexes for owner/date, owner/source/date, and owner/assignee/date.
- Messenger session primary key is `sender_id`; Messenger item IDs are bigint identity values; Messenger photo IDs are UUIDs.
- All nine application tables currently have RLS enabled, but none has FORCE ROW LEVEL SECURITY.

## Trigger inventory

The `orders` table has two user-defined triggers:

1. `orders_assign_creator` — BEFORE INSERT; calls `public.assign_new_order_to_creator()`.
2. `orders_capture_history` — AFTER INSERT OR UPDATE OR DELETE; calls `public.capture_order_history()`.

The history function is SECURITY DEFINER with an empty search_path and records selected order-field changes. The assignment function is SECURITY DEFINER with `search_path=public, auth`; it assigns employee-created orders to the employee and defaults an admin-created order to the admin when no assignee is supplied. Review its search_path separately before any hardening change.

## RPC inventory and permissions

Two payment RPCs were inspected previously:

- `public.receive_assigned_order_payment(bigint, uuid, numeric, date, text)`
- `public.mark_order_unpaid_balance_paid(bigint, uuid, uuid, date)`

Both are SECURITY INVOKER. Their EXECUTE grants were observed for `postgres` and `service_role` only. Preserve these grants and their transaction/row-lock behavior; do not broaden access.

## Known limitations / remaining baseline work

This inventory is not yet sufficient to restore an isolated Supabase-compatible test database. Before a rehearsal, still capture and review:

- Complete column, constraint, index and sequence DDL for every table, in manageable per-table chunks.
- Full policy definitions for all nine tables and the exact grants for tables, sequences, schemas and functions.
- Every trigger and function definition, including event triggers and owners/configuration.
- Required Auth schema shims and role membership for a disposable PostgreSQL test.
- Storage bucket and object policies if storage behavior is included in the test scope.
- A synthetic fixture plan only; never copy production rows or real identities.

A synthetic PostgreSQL test can validate PostgreSQL mechanics and the proposed ACL changes, but it must not be described as a full Supabase/PostgREST integration test.

## Next safe step

Continue read-only extraction in small catalog queries, review each piece, then build a disposable PostgreSQL rehearsal using synthetic identities and records. Do not create a paid Supabase branch/project, run the grant draft against production, or deploy anything without explicit approval.


## Follow-up: exact live RLS policy and table-grant snapshot

A second read-only catalog query on 2026-12-04 confirmed the following policy structure:

- `admin_monitor_reads`: service_role-only ALL policy.
- `admin_users`: authenticated users can SELECT only their own membership row.
- `company_settings`: authenticated admin-only INSERT, SELECT and UPDATE scoped to their own `user_id`.
- `finance_entries`: admin ALL policy scoped to own company rows, plus a separate employee SELECT policy limited to income entries for orders assigned to that employee when payment permission is enabled.
- `messenger_order_items`, `messenger_order_photos`, `messenger_sessions`: authenticated admin-only ALL policies. No anon or PUBLIC policies were found.
- `order_history`: authenticated SELECT policy scoped through owner membership and order assignment/view permissions.
- `orders`: authenticated SELECT for permitted company orders, INSERT for members with create permission or admins, UPDATE and DELETE for admins scoped to owner company. No anon or PUBLIC policy was found.

### Least-privilege implications

- The table grants remain broader than the RLS policy surface in several places. In particular, anon has table privileges on `orders`, `messenger_order_items` and `messenger_sessions`, although no anon policies were found for those tables.
- Authenticated has TRUNCATE on multiple tables; TRUNCATE is not filtered by row-level security. The existing draft proposes revoking TRUNCATE from anon and authenticated, but this must be rehearsed first.
- Authenticated Messenger CRUD is constrained by admin-only RLS policies, but whether the grants can be narrowed without affecting any direct client usage must be confirmed by runtime tests. Existing server routes use service-side access; keep service_role privileges intact.
- Do not remove `admin_users` authenticated SELECT, `orders` authenticated CRUD, or finance grants without a specific replacement design and regression tests.
- Do not blindly revoke REFERENCES, TRIGGER or PostgreSQL 17 MAINTAIN privileges. Evaluate these separately.
- These catalog findings do not establish an exploitable anonymous HTTP path. No live anon-key HTTP probe was performed.

This is a policy/grant inventory, not proof of runtime behavior for every PostgREST request. All checks were read-only; no live privileges or policies were changed.
