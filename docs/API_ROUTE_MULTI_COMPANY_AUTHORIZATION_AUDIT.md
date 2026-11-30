# API route multi-company authorization audit

Date: 2026-11-30  
Branch: `messenger-webhook-event-contracts`  
Status: READ-ONLY CODE AUDIT + IMPLEMENTATION PLAN. No route code, production data, Supabase schema, or deployment was changed.

## Scope inspected

- `api/admin-monitor.js`
- `api/get-order-photo-statuses.js`
- `api/get-order-photos.js`
- `api/manage-staff.js`
- `api/receive-order-payment.js`
- `api/send-quote-pdf.js`
- `api/update-order-status.js`
- `api/update-work-progress.js`
- `api/webhook.js`

This is a source-code review, not a live penetration test. Findings describe the checked branch snapshot only.

## Current authorization pattern

Most authenticated business routes:
1. Read a Bearer token.
2. Verify it with Supabase Auth `getUser(token)`.
3. Read the caller's `admin_users` row.
4. Resolve the legacy tenant using `owner_user_id || user.id`.
5. Scope orders, finance, staff, or history by legacy `user_id = ownerUserId`.

This is the existing single-company compatibility boundary. The new `companies` / `company_members` schema does not exist in the live database, so these routes must not yet be switched to `createCompanyAccessContext`.

## Route-by-route findings

| Route | Current gate and scope | Future company capability | Additional rules to preserve |
|---|---|---|---|
| `admin-monitor.js` | Auth + legacy role exactly `admin`; orders/history/finance/staff scoped by owner ID | `monitor.read`; mark-read action needs `monitor.update_read_state` or equivalent | Company admin only; mark-read row must be scoped to the company/member, not globally by user alone |
| `get-order-photo-statuses.js` | Auth + admin/employee; order lookup scoped by owner; employee limited to assigned orders unless `can_view_all_orders` | `orders.read` plus assignment/read-all policy; Messenger photo metadata read | Session/photo lookup currently follows order number and session ID; future query must also scope Page connection and company |
| `get-order-photos.js` | Auth + admin/employee; order scoped by owner; employee assignment/read-all check; returns short-lived Storage signed URLs | `orders.read` + `messenger_photos.read` | Storage object must be checked against verified company/order/Page relationship before signing |
| `manage-staff.js` | Auth; most actions require legacy admin; actor-name lookup permits a member and scopes history + directory by owner | `staff.read`, `staff.manage`, `orders.assign`; actor-name lookup needs history-scoped read | Keep Auth Admin API calls server-only; prevent cross-company invitations, assignment, profile edits, and permission updates; platform admin is separate |
| `receive-order-payment.js` | Auth + employee only + `can_receive_payments === true`; delegates to RPC | `finance.receive_payment` | Preserve RPC's assigned-order check, company/order scope, amount/date validation, idempotency and atomic finance/order updates; inspect RPC before route migration |
| `send-quote-pdf.js` | Auth + admin or employee with `can_create_orders`; creates order and Storage PDF, sends Messenger attachment using global `PAGE_ACCESS_TOKEN` | `orders.create`, `messenger.send`, `quotes.create` | Resolve the correct company's Page connection/token; enforce requestId idempotency, input validation, private Storage path and compensation on failure |
| `update-order-status.js` | Auth + admin/employee; order scoped by owner; employees must be assigned and have combined permissions | Status-specific capabilities: `orders.confirm`, `finance.receive_payment`, `orders.close`; admin-only balance correction/payment action | Preserve stage order, no rollback, assigned employee, combined permission checks, duplicate payment prevention, balance math, RPC behavior and Messenger notification |
| `update-work-progress.js` | Auth + admin/employee; order scoped by owner; employee must be assigned and hold stage-specific boolean | `production.update`, `assembly.update`, `installation.update` | Preserve exact stage-specific permission, confirmed-order prerequisite, production-before-assembly-before-installation sequence, no rollback after next stage |
| `webhook.js` | Meta signature verification draft then legacy Messenger session/order processing; global Page token and legacy database flow remain | No human-user capability; trusted Page connection resolves company + Page token | Critical blocker: must route by verified Page ID to exactly one active company Page connection; never fall back to a global token or first company |

## Prioritized blockers

### P0 — resolve before multi-company route integration

1. **Webhook Page ownership and token selection.** The current webhook code still uses the single global `PAGE_ACCESS_TOKEN` and legacy records. The new Page-ID routing helper is not wired into the route. A webhook event must resolve to exactly one active Page connection, then use only that connection's company and token. Unknown, inactive, duplicate, or mismatched Page IDs must fail closed.
2. **Legacy owner-to-company mapping.** Every API route currently uses `owner_user_id`; this identifier is not a `companies.id`. Only a reviewed, unique server-side mapping may bridge them.
3. **Messenger photos and conversations.** Existing session/photo associations rely on legacy order number/session identifiers. The live schema audit found no company or Page-connection columns; do not assume those records are safely tenant-isolated in a future schema.
4. **RPC authorization.** Inspect and test `receive_assigned_order_payment` and `mark_order_unpaid_balance_paid` before migrating their callers. Route-level checks alone do not prove RPC safety.

### P1 — migrate carefully with route-specific parity tests

5. Staff management: split member listing, actor-name resolution, assignment, profile, invitation, and permission changes into explicit capabilities; retain company-admin-only restrictions.
6. Order status: use separate action policies for confirmation, payment receipt, completion, and admin-only correction. Do not collapse them into one generic `orders.update`.
7. Work progress: retain three distinct stage capabilities and workflow transition invariants.
8. Photo APIs: verify both order visibility and company/Page-scoped Storage object ownership before issuing signed URLs.
9. Admin monitor: scope the read marker and every event source to the resolved company.

### P2 — operational hardening

10. Replace global Messenger token configuration with encrypted Page-connection token storage and server-only retrieval.
11. Add structured audit events for company, actor, action, target record and outcome; never log access tokens, message contents, or signed URLs.
12. Add retry-safe/outbox processing for external Messenger sends and database mutations that must succeed together.

## Recommended implementation order

1. Read-only inspect the two RPC definitions and their triggers/policies.
2. Add pure action-policy contracts for each API action, with legacy compatibility fixtures.
3. Add mock route tests for authentication, owner mapping, role, capability, assignment, company mismatch, and failure handling.
4. Design a server-side legacy context resolver that fetches Auth identity + legacy row + trusted owner/company mapping; do not trust browser-supplied IDs or permissions.
5. Only after isolated schema approval, build company-scoped repository functions and route adapters.
6. Test PostgreSQL RLS, Storage, RPCs, and Meta webhook Page routing in an isolated test environment.
7. Compare old/new decisions against synthetic and anonymized fixtures; keep production on the legacy path until parity and rollback are approved.

## Explicit non-actions

- No production API route was modified or deployed.
- No Supabase table, RPC, trigger, RLS policy, or Storage policy was changed.
- No live Page token was read or changed.
- This audit does not certify tenant isolation or production readiness.
