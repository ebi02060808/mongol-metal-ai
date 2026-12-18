# Mongol Metal AI — schema recovery source inventory

**Date:** 2026-12-19  
**Branch:** `company-foundation-isolated-rehearsal`  
**Scope:** repository-only inspection; no Supabase connection

## Executive finding

The repository does not currently contain a reproducible Supabase migration chain or a complete, independently restorable schema-only baseline. The current branch contains 26 SQL files, but they are design drafts and synthetic rehearsal scripts, not the 26 applied migration bodies listed in the recovery-gap report. They must not be concatenated or applied as a substitute migration history.

## Repository inventory

The recursive Git tree for this branch returned 263 paths (not truncated), with no `supabase/` or `migrations/` directory.

### SQL artifacts classified as design drafts

- `docs/LEGACY_DATA_RECONCILIATION_DRY_RUN.sql`
- `docs/MESSENGER_EVENT_RECEIPTS_SQL_DRAFT.sql`
- `docs/MESSENGER_PAGE_CONNECTION_SCHEMA_SQL_DRAFT.sql`
- `docs/MESSENGER_STABLE_ORDER_DRAFT_SCHEMA_SQL_DRAFT.sql`
- `docs/QPAY_ATOMIC_FINANCE_RPC_DRAFT.sql`
- `docs/QPAY_RESERVED_INVOICE_INTENT_RPC_DRAFT.sql`
- `docs/QPAY_STORAGE_SCHEMA_DRAFT.sql`
- `docs/SECURITY_GRANT_HARDENING_DRAFT.sql`

These filenames and their documented purpose identify proposals/drafts. They are not evidence that the SQL was applied to the live project.

### SQL artifacts classified as synthetic rehearsals

- `tests/sql/company-foundation-graph-rehearsal.sql`
- `tests/sql/company-rls-rehearsal.sql`
- `tests/sql/messenger-event-receipt-rehearsal.sql`
- `tests/sql/messenger-order-reservation-atomic-setup.sql`
- `tests/sql/messenger-order-reservation-rehearsal.sql`
- `tests/sql/messenger-outbox-rehearsal.sql`
- `tests/sql/messenger-photo-pdf-tenant-rehearsal.sql`
- `tests/sql/messenger-storage-object-rls-rehearsal.sql`
- `tests/sql/messenger-tenant-database-rehearsal.sql`
- `tests/sql/order-completion-atomicity-rehearsal.sql`
- `tests/sql/payment-atomicity-rehearsal.sql`
- `tests/sql/payment-request-idempotency-rehearsal.sql`
- `tests/sql/privilege-rehearsal.sql`
- `tests/sql/qpay-atomic-rpc-rehearsal.sql`
- `tests/sql/qpay-finance-boundary-rehearsal.sql`
- `tests/sql/qpay-reservation-concurrency-setup.sql`
- `tests/sql/qpay-reservation-rehearsal.sql`
- `tests/sql/qpay-storage-rehearsal.sql`

These are test fixtures and test setup, not a complete schema installation sequence. Passing a rehearsal does not establish compatibility with Supabase Auth, PostgREST, Storage, Realtime, or the production database.

## Existing schema evidence and its limits

The repository contains these relevant records:

- `docs/LIVE_SCHEMA_BASELINE_INVENTORY.md`: sanitized catalog inventory captured 2026-12-04; not complete DDL.
- `docs/LIVE_SUPABASE_SCHEMA_BASELINE.md`: table/column/constraint, policy-name, trigger/function-name and ACL inventory captured 2026-12-04. It explicitly says full policy expressions and several platform dependencies still need recovery.
- `docs/SUPABASE_SCHEMA_BASELINE_RECOVERY_GAP.md`: reports 26 applied migration version/name records, but not their SQL bodies.
- `docs/SUPABASE_RLS_RPC_TRIGGER_AUDIT.md`: read-only audit summary; it describes key policies, functions, triggers and Storage observations but is not a complete schema export.
- `docs/DISPOSABLE_SCHEMA_RECOVERY_CHECKLIST_2026-12-18.md`: prerequisites and stop conditions for a disposable rehearsal.
- `docs/WORK_PROGRESS_ATOMIC_RPC_CONTRACT_2026-12-19.md`: design/test contract only; no SQL implementation.
- `docs/COMPANY_FOUNDATION_SCHEMA_DRAFT.md`: logical multi-company proposal, not an applied migration.

Some historical documents identify older source branches (for example `messenger-webhook-event-contracts` and `multi-company-foundation`). Their presence in this branch does not prove that the source branch or its migration history is complete or available.

## Known migration ledger names

The recovery-gap report records 26 applied versions, from `20261108065955` through `20261127210838`. The ledger is provenance only: version/name metadata cannot reconstruct SQL bodies, object order, exact policies, grants, trigger bodies, or function definitions.

## Blocking recovery gaps

Before a faithful disposable Supabase rehearsal, the repository still needs verified source artifacts for:

1. The exact SQL body for every applied migration, in the correct order, or a reviewed schema-only export with equivalent provenance.
2. Complete table DDL, indexes, constraints, identity/sequence ownership and effective grants/default privileges.
3. Full `pg_policies` expressions, including every `USING` and `WITH CHECK`.
4. Complete definitions and ACLs for all application functions, especially `assign_new_order_to_creator()`, `capture_order_history()`, `receive_assigned_order_payment(...)`, and `mark_order_unpaid_balance_paid(...)`.
5. All table triggers and event-trigger dependencies, including exact trigger function bodies and safe search paths.
6. The required Auth role/schema/JWT compatibility setup, relevant extensions and platform dependencies.
7. Storage bucket metadata and exact `storage.objects` policies, plus the intended signed-URL/server access model.
8. A reviewed method to restore only into a disposable environment with synthetic data.

Any missing or ambiguous item remains a stop condition. Do not invent migration SQL from names or infer missing function bodies from application code.

## Safe recovery order

1. Search the original developer workstation/backup and previous repository clones for the original migration directory and Supabase CLI history.
2. Check retained CI artifacts or approved backup archives for the exact SQL files; verify commit provenance and checksums before accepting them.
3. If those are unavailable, obtain a separately authorized schema-only export from the project owner, sanitized for secrets and data. This step is not authorized by this repository-only review and must not be performed against production without separate approval.
4. Compare recovered definitions with the existing catalog summaries; record each exact, reconstructed, and still-missing object separately.
5. Only after review, restore into a disposable local Supabase/PostgreSQL environment and run the synthetic regression/security tests.

## Explicit non-actions

- No Supabase connection or production read, including read-only catalog access, was made during this review.
- No SQL was executed.
- No production schema, data, RLS, grants, Auth, Storage, RPC, or triggers were changed.
- No Vercel deployment/configuration, Meta live request, or QPay live flow was touched.
- No credentials, customer rows, Auth user rows, or storage objects were copied into this inventory.
