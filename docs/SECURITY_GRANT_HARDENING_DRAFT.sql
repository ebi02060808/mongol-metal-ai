-- SECURITY GRANT HARDENING DRAFT — REVIEW ONLY
-- Date: 2026-12-04
-- Project: mongol-metal-ai (Supabase)
-- Branch: messenger-webhook-event-contracts
--
-- IMPORTANT:
--   DO NOT RUN THIS FILE AGAINST PRODUCTION.
--   This is a reviewed proposal only. No SQL in this file has been executed.
--   First apply to an isolated database with a schema/role snapshot, run the
--   verification queries and application smoke tests, then obtain explicit
--   approval before any production change.
--
-- Verified live facts (read-only catalog inspection):
--   * RLS is enabled on all nine current public application tables.
--   * anon currently has TRUNCATE on:
--       admin_users, messenger_order_items, messenger_order_photos,
--       messenger_sessions, orders
--   * authenticated currently has TRUNCATE on:
--       admin_users, company_settings, messenger_order_items,
--       messenger_order_photos, messenger_sessions, orders
--   * The frontend dashboard directly uses orders, finance_entries,
--       order_history, company_settings and admin_users.
--   * The frontend dashboard contains no direct .from() calls for
--       messenger_sessions, messenger_order_items or messenger_order_photos.
--   * Messenger API handlers use the server-side Supabase client. Do not
--       expose or change its service key.
--   * Existing payment RPC execute rights are server-only; leave them intact.
--   * A second ACL-level inspection confirmed the listed TRUNCATE grants
--     are direct grants made by postgres, not PUBLIC grants. The PostgREST
--     authenticator role is a member of anon/authenticated; no unexpected
--     membership chain was found for those API roles.
--   * company_settings currently has the authenticated TRUNCATE grant only;
--     the REVOKE for anon on that table is intentionally harmless/idempotent.
--
-- PHASE 1 — narrow, high-confidence privilege removal.
-- TRUNCATE is not filtered by RLS. Remove only the currently unnecessary
-- TRUNCATE rights. This does not change SELECT/INSERT/UPDATE/DELETE rights,
-- RLS policies, table contents, table ownership, sequences or RPC grants.
--
-- Apply only in an isolated test database first:
BEGIN;

REVOKE TRUNCATE ON TABLE
  public.admin_users,
  public.messenger_order_items,
  public.messenger_order_photos,
  public.messenger_sessions,
  public.orders,
  public.company_settings
FROM anon, authenticated;

-- Verification: all six must return false for both roles.
SELECT
  c.relname AS table_name,
  r.rolname AS role_name,
  has_table_privilege(r.rolname, c.oid, 'TRUNCATE') AS still_has_truncate
FROM pg_class AS c
JOIN pg_namespace AS n ON n.oid = c.relnamespace
CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(rolname)
WHERE n.nspname = 'public'
  AND c.relname IN (
    'admin_users',
    'company_settings',
    'messenger_order_items',
    'messenger_order_photos',
    'messenger_sessions',
    'orders'
  )
ORDER BY c.relname, r.rolname;

-- In an isolated test, COMMIT only after the verification query is clean
-- and the smoke tests below pass. Otherwise ROLLBACK.
-- COMMIT;
-- ROLLBACK;

-- PHASE 2 — separate review; NOT included as executable statements here.
--
-- anon has DELETE on public.orders and INSERT/UPDATE/DELETE on
-- public.messenger_sessions and public.messenger_order_items.
-- No anonymous browser workflow was found in the current dashboard source.
-- Before revoking these rights, verify there is no external client, legacy
-- mobile app, scheduled job or third-party integration relying on them.
--
-- authenticated has INSERT/UPDATE/DELETE on messenger_sessions and
-- messenger_order_items. The current dashboard has no direct calls to these
-- tables; Messenger server routes use the server-side client. Confirm this
-- against every deployed client/integration before considering revocation.
--
-- REFERENCES and TRIGGER grants also appear broader than runtime needs.
-- Review them separately after checking schema-owner/deployment workflows;
-- do not bundle them into Phase 1.
--
-- Do NOT change:
--   * authenticated access needed by the current dashboard to orders,
--     finance_entries, order_history, company_settings and admin_users;
--   * service_role access used by server API routes;
--   * server-only execute grants for receive_assigned_order_payment and
--     mark_order_unpaid_balance_paid;
--   * RLS policies or table ownership in this grant-only hardening step.
--
-- ISOLATED TEST CHECKLIST:
--   1. Snapshot current grants, policies, triggers and role memberships.
--   2. Apply Phase 1 in a disposable local/test database only.
--   3. Confirm the verification query returns false for every row.
--   4. Confirm anon cannot TRUNCATE the listed tables through SQL/API.
--   5. Confirm authenticated users still sign in and can perform intended
--      dashboard workflows: create/read/edit orders, finance entries,
--      read order history, and read/save company settings.
--   6. Confirm Messenger webhook, photo lookup and PDF routes still work
--      using server-side credentials in a test environment.
--   7. Confirm service_role RPC calls and existing payment flows still work.
--   8. Re-run RLS/policy/grant audit and the full application test suite.
--   9. Only after explicit approval, prepare a separately reviewed production
--      migration with a maintenance/rollback plan.
--

-- REHEARSAL ENVIRONMENT STATUS (2026-12-04):
--   The repository branch currently has no checked-in Supabase local config
--   or canonical database migration set from which the live project can be
--   faithfully recreated. Therefore an isolated PostgreSQL rehearsal has
--   NOT been run. A synthetic role/table-only test would validate basic SQL
--   syntax and ACL behavior, but would not validate the real Supabase RLS,
--   PostgREST exposure, application workflows or Messenger routes.
--   Do not treat such a synthetic test as production-equivalent.
--   No new Supabase project/branch has been created; no paid resource is
--   authorized. Before a meaningful rehearsal, create/recover a complete
--   schema-and-policy baseline in a disposable local/test database and run
--   the application/API tests against that environment.

-- SUPABASE ADVISOR SNAPSHOT (read-only, 2026-12-04):
--   SECURITY:
--     * WARN: leaked-password protection is disabled in Supabase Auth.
--       Enable through Auth password-security settings after reviewing
--       sign-in UX; this is a dashboard setting, not SQL.
--   PERFORMANCE:
--     * INFO: orders_assigned_to_fkey has no covering index. Verify exact
--       child columns and query patterns before proposing an index; none
--       was created.
--     * WARN: finance_entries has multiple permissive authenticated SELECT
--       policies. Review consolidation without changing employee/admin
--       visibility; no policy was modified.
--     * INFO: 12 indexes were reported unused in this advisor snapshot.
--       Do NOT drop them solely on this observation; usage may reset and
--       some indexes may support rare or constraint-related operations.
--   These are advisor findings, not proof of an exploit or incident.
--   No Auth setting, index, or policy was changed.

-- FOLLOW-UP VALIDATION (read-only, 2026-12-04):
--   * Supabase's current password-security documentation states that
--     leaked-password protection is available on Pro and above. The live
--     project is on Free, so do not promise this setting can be enabled
--     without a plan upgrade. No upgrade is recommended or authorized.
--   * orders_assigned_to_fkey is FOREIGN KEY (assigned_to) REFERENCES
--     auth.users(id) ON DELETE SET NULL. An existing index is
--     (user_id, assigned_to, created_at DESC); because assigned_to is not
--     the leading key, it is not a direct covering index for this FK.
--     Advisor's missing-index finding is therefore plausible. Before
--     creating an index on assigned_to, inspect query plans and write/
--     storage trade-offs in a test environment. No index was created.
--   * Current security issue scan reports the leaked-password warning;
--     no other warning-level security issue was returned by this scan.
--   No production settings, schema, grants, or data were changed.

-- FINANCE_ENTRIES RLS REVIEW (read-only, 2026-12-04):
--   * The admin policy is PERMISSIVE FOR ALL commands but only for rows
--     where user_id=auth.uid() and the caller has role='admin'. Its WITH
--     CHECK also constrains created_by to NULL or auth.uid().
--   * The employee policy is PERMISSIVE FOR SELECT only. It requires
--     entry_type='income', an employee row with can_receive_payments=true,
--     and a matching order owned by the same user_id and assigned_to the
--     caller.
--   * PostgreSQL combines permissive policies with OR. For SELECT, the
--     admin ALL policy and employee SELECT policy overlap syntactically,
--     but their role predicates are mutually exclusive when admin_users
--     has exactly one row per user. Verify that uniqueness before relying
--     on this assumption. Do not blindly merge or remove either policy:
--     doing so could expose admin rows to employees or hide assigned-order
--     income from employees.
--   * No RLS policy or grant was changed. Next verification: inspect
--     admin_users uniqueness constraints/indexes and test representative
--     admin/employee identities in an isolated database.

-- LIMITATION:
--   The live catalog grants do not alone prove an unauthenticated HTTP exploit.
--   This proposal removes an unnecessary database privilege; it is not a
--   claim that an active attack or successful data deletion has occurred.


-- ADMIN_USERS UNIQUENESS + FINANCE/ORDERS ACCESS FOLLOW-UP (read-only, 2026-12-04):
--   * public.admin_users has PRIMARY KEY (user_id), plus foreign keys from
--     user_id and owner_user_id to auth.users(id) ON DELETE CASCADE.
--     The role CHECK permits only 'admin' or 'employee'. The primary key
--     guarantees one admin_users row per user_id, so the admin and employee
--     role predicates in the two finance_entries SELECT policies are
--     mutually exclusive for a given authenticated user.
--   * finance_entries grants SELECT/INSERT/UPDATE/DELETE to authenticated;
--     RLS remains the row-level boundary. No anon table privilege was found
--     for finance_entries. service_role has the server-side table privileges.
--   * orders has SELECT granted to anon and authenticated, but the relevant
--     row policies shown in pg_policies are scoped to authenticated. The
--     authenticated SELECT policy limits rows to the user's company and
--     permits admin, can_view_all_orders, or assigned_to=auth.uid().
--   * The employee finance_entries policy's EXISTS lookup into orders
--     correlates order id, finance user_id and assigned_to=auth.uid().
--     The employee's assigned-order case is compatible with the orders
--     SELECT policy. This is a catalog/policy review, not an end-to-end
--     authenticated PostgREST test; validate using representative identities
--     in an isolated database before changing either policy.
--   * anon has DELETE, SELECT and TRUNCATE grants on orders in the live ACL.
--     RLS policies shown for orders apply to authenticated, not anon; the
--     TRUNCATE grant remains the higher-priority hardening concern because
--     TRUNCATE bypasses row-level policies. Do not infer a confirmed HTTP
--     exploit from grants alone; test PostgREST exposure separately.
--   * No grants, policies, rows, schema, Auth settings or production data
--     were changed during this follow-up.


-- ANON / POSTGREST EXPOSURE REVIEW FOR ORDERS (read-only, 2026-12-04):
--   * anon and authenticated both have USAGE on public. The anon role is
--     neither SUPERUSER nor BYPASSRLS; authenticated is also neither.
--     service_role has BYPASSRLS, as expected for trusted server operations.
--   * public.orders has RLS enabled and FORCE ROW LEVEL SECURITY disabled.
--     Its four listed policies all target {authenticated}; there is no
--     policy targeting anon or PUBLIC. Thus the current anon SELECT and
--     DELETE table grants do not, by themselves, grant anon visible/deletable
--     rows through normal RLS-enforced queries.
--   * anon's TRUNCATE grant is different: PostgreSQL TRUNCATE is not subject
--     to row-level security. However, the catalog inspection does not prove
--     that PostgREST exposes a TRUNCATE operation (the standard table REST
--     interface exposes row operations, not arbitrary SQL commands). Do not
--     claim an anonymous REST table-wipe exploit from this grant alone.
--   * The authenticator role is a member of anon/authenticated/service_role
--     so PostgREST can switch to request roles; this is normal Supabase role
--     architecture, not an unexpected escalation. No evidence from these
--     catalog queries shows an anon request can assume service_role.
--   * Practical conclusion: anon SELECT/DELETE are currently blocked by the
--     absence of anon RLS policies, but the underlying grants are unnecessary
--     and should be removed after isolated testing. TRUNCATE remains a
--     high-priority least-privilege cleanup even though no exposed REST path
--     to invoke it has been established. A live anonymous HTTP probe with
--     the publishable/anon key was not performed.
--   * No HTTP requests, SQL writes, privilege changes, policy changes or
--     production data changes were made.
