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
