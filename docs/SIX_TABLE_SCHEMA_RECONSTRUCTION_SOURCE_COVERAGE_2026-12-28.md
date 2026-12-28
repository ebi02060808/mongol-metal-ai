# Six pre-existing tables — reconstruction source coverage (2026-12-28)

## Purpose and status

This document records whether the six tables that lack CREATE TABLE statements in the recovered 26-entry migration archive have enough current catalog evidence for a labelled disposable reconstruction.

It is not executable SQL, not an original migration archive, and not approval to alter production.

## Source inventory

Sources used:
- `docs/LIVE_PUBLIC_SCHEMA_CATALOG_SNAPSHOT_2026-12-28.md` — current catalog columns, nullability, defaults, identity markers, constraints, indexes, RLS policies, triggers, functions, grants and default privileges.
- `docs/recovered-live-migration-history-2026-12-28.md` — 26 original stored migration statement entries, kept unchanged.
- Read-only metadata inspection on 2026-12-28 — no application rows or customer data.

## Per-table reconstruction coverage

| Table | Current columns | Constraints/indexes | RLS policy | Trigger evidence | Reconstruction status |
|---|---|---|---|---|---|
| `public.orders` | Captured | Captured | Captured | Two table triggers and their functions captured | Candidate for labelled reconstruction; verify identity sequence, event trigger, trigger function definitions and all migration deltas |
| `public.admin_users` | Captured | Captured | One SELECT policy captured | No table trigger listed | Candidate for labelled reconstruction; verify identity/FK dependencies and role/default grants |
| `public.admin_monitor_reads` | Captured | Captured | Service-role-only policy captured | No table trigger listed | Candidate for labelled reconstruction; verify service-role ACL and exact policy behavior |
| `public.messenger_sessions` | Captured | Captured | Admin-only management policy captured | No table trigger listed | Candidate for labelled reconstruction; verify constraints and role grants |
| `public.messenger_order_items` | Captured | Captured | Admin-only management policy captured | No table trigger listed | Candidate for labelled reconstruction; verify identity sequence and role grants |
| `public.messenger_order_photos` | Captured | Captured | Admin-only management policy captured | No table trigger listed | Candidate for labelled reconstruction; verify UUID generation extension/function and Storage object relationship |

“Captured” means the current catalog snapshot has a description. It does not mean the original CREATE TABLE statement or every historical alteration was recovered.

## Important details and caveats

### 1. Orders and admin_users predate the recovered migration chain

The first recovered migration alters `public.orders`; early entries also alter `public.admin_users`. Their original creation statements are not in the recovered 26 migration entries.

The current snapshot provides their current column and constraint inventory. Reconstructing those current definitions in a disposable database is feasible, but it cannot establish the original creation order, any dropped historical columns, or unrecorded manual changes.

### 2. Identity columns

The catalog marks `orders.id` and `messenger_order_items.id` as identity columns. The disposable DDL must preserve identity semantics, not merely use a plain bigint with a guessed sequence. The exact identity generation mode and sequence options should be confirmed from catalog metadata before acceptance.

### 3. Functions and triggers

The current snapshot lists:
- `orders_assign_creator` BEFORE INSERT trigger → `assign_new_order_to_creator()`
- `orders_capture_history` AFTER INSERT/UPDATE/DELETE trigger → `capture_order_history()`
- `rls_auto_enable()` event-trigger function

The function definitions are present in the snapshot, but the exact event-trigger object definition and event-trigger enablement/state must be confirmed separately. Reconstructed triggers must not be installed in production.

### 4. External dependencies

A faithful disposable restore also needs:
- Supabase Auth-compatible synthetic users for `auth.users` foreign keys and `auth.uid()` policy behavior.
- Supabase role names and privilege boundaries, or a carefully documented local equivalent.
- Storage bucket and Storage policy dependencies for private quote PDFs and Messenger photos.
- The required UUID generation extension/function.
- Recovered grants and default privileges, including role ownership and schema usage.

A plain PostgreSQL schema restore without these dependencies is not an authenticated Supabase behavior test.

### 5. Finance relationship warning

The current `finance_entries` schema uses `user_id` as owner scope and `created_by` as actor attribution. The selected future hybrid model requires a company-wide canonical owner scope. Do not silently reinterpret the existing `user_id` field or alter finance indexes/policies during schema reconstruction. First reproduce the current behavior; test any future hybrid migration as a separate, reviewed change.

## Recommended disposable reconstruction sequence

1. Preserve the 26 recovered migration entries unchanged as historical source.
2. Create a separate, clearly labelled baseline-scaffold file for the six missing table definitions, based only on the 2026-12-28 catalog snapshot.
3. Add the three table definitions already present in recovered migration SQL only through the proper historical replay sequence; do not duplicate their CREATE TABLE statements in the scaffold.
4. Apply the recovered 26 migration statements in their original version order only after validating required platform dependencies and the scaffold's starting point.
5. Compare resulting tables, columns, identity properties, constraints, indexes, policies, triggers, functions, grants, and default privileges against the captured catalog snapshot.
6. Record every mismatch. Do not patch mismatches by guessing; identify missing source evidence first.
7. Only after the baseline diff is accepted, run synthetic Company A/B, RLS, privilege, finance, RPC, idempotency, and concurrency tests.

## Acceptance gate

The reconstruction may be called “catalog-matched disposable baseline” only when:
- all nine application tables match the captured current catalog for columns, types, nullability, defaults, identity, constraints and indexes;
- RLS is enabled on all nine and every policy expression/role/command matches;
- trigger definitions and event-trigger state match;
- function bodies, owners, security mode, search_path and EXECUTE ACLs match;
- explicit grants, default privileges, role membership and schema usage are accounted for;
- Storage/Auth dependencies are represented sufficiently for the tests being claimed;
- the complete restore and comparison are repeatable from a clean disposable reset.

Until then, use “reconstruction draft” or “partial disposable scaffold,” not “full schema recovered.”

## Safety record

- No production DDL or DML executed.
- No application rows or customer data accessed.
- No production grants, RLS, functions, triggers, Auth, Storage, Meta, QPay, Vercel or deployment settings changed.
- No production deployment performed.
