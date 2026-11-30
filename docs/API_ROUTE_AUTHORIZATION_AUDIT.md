# API Route Authorization Audit

Branch: `multi-company-foundation`  
Scope: read-only review of the current API handlers. No runtime code, database, permissions, or deployment changed.

## Executive summary

The existing application has a useful legacy tenant boundary based on `admin_users.owner_user_id` and `orders.user_id`. Most authenticated routes verify the Supabase access token, resolve the user's legacy owner, and scope order queries to that owner. This is a migration starting point, not multi-company authorization: there is no consistent `company_id` membership resolver in these handlers, and several privileged service-role paths bypass database RLS.

The highest-risk multi-company blockers are:

1. Messenger webhook chooses the first global admin, uses one global `PAGE_ACCESS_TOKEN`, and writes incoming orders under that admin. It does not route by the receiving Facebook Page ID.
2. Messenger session/photo lookups are not consistently linked to a tenant/company. Photo routes can match sessions by order number without a company scope.
3. `send-quote-pdf` searches Messenger sessions by phone without an owner/company condition and sends through the global Page token.
4. Service-role API clients bypass RLS; each route must enforce company membership, capability, parent-record ownership, and storage path scope itself.
5. POST webhook handling shown in this review does not validate Meta's `X-Hub-Signature-256` signature before processing events.

## Route matrix

| Route | Authentication / role | Current scope and authorization | Multi-company work required |
|---|---|---|---|
| `api/manage-staff.js` | Supabase bearer token; admin/employee lookup; admin-only staff management | Resolves `owner_user_id || user.id`; scopes staff/order assignment to legacy owner; validates assigned employee is same owner | Resolve active company membership; use `staff.manage` and `orders.assign` capabilities; validate target employee belongs to selected company |
| `api/receive-order-payment.js` | Supabase bearer token; employee payment permission | Requires `can_receive_payments === true`; calls privileged payment RPC; RPC checks legacy employee/assignment/owner | Require `finance.receive_payment`; pass trusted company context to RPC; RPC must validate company, membership, assignment, order and payment atomically |
| `api/update-work-progress.js` | Supabase bearer token; member + work-type permission | Legacy owner-scoped order; checks employee assignment and work-specific boolean | Map to `production.update`, `assembly.update`, `installation.update`; enforce company-scoped order lookup before update |
| `api/update-order-status.js` | Supabase bearer token; role, assignment and transition checks | Legacy owner-scoped; preserves confirmation/completion combined checks; some admin-only financial adjustments; Messenger notification uses global token | Preserve existing transition rules; use explicit capabilities and company-scoped records; company Page token selected by order.company_id |
| `api/admin-monitor.js` | Supabase bearer token; admin only | Owner-scoped orders/history/finance/staff; writes monitor-read marker | Use `reports.read`/appropriate monitor capability; all reads and marker rows need company_id; platform-admin role must be distinct from company admin |
| `api/get-order-photo-statuses.js` | Supabase bearer token; admin/employee | Orders filtered by legacy owner; employee visibility limited to assigned/all-orders; session/photo joins use Messenger order number and session IDs | Add company_id to session/photo relation; avoid relying on order-number alone; verify each photo belongs to an order in the selected company |
| `api/get-order-photos.js` | Supabase bearer token; admin/employee | Verifies legacy-owner order and employee assignment before signing private storage URLs; session lookup by order number; photo rows by session IDs | Require `messenger.photos.read`; validate company and parent order for every photo; use storage path `company_id/order_id/...`; never trust a caller-supplied path |
| `api/send-quote-pdf.js` | Supabase bearer token; admin/employee; employee requires `can_create_orders` | Legacy-owner order lookup/insert and PDF storage; searches Messenger sessions by phone without owner/company filter; uses global Page token | Require quote/order create + Messenger send capabilities; scope session lookup to company and connected Page; route via company-specific secret Page token; validate PDF payload size/type |
| `api/webhook.js` | GET verifies shared webhook token; POST accepts page events | Uses global Page token; webhook event is not mapped to a company by `entry.id`; order creation selects first global admin and writes to that admin's owner; storage paths use owner ID | Verify Meta signature; resolve `entry.id` to one active company Page connection; use that company's token, settings, storage prefix and order owner; reject unknown Page IDs |

## Findings by priority

### Critical before multi-company Messenger launch

- **Global webhook tenant selection:** the webhook selects the first row with role `admin`. With multiple companies, incoming chats can be attached to the wrong company's account. Never use a global first-admin query as tenant resolution.
- **Global Page token:** `PAGE_ACCESS_TOKEN` is used in webhook and quote-PDF send paths. Replace with a server-only secret resolved from the verified receiving Page ID and active company integration.
- **Webhook signature:** POST event processing must verify Meta's HMAC signature against the raw request body and app secret before processing. The GET verify token alone does not authenticate POST deliveries.
- **Unscoped Messenger session lookup:** photo routes and quote-PDF routing use Messenger order numbers / phone matching without a reliable company discriminator. Add company identity to these relations and enforce it in every query.
- **Privileged client boundary:** service-role credentials bypass RLS. Keep them server-only and require explicit authorization + company scoping in each handler and RPC.

### High priority

- **Capability resolver consistency:** route handlers still use legacy booleans and role checks independently. Migrate through the existing pure resolver only after its inputs are fetched from authenticated database membership records. Do not accept role, company_id, or capabilities from request body as authority.
- **Storage isolation:** private buckets should remain private. Signed URLs should only be issued after validating company membership, parent order ownership and exact object association. Move to company/order-prefixed paths.
- **Admin distinction:** platform operator and company administrator are different trust domains. A company admin must not gain cross-company visibility.
- **Audit trail:** company_id and actor membership should be recorded for status changes, payment receipts, staff changes, Messenger actions and file access where appropriate.

### Existing safeguards worth preserving

- Bearer-token verification with Supabase Auth in authenticated routes.
- Legacy owner scoping on orders, finance, staff and order history.
- Employee assignment checks before viewing order photos or changing work progress.
- Payment permission check before invoking the payment RPC.
- Existing status-transition constraints and combined confirmation/completion permission checks.
- Private storage buckets and short-lived signed photo URLs.
- Input validation for order IDs, quote item counts, dimensions, quantities and prices.

## Required implementation sequence (not performed)

1. Add and test one company access resolver for all authenticated routes. Resolve active membership from the database; require explicit company selection when a user belongs to multiple companies.
2. Add `company_id` to tenant-owned tables and backfill the existing Mongol Metal rows to one company, preserving all existing IDs, payments, history, files and settings.
3. Add RLS policies for authenticated browser access. Treat RLS as defense in depth; service-role handlers still need explicit company authorization.
4. Update RPCs/triggers so company scope and actor authorization are enforced inside the database transaction.
5. Add company-scoped Messenger Page connection records, secret token storage, Page-ID webhook routing and signature verification.
6. Scope sessions, items, photos, PDF paths, and all related queries by company.
7. Migrate each API route to named capabilities and add negative cross-company tests before enabling real multi-company traffic.

## Review limitations

- This is a source-code review of the handlers listed above, not a live penetration test.
- It does not prove PostgreSQL RLS, RPC behavior, Meta webhook configuration, or Storage policies at runtime.
- It does not audit every browser-side query in `dashboard.html`; those direct Supabase calls need a separate inventory because RLS is their primary database boundary.
- No production changes or migrations were applied.
