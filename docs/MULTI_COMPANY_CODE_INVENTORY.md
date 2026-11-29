# Multi-company code inventory (read-only review)

Branch: `multi-company-foundation`
Review date: 2026-11-30
Scope: source-code inspection only. No database queries, migrations, production data changes, or runtime code changes were made for this review.

## Current ownership and authorization model

- Existing API routes commonly authenticate a Supabase user, read their `admin_users` row, derive `ownerUserId = member.owner_user_id || user.id`, and filter business records by `user_id = ownerUserId`.
- Employee membership and permissions are stored in `admin_users`; examples include order visibility, order creation, work-progress updates, editing, confirmation, payment receipt, and order closure.
- `manage-staff.js` checks that assigned employees belong to the same legacy owner and checks order ownership before assignment.
- `update-order-status.js`, `update-work-progress.js`, `admin-monitor.js`, and photo APIs use the legacy owner/user scoping pattern.
- This is useful legacy isolation for the existing single-company product, but it is not yet an explicit multi-company membership model.

## Messenger integration

- `api/webhook.js` uses one environment variable, `PAGE_ACCESS_TOKEN`, for Graph API sends and contains metal-business-specific product/pricing and order conversation logic.
- The webhook writes and reads `messenger_sessions`, `messenger_order_items`, `messenger_order_photos`, and `orders`.
- During order creation it resolves an admin user and uses that user's ID as the legacy `orders.user_id` owner.
- `api/send-quote-pdf.js` also uses the single `PAGE_ACCESS_TOKEN` and legacy owner scoping.
- Therefore, supporting many Facebook Pages requires routing incoming webhook events by the receiving Page ID, loading that company's Page configuration/token securely on the server, and applying that company's company scope to every related record. The current single-token configuration must not be reused as a multi-company design.

## Other API areas reviewed

- `api/get-order-photos.js` and `api/get-order-photo-statuses.js`: resolve the user's legacy owner and scope orders; photo/session records are then looked up through the order's Messenger number.
- `api/admin-monitor.js`: scopes orders and history by legacy owner and resolves the owner/staff directory.
- `api/receive-order-payment.js`: authenticates the employee, checks payment permission, then calls `receive_assigned_order_payment` RPC. The database function must be reviewed separately before any multi-company migration.
- `api/update-work-progress.js`: checks the employee's work-type permission and scopes the target order by legacy owner.

## Main migration/design requirements

1. Introduce explicit companies and company memberships without removing the legacy owner relationship until a verified migration is complete.
2. Define one authoritative company scope for each request; never trust a client-supplied `company_id` without checking membership and role on the server.
3. Add and backfill company ownership for all company data: orders, history, finance entries, staff/memberships, Messenger sessions/items/photos, settings, monitor reads, and storage objects/paths.
4. Update every API route and every database function/RPC to enforce the same company scope. Review RLS policies and service-role usage; service-role APIs must enforce authorization themselves.
5. Add Page-to-company integration mapping and securely stored per-company Page credentials. Route webhook events by Page ID; do not rely on a global Page token.
6. Keep current Mongol Metal workflows, IDs, finance calculations, PDFs, and Messenger behavior compatible throughout migration.
7. Before any database change: create a separate development database, backup, migration rehearsal, cross-company isolation tests, and rollback plan. Do not run experimental migrations on production.

## Open review items

- Inspect all remaining API routes and database RPC/function definitions, especially payment and order-history triggers.
- Review storage bucket policies and object path ownership for quote PDFs and Messenger photos.
- Review frontend data queries and any direct Supabase access for legacy owner assumptions.
- Confirm whether every existing table has complete RLS coverage and whether any service-role route is missing an explicit authorization check.

## Review outcome

The current system has useful owner-scoped checks, but it is not ready for multiple companies merely by adding a company signup screen. Multi-company support requires a coordinated server/API, database/RLS/RPC, Messenger integration, storage, and frontend authorization design. No production changes are authorized or recommended at this stage.
