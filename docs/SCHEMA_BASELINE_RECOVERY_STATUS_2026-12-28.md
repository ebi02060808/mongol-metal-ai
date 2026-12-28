# Schema baseline recovery status — 2026-12-28

## Executive result

The earlier blocker has narrowed. On 2026-12-28, a read-only inspection recovered all 26 stored SQL statement entries from `supabase_migrations.schema_migrations`. The entries are archived in:

- `docs/recovered-live-migration-history-2026-12-28.md`
- `docs/LIVE_PUBLIC_SCHEMA_CATALOG_SNAPSHOT_2026-12-28.md`
- `docs/LIVE_SCHEMA_RECOVERY_AND_HYBRID_FINANCE_REASSESSMENT_2026-12-28.md`

This is a substantial recovery milestone, but it is **not yet a complete clean-install baseline**.

## What is now known

- 26 migration version/name records and 26 stored SQL statement entries were recovered.
- The first migration alters an existing `public.orders` table.
- Early migration entries also alter an existing `public.admin_users` table.
- Only three of the nine current public application tables are created in the recovered migration history: `order_history`, `finance_entries`, and `company_settings`.
- The current catalog snapshot documents nine public application tables, their columns, constraints, indexes, RLS policies, triggers, five public functions, explicit table grants, and default privileges.
- No application table rows or customer data were read or archived.

## Remaining baseline gaps

The following current public tables have no CREATE TABLE statement in the recovered 26-entry migration archive and therefore require their original creation DDL or a separately verified reconstruction source:

1. `public.orders`
2. `public.admin_users`
3. `public.admin_monitor_reads`
4. `public.messenger_sessions`
5. `public.messenger_order_items`
6. `public.messenger_order_photos`

The catalog snapshot describes their current shape, but a current-state catalog description is not automatically equivalent to original creation DDL, ownership history, or every out-of-band change.

Additional platform/dependency items to reconcile before a faithful restore:

- The `auth` schema and Supabase-managed roles/functions are platform dependencies, not application migration content.
- The recovered history contains Storage bucket operations; the corresponding Storage schema/policies and bucket configuration must be represented safely in the disposable environment.
- The current catalog includes `public.rls_auto_enable()` and an event-trigger mechanism; establish its exact event-trigger definition and provenance in the restore plan.
- The current catalog includes `public.assign_new_order_to_creator()`; establish its exact trigger/function provenance and creation DDL.
- Identify any manual SQL or dashboard changes not represented in the 26 stored migration entries.
- Reconcile the live catalog snapshot with all migration statements in order; do not assume the two sources are automatically consistent.

## Corrected recovery gate

The migration-history archive is now available, so the next gate is no longer “find all 26 migration SQL bodies.” The next gate is:

1. Obtain or reconstruct verified creation DDL for the six pre-existing tables listed above.
2. Verify event-trigger and trigger provenance, function definitions, Storage dependencies, roles, grants, and default privileges.
3. Build a clearly labelled reconstruction bundle in a disposable workspace. Keep original recovered statements unchanged and separate from any baseline scaffolding.
4. Review the bundle for completeness against the 2026-12-28 catalog snapshot.
5. Restore only into a disposable local PostgreSQL/Supabase environment.
6. Run authenticated RLS, effective privilege, Company A/B isolation, hybrid-finance, payment atomicity, idempotency, and two-session concurrency tests.

Any reconstructed object must be marked as reconstructed and compared with the captured live catalog before it is treated as an accepted baseline. A clean restore is not proven merely because SQL parses or synthetic tests pass.

## Hybrid finance implications

The recovered migration history and current catalog confirm that the existing schema still uses an owner-user scope for finance:

- `finance_entries.user_id` identifies the ledger owner in the current model.
- `finance_entries.created_by` preserves the actor attribution.
- The admin finance policy is owner-user scoped.
- The employee finance policy is SELECT-only for assigned-order income when the employee has payment permission.
- The selected target remains one consolidated company ledger with each transaction attributed to its actor.

Therefore, the selected hybrid model is **not yet implemented as a company-wide ledger contract**. Do not change the meaning of `finance_entries.user_id`, add company columns, backfill records, or replace dashboard filters until the canonical company identity, membership rules, legacy mapping, and disposable authorization tests are approved.

## Safety and status

- Production inspection: read-only metadata/history only.
- Application rows/customer data: not queried or copied.
- Production grants, RLS, functions, triggers, Auth, Storage, Meta, QPay, Vercel: unchanged.
- Production deployment: none.
- Disposable clean restore: not yet completed.
- Authenticated Data API tests: not yet run.
- Direct RPC and concurrent integration tests: not yet run.

This document is a recovery-status record and test gate, not permission to change production.
