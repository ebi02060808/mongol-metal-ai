# Multi-company route source review — 2026-12-18

**Branch:** `company-foundation-isolated-rehearsal`  
**Review type:** static source inspection only  
**Production changes:** none  
**Decision:** NO-GO for multi-company onboarding until each route is migrated and tested.

## Scope and method

Inspected the current route source in this branch:
- `api/manage-staff.js`
- `api/admin-monitor.js`
- `api/get-order-photo-statuses.js`
- `api/get-order-photos.js`
- `api/receive-order-payment.js`
- `api/send-quote-pdf.js`
- `api/update-order-status.js`
- `api/update-work-progress.js`
- `api/webhook.js`

This is a source review, not a live runtime, database, Meta, or Storage verification. Findings describe code patterns observed in the inspected branch and are not claims about unseen database policies.

## Confirmed migration blockers

### 1. Legacy owner scope remains the application tenant boundary

Staff, monitor, order, finance, and work-progress routes resolve a legacy `owner_user_id` (or fall back to the authenticated user ID) and filter business records by legacy `user_id`. This is single-owner scoping, not a first-class company membership model.

Affected:
- `api/manage-staff.js`
- `api/admin-monitor.js`
- `api/update-work-progress.js`
- `api/update-order-status.js`
- `api/receive-order-payment.js`
- `api/send-quote-pdf.js`

Required fix: resolve the requested active company from a trusted membership lookup on the server; then scope every parent and child operation to that company and enforce capability checks. Do not derive company membership from client state or user metadata.

### 2. Messenger uses a global Page token

`api/webhook.js`, `api/send-quote-pdf.js`, and `api/update-order-status.js` reference `process.env.PAGE_ACCESS_TOKEN`. The current pattern does not select a Page credential from a verified company integration for each incoming event or outbound message.

Required fix: verify webhook signature, resolve the incoming Page ID to exactly one active company integration, and use only that integration's server-held credential for replies and notifications. Unknown, disabled, or ambiguous Page mappings must fail closed. Remove global-token fallback only after the company integration path is tested.

### 3. Quote PDF sending is owner-scoped and globally credentialed

`api/send-quote-pdf.js` authenticates a user and checks legacy staff permissions, queries orders by legacy owner ID, and sends through the global Page token.

Required fix: check active company membership and the quote/send capability; verify order, recipient conversation, PDF object path, and Page integration all belong to the same company before sending.

### 4. Payment paths need company-aware atomic authorization

`api/receive-order-payment.js` calls `receive_assigned_order_payment` with the authenticated actor ID. `api/update-order-status.js` calls `mark_order_unpaid_balance_paid` with legacy owner and actor IDs.

These are useful atomic RPC boundaries, but source inspection alone does not prove the deployed function definitions, grants, RLS interaction, or company validation. The legacy completion path also contains multiple separate finance/order/history operations.

Required fix: in a disposable schema, inspect and test each RPC definition and grants. Add trusted company membership, company/order consistency, capability and amount/balance checks inside the transaction. Keep the current payment implementation unchanged until concurrency, replay, cross-tenant and rollback tests pass.

### 5. Admin monitor and staff directory need company-scoped membership

The monitor reads orders, order history, finance, and staff through legacy owner filters. The staff route lists and mutates staff based on `admin_users.owner_user_id`.

Required fix: same-company active membership for actor and target staff; explicit capabilities for staff listing, role/permission changes, assignment, and reporting. A staff user belonging to another company must never appear as an eligible assignment target.

### 6. Work-progress route uses legacy role/permission flags

`api/update-work-progress.js` checks legacy role and boolean permission columns, then reads and updates an order using legacy owner scope.

Required fix: company-scoped order resolution plus capability checks tied to an active company membership. Preserve the existing workflow transition rules and regression tests.

### 7. Photo routes are not yet a complete company/Page boundary

Existing photo hardening checks sender consistency between order, Messenger session and photo records. This does not establish immutable Page identity or prove that the private Storage object path belongs to the same company.

Required fix: resolve company → Page integration → session → order → photo → exact private object path; authorize the full chain before generating any signed URL. Unknown or inconsistent links must fail closed.

## Recommended implementation sequence

1. Do not start with write endpoints. Build and test a read-only company membership resolver against a restored disposable copy of the actual schema.
2. Migrate read-only staff list and monitor reads, retaining old routes until regression tests pass.
3. Migrate photo status/read authorization and test private Storage object ownership.
4. Migrate work-progress and staff mutation/assignment with cross-company negative tests.
5. Migrate quote send and webhook Page routing only after company integration credential storage and Page identity tests exist.
6. Migrate payment RPCs and order completion last, with atomicity, concurrency, replay, and financial reconciliation tests.
7. Keep browser access and direct Supabase queries behind verified company selection and RLS. Never treat a UI company selector as authorization.

## Required evidence before any production cutover

- Complete actual schema snapshot and successful restore to a separate disposable database.
- Reviewed grants, RLS policies, RPC definitions, triggers, Storage buckets and policies.
- Dry-run row and Storage ownership reconciliation with matched, unmatched, ambiguous and orphan counts.
- Before/after order counts, order-status totals, finance totals and staff permission matrix.
- A/B tests for read, insert, update, delete, list, export, signed URLs, staff assignment, Messenger routing and payment.
- Rollback plan and a separately approved migration window.

## Explicit non-actions

No production database was queried or changed by this source review. No SQL was executed against Supabase. No API route was changed or cut over. No Meta request, Page token, QPay/payment transaction, deployment, or production onboarding was performed.
