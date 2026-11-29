# Multi-company security review: database, frontend, storage

Branch: `multi-company-foundation`
Review date: 2026-11-30
Mode: read-only inspection. No SQL changes, data writes, policy changes, storage changes, or deployments.

## Findings

### 1. Row Level Security status

All nine current application tables in the `public` schema have RLS enabled:

- `admin_monitor_reads`
- `admin_users`
- `company_settings`
- `finance_entries`
- `messenger_order_items`
- `messenger_order_photos`
- `messenger_sessions`
- `order_history`
- `orders`

This is a good baseline. RLS being enabled does not by itself prove complete tenant isolation; each policy must be redesigned around verified company membership when the platform becomes multi-company.

### 2. Existing policy model

- `orders` and `order_history` use `user_id` plus the legacy `admin_users.owner_user_id` model, with employee assignment/visibility checks.
- `finance_entries` gives admins owner-scoped management and gives employees limited income visibility for assigned orders when they have payment permission.
- `company_settings` is currently admin-only and tied directly to the authenticated `user_id`.
- Messenger session/item/photo policies check that the current user has an `admin_users` row with role `admin`; these policies do not yet express a reusable company-membership model.
- `admin_monitor_reads` is restricted to `service_role`.

### 3. Frontend database access

`dashboard.html` creates a browser Supabase client using a publishable key (not a service-role key). It directly reads and writes several tables, including orders, order history, finance entries, company settings, and staff-related data.

This is acceptable only while the RLS policies remain the actual authorization boundary. In the multi-company version:
- the browser must never be trusted to supply its own company scope;
- every direct table operation must be protected by RLS that verifies membership in that company;
- any write that cannot safely be expressed through RLS should move behind a server API with explicit membership and permission checks;
- all existing `user_id/currentOwnerUserId` assumptions must be migrated carefully, not replaced with a client-selected company ID.

### 4. Database functions and triggers

- `receive_assigned_order_payment` is SECURITY INVOKER and its execute ACL is restricted to `service_role`. The current API authenticates the caller, checks employee payment permission, then invokes the RPC with the service client. The function itself trusts the supplied actor ID and checks the employee record, permission, assigned order, and legacy owner. In a multi-company design, the API and function must both validate company membership/scope; keep direct client execution unavailable.
- `mark_order_unpaid_balance_paid` is SECURITY INVOKER and also restricted to `service_role`. It scopes the order and finance rows by legacy owner ID. It must be upgraded with the same company scope when the data model changes.
- `assign_new_order_to_creator` and `capture_order_history` are SECURITY DEFINER trigger functions. Their execute ACL is limited to the database owner, not ordinary client roles. Their definitions and triggers must be reviewed and updated as part of any company ownership migration.
- No function or trigger was changed.

### 5. Storage

Two private buckets exist:
- `messenger-photos` — private, image-only, 10 MB limit.
- `quote-pdfs` — private, PDF-only, 5 MB limit.

RLS is enabled on `storage.objects`, but the current project has no explicit policies in the `storage` schema. Current server-side routes use privileged server credentials for storage-related operations. This means storage access should remain server-mediated unless a carefully scoped policy is designed. For multi-company use, file paths and signed URL creation must verify the owning company and related order; never make these buckets public as a shortcut.

### 6. Existing security advisor notice

The Supabase security advisor reports one warning: leaked-password protection is disabled. This is an existing Auth configuration notice, not a multi-company migration change. It should be reviewed separately by the project owner before enabling, because it changes authentication behavior for users.

## Required multi-company design controls

1. Introduce a canonical company membership model (for example, companies + company_memberships) with roles and permissions.
2. Derive the active company from a verified membership on the server; do not authorize based on a browser-provided company ID.
3. Add company ownership to every business-data table and related storage object path; migrate old rows to the existing Metal company using a reviewed mapping.
4. Rewrite RLS policies for every table, including finance, Messenger, history, settings, and monitor records.
5. Update all direct frontend Supabase reads/writes and every server API.
6. Update RPCs and trigger functions, keeping privileged execution tightly restricted.
7. Route each Messenger Page ID to exactly one authorized company configuration and its server-held token.
8. Add automated negative tests: a member of Company A must not read, change, enumerate, or download any Company B record or file.
9. Preserve existing order IDs, finance totals, reports, Messenger conversations, PDFs, and current staff permissions.
10. Do not apply any production schema or policy change until a separate development database is available, migration rehearsal succeeds, and backup/rollback steps are reviewed.

## Result

The current application has RLS enabled on every application table, uses a publishable key in the browser, and keeps its payment RPCs restricted to server-side execution. These are useful protections.

However, the existing authorization model is built around one legacy owner ID, not a company-membership model. Multi-company support therefore requires a coordinated migration across frontend queries, API routes, RLS policies, RPCs/triggers, Messenger routing, and private storage. No production change is recommended from this inspection alone.
