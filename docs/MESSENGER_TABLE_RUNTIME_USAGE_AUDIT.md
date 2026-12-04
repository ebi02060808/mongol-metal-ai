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
