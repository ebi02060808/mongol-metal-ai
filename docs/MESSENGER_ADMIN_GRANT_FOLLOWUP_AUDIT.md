# Messenger and Admin Table Grant Follow-up

Date: 2026-12-04  
Project: mongol-metal-ai (Supabase)  
Branch: messenger-webhook-event-contracts

## Scope

Read-only inspection of live PostgreSQL catalogs for `admin_users`, `messenger_order_items`, `messenger_order_photos`, and `messenger_sessions`. No HTTP probes, SQL writes, schema changes, privilege changes, policy changes, or production data changes were performed.

## Verified findings

- RLS is enabled on all four tables. FORCE ROW LEVEL SECURITY is disabled.
- The only listed policies are scoped to `authenticated`; none targets `anon` or `PUBLIC`.
- `admin_users` has a SELECT policy restricted to `user_id = auth.uid()`.
- Each Messenger table has one PERMISSIVE `FOR ALL` policy for authenticated users, requiring an `admin_users` row with the same `user_id = auth.uid()` and `role = 'admin'`. The same condition is used for both USING and WITH CHECK.
- `anon` and `authenticated` have direct TRUNCATE grants on all three Messenger tables and on `admin_users`. TRUNCATE is not filtered by RLS.
- `anon` also has SELECT/INSERT/UPDATE/DELETE on `messenger_order_items` and `messenger_sessions`. No matching anon policy exists, so these grants alone do not make rows accessible through normal RLS-enforced queries.
- `messenger_order_photos` has no anon CRUD grant in the inspected results, but anon has REFERENCES, TRIGGER, and TRUNCATE.
- `authenticated` has SELECT/INSERT/UPDATE/DELETE on `messenger_order_items` and `messenger_sessions`; it has TRUNCATE on all three Messenger tables and `admin_users`. The Messenger CRUD policies are admin-only.
- `admin_users` authenticated has SELECT and TRUNCATE, plus REFERENCES and TRIGGER. The authenticated SELECT policy restricts rows to the caller's own user_id.
- `service_role` has the server-side privileges used by the application. Do not expose its key or revoke needed server access without route-by-route review.

## Practical interpretation

The RLS policies do not authorize anonymous row access for these tables. The extra anon CRUD grants on Messenger items/sessions are nevertheless unnecessary under the current architecture and should be reviewed for least privilege. The TRUNCATE grants are a separate concern because RLS does not protect against TRUNCATE. Catalog inspection does not prove PostgREST exposes a TRUNCATE operation or that an unauthenticated HTTP exploit exists; no such claim is made.

Earlier static review of `dashboard.html` found no direct browser `.from()` access to `messenger_sessions`, `messenger_order_items`, or `messenger_order_photos`. Messenger API handlers use the server-side Supabase client. This makes the broad client-role grants look unnecessary, but external/legacy clients and integrations still need to be ruled out before revoking CRUD grants.

## Recommended sequence

1. In a disposable environment with a faithful schema, roles, policies, and app configuration, first test the existing Messenger webhook, photo lookup, PDF send, and admin workflows.
2. Test removal of TRUNCATE grants for `anon` and `authenticated` on `admin_users`, `messenger_order_items`, `messenger_order_photos`, `messenger_sessions`, `orders`, and `company_settings`, then verify intended workflows.
3. Separately test revoking anon CRUD from `messenger_order_items` and `messenger_sessions`, and authenticated CRUD from Messenger tables if no authenticated direct-client workflow depends on them.
4. Review REFERENCES/TRIGGER grants separately; do not bundle them into the first change.
5. Only prepare a production migration after isolated tests and explicit approval.

## Limitations and non-actions

- No live anonymous or authenticated PostgREST HTTP probe was performed.
- No attempt was made to access or mutate real Messenger/customer rows.
- No SQL statements that change data, grants, policies, or schema were executed.
- No Supabase test project/branch was created; no paid infrastructure was used.
- Existing production state is unchanged.
