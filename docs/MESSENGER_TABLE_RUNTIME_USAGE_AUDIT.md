# Messenger Table Runtime Usage and ACL Detail

Date: 2026-12-04  
Repository branch: messenger-webhook-event-contracts  
Supabase project: mongol-metal-ai

## Source inspection

Read-only source inspection of the current branch found:

- `api/webhook.js` references `messenger_sessions`, `messenger_order_items`, and `messenger_order_photos` through server-side Supabase calls.
- `api/get-order-photos.js` and `api/get-order-photo-statuses.js` reference `messenger_sessions` and `messenger_order_photos`.
- `api/send-quote-pdf.js` references `messenger_sessions`.
- `dashboard.html` has no direct references to these three table names and no direct browser-side `.from()` calls to them.
- This confirms the current checked-in dashboard does not directly use the Messenger table grants. It does not rule out external clients, older deployed bundles, third-party integrations, or scripts outside this repository.

## Additional live ACL detail

A second read-only catalog query expanded table ACLs for `anon`, `authenticated`, and `service_role`:

- All four reviewed tables show `MAINTAIN`, `REFERENCES`, and `TRIGGER` privileges for both `anon` and `authenticated`.
- `admin_users`: anon has no SELECT/INSERT/UPDATE/DELETE in the ACL listing, but has MAINTAIN/REFERENCES/TRIGGER/TRUNCATE; authenticated has SELECT plus those extra privileges and TRUNCATE.
- `messenger_order_items` and `messenger_sessions`: anon and authenticated have SELECT/INSERT/UPDATE/DELETE plus MAINTAIN/REFERENCES/TRIGGER/TRUNCATE.
- `messenger_order_photos`: anon and authenticated have MAINTAIN/REFERENCES/TRIGGER/TRUNCATE, but no SELECT/INSERT/UPDATE/DELETE in the ACL listing.
- Service-role privileges remain required by server routes; do not change service-role grants or disclose its key.

The live RLS policies remain as documented in `MESSENGER_ADMIN_GRANT_FOLLOWUP_AUDIT.md`: RLS enabled; no anon/PUBLIC policies; admin-only authenticated Messenger table policy; own-row authenticated SELECT policy for admin_users.

## Interpretation and next gate

The current repository's Messenger database access is server-side, not dashboard-direct. This supports reviewing removal of unnecessary anon/authenticated table grants, but does not itself authorize a production change. The extra MAINTAIN/REFERENCES/TRIGGER privileges should be reviewed individually against deployment, maintenance, and migration workflows; do not revoke them blindly.

No HTTP probes, SQL writes, privilege changes, schema changes, policy changes, deployments, or production data changes were performed. No paid Supabase resources were created.


## Candidate Phase 2 rehearsal added

A disposable PostgreSQL 17 test now also rehearses revoking only `SELECT`, `INSERT`, `UPDATE`, and `DELETE` on the three Messenger tables from `anon` and `authenticated`, while asserting that `service_role` retains all four privileges and can still read the synthetic Messenger row.

- Test file: `tests/sql/privilege-rehearsal.sql`
- Workflow: `postgres-privilege-rehearsal` in `.github/workflows/multi-company-contract-tests.yml`
- This candidate Phase 2 is intentionally separate from the initial TRUNCATE-only proposal.
- Before any live change, confirm no other deployed frontend, external integration, scheduled job, or manual admin workflow uses authenticated direct Messenger table access. The checked-in dashboard and server routes alone are not exhaustive proof.
- The rehearsal intentionally demonstrates that after candidate Phase 2, even an authenticated admin cannot access Messenger tables directly; all access must go through trusted server APIs. This is acceptable only if that is the confirmed architecture.

This is a disposable synthetic test, not a Supabase integration test. No production SQL, grants, RLS policies, tokens, data, or deployment were changed.


## Rollback plan for any future Messenger grant change

No production change is approved by this document. If a separately reviewed change is ever made and a real application path fails:

1. Stop further permission changes and record the exact error, timestamp, affected endpoint, and role. Do not expose tokens or customer payloads in logs.
2. Verify whether the failing request uses the trusted server-side service key or a direct authenticated/anon PostgREST request. Do not broaden grants based on a generic 401/403 without identifying the actual role and table.
3. For a confirmed break caused only by Phase 2 CRUD revocation, the narrow rollback is to restore the previously observed CRUD grants on `messenger_sessions` and `messenger_order_items` to the affected role only. The live catalog showed no anon/authenticated CRUD grants on `messenger_order_photos`; do not add them speculatively.
4. Do not restore `TRUNCATE` as part of routine rollback. It is not needed for row-level Messenger runtime and is intentionally excluded.
5. Re-run the app's affected endpoint tests and the PostgreSQL privilege rehearsal. Record the resulting commit/run and leave unrelated grants, RLS policies, RPC grants, and service_role privileges untouched.
6. If the failure is in the server API using `service_role`, investigate server key configuration, route authorization, and API behavior instead of restoring client grants.

The synthetic SQL test now checks both the candidate Phase 2 restriction and a narrow CRUD rollback simulation. It explicitly verifies that rollback does not restore TRUNCATE. This is still a focused PostgreSQL rehearsal, not a live Supabase/PostgREST end-to-end test.
