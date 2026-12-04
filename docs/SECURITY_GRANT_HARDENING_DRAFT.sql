-- SECURITY GRANT HARDENING DRAFT — REVIEW ONLY
-- Date: 2026-12-04
-- Project: mongol-metal-ai (Supabase)
-- Branch: messenger-webhook-event-contracts
--
-- IMPORTANT:
--   DO NOT RUN THIS FILE AGAINST PRODUCTION.
--   No SQL in this file has been executed. All proposals require an isolated
--   rehearsal and explicit approval before any production change.
--
-- CURRENT VERIFIED FACTS:
--   * RLS is enabled on all nine public application tables.
--   * Current Messenger API routes access messenger_sessions,
--     messenger_order_items and messenger_order_photos through server-side
--     Supabase calls. dashboard.html contains no direct references to these
--     tables and no direct .from() calls to them.
--   * RLS policies on the three Messenger tables authorize authenticated
--     admins based on a matching admin_users row. No anon/PUBLIC policies.
--   * admin_users has an authenticated own-row SELECT policy; no anon policy.
--   * anon has SELECT/INSERT/UPDATE/DELETE on messenger_order_items and
--     messenger_sessions; authenticated has the same CRUD grants. The
--     current checked-in dashboard does not use these table grants.
--   * messenger_order_photos has no anon/authenticated CRUD grants in the
--     inspected ACL, but both roles have TRUNCATE, MAINTAIN, REFERENCES and
--     TRIGGER. admin_users also has TRUNCATE/MAINTAIN/REFERENCES/TRIGGER
--     for anon and authenticated; authenticated additionally has SELECT.
--   * anon has SELECT/DELETE/TRUNCATE on orders; its listed RLS policies
--     target authenticated only. No anon HTTP probe was performed.
--   * authenticated TRUNCATE exists on company_settings, admin_users,
--     messenger_order_items, messenger_order_photos, messenger_sessions,
--     orders. anon TRUNCATE exists on admin_users, Messenger tables and orders.
--   * Existing payment RPC execute rights are server-only. Do not weaken.
--   * service_role is used by server routes. Never expose its key or revoke
--     its required privileges without route-by-route review.
--
-- PHASE 1 — HIGH-CONFIDENCE TRUNCATE PRIVILEGE CLEANUP
-- TRUNCATE bypasses RLS. Test this in an isolated environment first.
BEGIN;

REVOKE TRUNCATE ON TABLE
  public.admin_users,
  public.messenger_order_items,
  public.messenger_order_photos,
  public.messenger_sessions,
  public.orders,
  public.company_settings
FROM anon, authenticated;

-- Verify every row below returns false.
SELECT
  c.relname AS table_name,
  r.rolname AS role_name,
  has_table_privilege(r.rolname, c.oid, 'TRUNCATE') AS still_has_truncate
FROM pg_class AS c
JOIN pg_namespace AS n ON n.oid = c.relnamespace
CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(rolname)
WHERE n.nspname = 'public'
  AND c.relname IN (
    'admin_users', 'company_settings', 'messenger_order_items',
    'messenger_order_photos', 'messenger_sessions', 'orders'
  )
ORDER BY c.relname, r.rolname;

-- In isolated test only: COMMIT after verification and smoke tests pass.
-- Otherwise ROLLBACK.
-- COMMIT;
-- ROLLBACK;

-- PHASE 2 — CANDIDATE CRUD PRIVILEGE CLEANUP (NOT APPROVED / NOT EXECUTED)
-- Repository inspection found no dashboard direct calls to Messenger tables.
-- Current Messenger API handlers use service-side credentials. The following
-- is a candidate only; first verify there are no external/legacy clients,
-- scripts, integrations, or authenticated admin workflows relying on direct
-- PostgREST access. Test API routes and workflows after revoking.
--
-- Candidate: remove anon and authenticated direct CRUD from Messenger tables.
-- RLS policies may remain for future use; server routes continue via
-- service_role. Confirm that service-side operations work in isolated tests.
--
-- REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLE
--   public.messenger_sessions,
--   public.messenger_order_items,
--   public.messenger_order_photos
-- FROM anon, authenticated;
--
-- Note: this would remove authenticated direct reads/writes for admins too.
-- Only do this if all intended access is confirmed to go through server APIs.

-- PHASE 3 — OTHER ANON PRIVILEGES (SEPARATE REVIEW)
-- anon currently has SELECT and DELETE on orders. Current orders policies
-- target authenticated, not anon, so these grants alone do not provide anon
-- row access through normal RLS-enforced queries. Consider revoking them
-- after checking all anonymous client use and confirming no policy depends on
-- anon. Do not infer a confirmed REST exploit from catalog grants alone.
--
-- REVOKE SELECT, DELETE ON TABLE public.orders FROM anon;
--
-- REFERENCES, TRIGGER and MAINTAIN grants appear on several tables. Review
-- each privilege against schema maintenance, deployment and extension
-- workflows. Do not revoke them blindly or bundle them into Phase 1.

-- DO NOT CHANGE:
--   * authenticated dashboard access to orders, finance_entries,
--     order_history, company_settings and admin_users;
--   * service_role access required by server API routes;
--   * server-only execute grants for payment RPCs;
--   * RLS policies, table ownership, sequences, Auth settings or data in
--     this grant-only hardening exercise.

-- ISOLATED TEST REQUIREMENTS:
--   1. Recreate the live schema, constraints, indexes, triggers, policies,
--      grants and role memberships in a disposable local/test database.
--   2. Snapshot ACLs/policies before changes.
--   3. Apply Phase 1; verify TRUNCATE is false for both roles on all six
--      tables. Verify SQL permission denial for both roles.
--   4. Confirm sign-in, order create/read/edit, finance, order history,
--      company settings and staff workflows still behave as expected.
--   5. Confirm webhook, photo lookup, photo statuses, PDF send and Messenger
--      session/order-item writes still work through server-side API.
--   6. Only then test Phase 2 candidate CRUD revokes and re-run all workflows.
--   7. Test anon PostgREST row reads/writes separately using a disposable
--      dataset and publishable key. Do not probe production without explicit
--      authorization.
--   8. Re-run RLS/ACL audits and full application tests.
--   9. Prepare a separate production migration only after explicit approval,
--      with rollback plan and maintenance window.
--
-- REHEARSAL LIMITATION:
--   No canonical complete Supabase migration/schema baseline is currently
--   available in the repository. A faithful isolated rehearsal has not been
--   run. No Supabase test project/branch has been created and no paid resource
--   is authorized. A synthetic role/table-only test is not production-equivalent.
--
-- OTHER READ-ONLY FINDINGS:
--   * Supabase Advisor: leaked-password protection disabled; feature is
--     available on Pro and above, while this project is Free. No upgrade
--     recommended or authorized.
--   * orders_assigned_to_fkey references auth.users(id) with ON DELETE SET
--     NULL. Existing (user_id, assigned_to, created_at DESC) index does not
--     lead with assigned_to; inspect query plans before adding an index.
--   * finance_entries admin ALL policy and employee SELECT policy have
--     mutually exclusive role checks because admin_users.user_id is a PK.
--   * orders anon SELECT/DELETE grants do not bypass RLS; no anon orders
--     policy was found. TRUNCATE is not RLS-filtered, but no PostgREST
--     TRUNCATE endpoint was established.
--
-- NON-ACTIONS:
--   No HTTP probes, SQL writes, grants, policies, schema, Auth settings,
--   deployments or production data were changed during this audit.
