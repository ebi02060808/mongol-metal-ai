# Disposable schema recovery checklist — 2026-12-18

**Branch:** company-foundation-isolated-rehearsal  
**Status:** repository-only evidence gap; planning document, not SQL.  
**Scope:** prepare a faithful disposable PostgreSQL/Supabase-compatible rehearsal for company_settings, admin_users, and finance_entries.

## Finding

The repository contains sanitized catalog inventories and synthetic PostgreSQL rehearsals, but no checked-in supabase/migrations/ or migrations/ directory and no complete applied migration chain. The current baseline documents summarize policy names and intent; they do not preserve every policy predicate and effective ACL in a form from which a faithful database can be restored.

The existing synthetic tests therefore remain useful contract tests, but they are not a reconstruction of the hosted schema and must not be represented as proof of hosted Supabase/PostgREST authorization.

## Required source artifacts before executable write-policy tests

Recover these artifacts from an authorized, disposable restore or a separately approved schema-only export. Do not connect this workflow to production or run SQL against production.

1. **Applied migration chain**
   - All applied migration SQL in original order, with version and filename.
   - Migration ledger and extension/version prerequisites.
   - Any dashboard/manual SQL changes not represented in migration history, documented separately.

2. **Application table DDL**
   - Complete CREATE TABLE definitions for all nine application tables recorded in LIVE_SCHEMA_BASELINE_INVENTORY.md.
   - Primary/foreign keys, CHECK and UNIQUE constraints, identity/sequence ownership, defaults, indexes, generated expressions and column privileges.
   - Preserve exact data types, nullability, collations and delete/update actions.

3. **RLS definitions**
   - Every policy's exact schema/table, name, command, role list, USING expression and WITH CHECK expression.
   - RLS enabled/FORCE state for each table.
   - Any policies created by extensions or platform tooling that affect the tested objects.
   - Capture policy expressions verbatim; do not reconstruct them from policy names or prose summaries.

4. **Effective privileges**
   - Schema, table, column, sequence and function ACLs, including grant options and grantors where relevant.
   - Role membership/inheritance and default privileges.
   - Verify effective privileges for anon, authenticated, service_role, and the disposable database owner.
   - Include the distinction between SQL privileges and RLS row filtering.

5. **Functions and triggers**
   - Full function definitions, argument types, owners, language, volatility, SECURITY DEFINER/INVOKER setting, exact search_path, and EXECUTE ACLs.
   - Trigger definitions, timing, events, enabled state, and trigger-function linkage.
   - Include the payment RPCs and order-history/creator triggers where they affect finance or ownership tests.

6. **Supabase compatibility layer**
   - Disposable auth role/schema shims and JWT subject setup required by the tests.
   - Required extensions and versions.
   - If Storage is in scope, the bucket metadata and exact storage.objects policies; otherwise explicitly exclude Storage from this rehearsal.
   - Do not copy Auth users, real business rows, access tokens, or Storage objects. Use synthetic identities and records only.

## Minimum rehearsal assertions after recovery

- Restore the captured DDL into an isolated disposable database and prove the restore is reproducible.
- Run tests as each synthetic role/user, setting the JWT subject explicitly.
- For each tested operation, assert both has_table_privilege/effective ACL and the resulting RLS behavior.
- Cover admin and employee access for settings, membership rows, finance income/expense, INSERT/UPDATE/DELETE, ownership reassignment, and finance-to-order parent consistency.
- Test both session-user and legacy owner-user scope paths used by the dashboard.
- Preserve the current payment RPC EXECUTE boundary and atomicity contracts.
- Run all existing Node and PostgreSQL synthetic rehearsals as regression tests.

## Stop conditions

Do not write executable policy tests or a migration if any policy predicate, ACL, trigger/function definition, ownership relationship, or Auth compatibility dependency is missing or ambiguous. Do not infer missing definitions from the design matrix. Mark the rehearsal NO-GO until the source baseline is complete and independently reviewed.

## Explicit non-actions

- No production Supabase, Auth, Storage, Meta, QPay, or Vercel resource was accessed or modified for this checklist.
- No schema, policy, grant, function, trigger, application code, or business data was changed.
- No deployment was performed.
