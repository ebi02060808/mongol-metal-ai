# Isolated Supabase Rehearsal Plan

**Project:** Mongol Metal AI  
**Working branch:** `messenger-webhook-event-contracts`  
**Status:** planning only — no database or production changes

## 1. Repository readiness check

Read-only inspection on 2026-12-04 found:

- `package.json` contains Node runtime dependencies but no Supabase CLI dependency.
- The repository does not currently contain `supabase/config.toml` or a `supabase/migrations/` directory.
- The current GitHub Actions workflow runs Node syntax checks, dependency audit and Node contract tests. It does not start PostgreSQL or apply database migrations.
- The live Supabase project has nine public application tables with RLS enabled, custom policies, triggers, RPCs and role grants. A list of table columns alone is not enough to recreate these semantics.

**Conclusion:** do not create a pretend production-like database from a few table definitions. It could give false confidence about RLS, grants, triggers and PostgREST behavior.

## 2. Required baseline before a meaningful rehearsal

Create a reviewed, sanitized schema-only baseline from the live project. It must include:

1. All application table definitions, column types, defaults, generated/identity properties, primary keys, unique/check/foreign-key constraints and indexes.
2. RLS enabled/forced flags and every policy's command, roles, USING and WITH CHECK expressions.
3. Table, sequence, schema and function grants; role attributes and role membership relevant to `anon`, `authenticated`, `service_role` and `authenticator`.
4. Trigger definitions and complete trigger-function bodies, including security-definer flags and search_path settings.
5. RPC signatures, full function bodies, owners and EXECUTE ACLs.
6. Required Supabase platform dependencies (at minimum the `auth` schema references and `auth.uid()` behavior used by policies/functions).
7. A sanitized synthetic data set with two companies, an admin and employee per company, assigned/unassigned orders, income entries, Messenger sessions/items/photos and representative history.

Do not export or commit user rows, auth identities, access tokens, API keys, database passwords, customer messages, customer photos or storage object contents. Replace identities and all example business/customer data with synthetic values.

## 3. Rehearsal stages

### Stage A — local disposable PostgreSQL
- Use a disposable PostgreSQL instance, not the production Supabase database.
- Restore the reviewed schema-only baseline and the minimum auth-role/function shims needed for policy tests.
- Add assertions for current expected behavior before any proposed privilege changes.
- Apply Phase 1 TRUNCATE revokes inside a rollback-capable test transaction.
- Verify `has_table_privilege(..., 'TRUNCATE')` is false for both `anon` and `authenticated` on all six target tables.
- Verify expected dashboard and server-role access remains intact.

### Stage B — application and API regression
- Run the full existing Node test suite.
- Exercise sign-in, order create/read/edit, finance, order history, staff permissions, company settings, Messenger webhook processing, photo lookup/status and PDF sending against test-only credentials and synthetic records.
- Confirm server-side API routes still work with the test service role and that no service key is exposed to browser code.
- Check transaction rollback, concurrent updates and audit-history actor attribution where relevant.

### Stage C — candidate CRUD revokes
Only after Stage A and B pass, test the candidate removal of direct `anon`/`authenticated` CRUD privileges on Messenger tables. Confirm every intended workflow uses server routes and no external/legacy client depends on direct table access.

### Stage D — review and decision
- Compare before/after ACL, RLS and policy snapshots.
- Record exact passing/failing tests and any behavior changes.
- Prepare a separate production migration and rollback plan only after the user explicitly approves it.
- Production changes remain out of scope until that approval.

## 4. Current scope and safeguards

- No Supabase test project or paid branch is created or assumed.
- No production SQL, HTTP probe, grant, policy, schema, Auth setting, data or deployment is changed.
- No production credentials or customer data are to be copied into GitHub.
- A synthetic table/role-only test may validate basic PostgreSQL syntax, but must be labeled as a limited unit test, never as a full Supabase/PostgREST rehearsal.
- The existing Free-tier project remains unchanged. Do not upgrade or create paid infrastructure without explicit approval.

## 5. Next safe action

The next safe technical action is to assemble the sanitized schema/policy/trigger/RPC baseline from read-only catalog output, review it for secrets and personal data, and only then add a disposable PostgreSQL rehearsal workflow. Until that baseline is complete, keep the grant SQL as a proposal and do not execute it against production.
