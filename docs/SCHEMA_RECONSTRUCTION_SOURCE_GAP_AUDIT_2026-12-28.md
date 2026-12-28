# Schema reconstruction source-gap audit — 2026-12-28

## Scope
- Repository: `ebi02060808/mongol-metal-ai`
- Branch: `company-foundation-isolated-rehearsal`
- Evidence reviewed: recovered migration-history archive, live public-schema catalog snapshot, live schema recovery reassessment, and repository code search for the six missing initial CREATE TABLE statements.
- This is repository/documentation analysis only. No database was queried in this step and no production or disposable database was changed.

## Corrected evidence position
The earlier read-only audit note `LIVE_SUPABASE_READ_ONLY_SCHEMA_SECURITY_AUDIT_2026-12-28.md` says migration SQL bodies were not recovered. That statement is superseded by the later recovery artifacts:
- `recovered-live-migration-history-2026-12-28.md` contains all 26 stored SQL statement entries.
- `LIVE_PUBLIC_SCHEMA_CATALOG_SNAPSHOT_2026-12-28.md` captures the current public table columns, constraints, indexes, RLS policies, explicit grants, default privileges, five public function definitions, and two table triggers.
- `LIVE_SCHEMA_RECOVERY_AND_HYBRID_FINANCE_REASSESSMENT_2026-12-28.md` records the combined interpretation.

The recovered migration archive is historical evidence, not a clean-install script. The first migration alters an existing `public.orders` table; early migrations also alter an existing `public.admin_users` table. Only `order_history`, `finance_entries`, and `company_settings` are created in the 26 recovered migration statements.

## Six pre-existing tables without original CREATE TABLE statements
The migration archive contains no initial CREATE TABLE statement for:
1. `public.orders`
2. `public.admin_users`
3. `public.admin_monitor_reads`
4. `public.messenger_sessions`
5. `public.messenger_order_items`
6. `public.messenger_order_photos`

The catalog snapshot gives current columns, nullability, defaults, identity indicators, constraints, indexes, RLS status and policies for these tables. This is enough to prepare a **catalog-derived current-state reconstruction draft**, but it does not establish the original DDL text, historical column order, out-of-band changes, or provenance. Any such draft must be labelled reconstructed and compared against a fresh catalog export before it is accepted.

## Additional restore blockers
1. **Event-trigger binding:** the catalog snapshot contains the `public.rls_auto_enable()` function body, but does not capture the database event-trigger object and its exact event/tag/enabled state. The function alone does not prove when or whether it runs.
2. **Trigger/function provenance:** the two current `orders` triggers and their function definitions are captured. Their creation provenance and any historical changes outside the migration archive still need reconciliation.
3. **Storage:** recovered migrations contain a `quote-pdfs` bucket upsert. The disposable environment must model the Storage schema, policies, bucket configuration and object ownership safely; do not recreate Supabase-managed schemas by hand.
4. **Platform dependencies:** `auth.users`, Supabase roles/functions, Storage and API behavior are managed platform dependencies. A plain PostgreSQL restore is not a full Supabase Auth/PostgREST/Storage rehearsal.
5. **Default privileges:** catalog snapshot records broad role-specific defaults for objects created under `supabase_admin`. Preserve the distinction between current explicit table grants and future-object default privileges.
6. **Manual/out-of-band changes:** the recovered migration sequence must be replayed in order against a reconstructed pre-migration baseline and compared to the captured current catalog. Any remaining diff must be explained rather than silently normalized.

## Safe reconstruction sequence
1. Keep the 26 recovered SQL statements immutable as an archival source.
2. Prepare a separate, clearly labelled draft containing only catalog-derived CREATE TABLE statements for the six pre-existing tables. Do not invent constraints, references, sequence names, triggers, or policies where catalog evidence is absent.
3. Mark every inferred or unresolved clause inline and maintain a source-to-object evidence table.
4. Recover the missing event-trigger metadata and Storage configuration from an approved schema-only export or read-only catalog source.
5. Restore the baseline plus migrations into a disposable Supabase environment only.
6. Compare tables, columns, constraints, indexes, policies, grants, default privileges, functions, triggers and Storage configuration against the 2026-12-28 snapshot.
7. Run authenticated Company A/B isolation, staff permission, hybrid finance, payment retry/idempotency, rollback and two-session concurrency tests using synthetic identities and records only.

## Hybrid finance gate
The current schema remains owner-user scoped:
- `finance_entries.user_id` is the existing ledger owner scope.
- `finance_entries.created_by` is the actor attribution.
- Existing finance RLS is owner-user based; the employee policy is limited to reading income on assigned orders when payment permission is enabled.

The chosen target remains one consolidated company ledger with each transaction attributed to its employee actor. It is not yet implemented by the current schema. Do not change the meaning of `user_id`, add company identifiers, backfill finance rows, or change dashboard/API finance paths until the canonical company identity, membership model, legacy mapping and disposable authorization tests are approved.

## Current conclusion
- **Recovered:** all 26 stored migration SQL statement entries and a broad current public catalog snapshot.
- **Partially reconstructible:** current-state table definitions for the six pre-existing tables, based on catalog evidence.
- **Still missing for a faithful restore:** event-trigger binding metadata, complete platform/Storage setup and any out-of-band change history; exact original CREATE TABLE source text is not available in the recovered migration chain.
- **Not performed:** production changes, disposable restore, authenticated Data API tests, RPC invocation tests, or live concurrency tests.

This report narrows the recovery gap; it does not certify a clean-install baseline or authorize production changes.
