# Frontend Supabase Access Audit

Branch: `multi-company-foundation`  
File reviewed: `dashboard.html`  
Scope: static review of direct browser-side Supabase calls and authenticated API calls. No code, database, permissions, or deployment changed.

## Executive summary

The dashboard uses the Supabase publishable key in the browser. This is expected for a browser client, provided database grants and RLS policies are correct. The browser's role checks and `currentOwnerUserId` filters improve the UI and query precision, but they are not security boundaries: users can modify requests from browser developer tools. RLS and server-side API authorization must independently enforce every read and write.

The current dashboard is tightly coupled to one legacy owner model. It resolves `currentOwnerUserId = admin.owner_user_id || session.user.id` and uses `user_id` filters throughout orders/history. For multi-company support, all tenant-owned reads and writes must be selected by a server-validated active company membership and protected by company-scoped RLS. Never trust a `company_id` or owner ID supplied by the browser.

## Direct database access inventory

| Area | Browser operations | Current guard / scope | Required multi-company change |
|---|---|---|---|
| Login / member profile | `admin_users.select` | Auth session, lookup by authenticated `session.user.id`; role copied into UI state | Keep identity lookup; resolve active company membership from trusted database rows; UI role is display-only |
| Orders | Insert, select, update, delete | Uses `currentOwnerUserId` filters for most operations; UI admin/employee checks | Add company_id and RLS policies; server/database must validate create/edit/delete capability and company membership |
| Order history | Select by order_id + legacy owner user_id | Browser filters by `currentOwnerUserId` | Add company_id and policies; verify parent order belongs to same company |
| Finance entries | Select, insert, update payment status, delete | Several paths filter by `session.user.id`; order income reads use `currentOwnerUserId`; UI hides finance from employees | Standardize on company_id; finance read/write capabilities enforced by RLS and server; validate linked order belongs to same company |
| Company settings | Select/upsert by `session.user.id`; UI admin-only | RLS is relied on for actual protection | Re-key settings to company_id; require company.settings.manage capability in RLS/server |
| Staff | API calls to `/api/manage-staff` | Browser sends bearer token; API performs legacy owner checks | Move API to company membership/capability checks; never rely on hidden staff UI |
| Status/payment/progress | API calls to status/payment/work endpoints | Browser sends bearer token; API performs server-side legacy checks | Use company-aware API authorization and company-scoped RPCs; keep current workflow invariants |
| Messenger photo metadata | API call to photo-status endpoint | Browser sends bearer token and order IDs | API must resolve company membership and verify every order/photo relationship |
| Admin monitor | API call to `/api/admin-monitor` | Browser sends bearer token; API checks legacy admin role | Separate platform operator from company admin; report scope limited to selected company |
| Quote PDF | API call to `/api/send-quote-pdf` | Browser sends bearer token; API checks create permission | API must use company-specific Page connection and validate recipient/order in that company |

## Specific findings

### High priority: finance owner mismatch

- `loadFinance()` reads `finance_entries` using `user_id = session.user.id`, while it reads orders using `currentOwnerUserId`.
- Finance entry create, mark-paid and delete paths also use the authenticated user's ID directly.
- Other order-linked income reads use `currentOwnerUserId`.
- This can create inconsistent visibility for legacy employee/admin-owner arrangements and will not map cleanly to companies with multiple users.
- Do not simply replace all filters with a browser-provided owner ID. The migration target should be company_id backed by active membership and RLS.

### High priority: browser-side role checks are not authorization

The dashboard hides finance, staff, settings, edit and delete controls based on `currentUserRole`. These checks are useful UX, but a user can call Supabase endpoints directly. RLS must deny unauthorized operations even if the UI is bypassed. API endpoints must repeat capability checks server-side.

### High priority: direct order mutations

The browser directly inserts orders, edits order fields and deletes orders. Each operation depends on RLS for actual access control. Before multi-company launch, define explicit policies for:
- select orders within active company and permitted visibility scope;
- insert only when the user has `orders.create`;
- update only when the user has the relevant `orders.update` capability and the row remains in the same company;
- delete only under an explicit capability, preferably with an audit/retention strategy.

### High priority: finance linked-record integrity

Finance entry insert accepts a browser-supplied `order_id` and `user_id`. RLS/policies or a trusted server function must verify that the referenced order belongs to the same company and that the actor can create that finance entry. A company-scoped foreign-key relationship or transactional RPC is preferable to trusting client-supplied identifiers.

### Medium priority: company settings are user-keyed

`company_settings` is selected and upserted by the authenticated user's ID. In a multi-user company, settings should belong to the company, not an individual administrator. The database must enforce one settings record per company and restrict updates to company administrators with the settings capability.

### Positive existing patterns

- The dashboard uses a publishable key, not a service-role secret.
- Most order, customer, history and detail queries include a legacy owner filter.
- Sensitive workflow changes such as payments, work progress and status transitions are routed through authenticated API handlers rather than being entirely implemented in browser code.
- Company settings and finance controls are hidden from employee UI, while database RLS remains the actual required protection.
- Authenticated API requests use the current Supabase access token.

## Migration checklist

1. Introduce a trusted active-company membership resolver; do not treat UI state or request body as authority.
2. Add company_id to orders, order_history, finance_entries, company_settings and Messenger-related records; backfill Mongol Metal rows to the original company without changing historical IDs or amounts.
3. Design and test RLS policies for every direct browser operation, including SELECT/INSERT/UPDATE/DELETE and parent-child consistency.
4. Change dashboard queries to use the selected company context, while relying on RLS to enforce access.
5. Move finance writes and sensitive order mutations to capability-checked API/RPC operations where transactional validation is needed.
6. Keep the browser publishable key; never expose the Supabase secret/service-role key in dashboard HTML or client JavaScript.
7. Add cross-company negative tests for direct REST/Data API calls, not only UI tests.
8. Test admin, employee, suspended membership, multi-company user, and unauthenticated sessions on desktop and mobile browsers.

## Review limitations

- Static source review only; no live Data API requests or RLS bypass tests were performed.
- The audit does not independently verify the current SQL policies, grants, triggers, RPCs, or Storage policies.
- Existing RLS being enabled does not by itself prove policies are correct. Grants and policies must be reviewed together.
- No production changes or migrations were applied.
