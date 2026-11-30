# API route multi-company migration order

## Purpose and safety boundary

This plan turns the read-only API audit into an incremental implementation sequence. It is based on the current source in branch `multi-company-foundation`.

**No API source, production database, RLS policy, secret, Messenger configuration, or deployment is changed by this plan.** Every implementation step requires its own review and synthetic tests. Production rollout requires explicit approval.

## 1. Current source facts confirmed

| Route | Current source pattern | Multi-company blocker |
|---|---|---|
| `api/manage-staff.js` | Shared `requireMember` reads `admin_users.role, owner_user_id`; staff list filters by `owner_user_id` | No company membership/capability context; staff target and assignment must be scoped to selected company |
| `api/receive-order-payment.js` | Auth user lookup; requires legacy `can_receive_payments`; invokes `receive_assigned_order_payment` RPC | RPC and route rely on legacy owner/assignment model; company context is not passed |
| `api/update-work-progress.js` | Auth user lookup; reads three legacy work permission booleans | Needs explicit company-scoped order lookup and work-type capability |
| `api/update-order-status.js` | Auth user lookup; legacy owner/role/permission checks; uses global `PAGE_ACCESS_TOKEN` | High-risk workflow and finance side effects; global Messenger token must be removed before multi-company messaging |
| `api/get-order-photos.js` | Auth lookup; legacy owner/assignment check; signs private photo URLs | Must prove company → order → session/photo → exact storage object relationship before signing |
| `api/send-quote-pdf.js` | Auth + legacy owner/permission; phone-based Messenger session matching; global Page token | Phone-only routing and global token can cross tenants |
| `api/webhook.js` | Global `PAGE_ACCESS_TOKEN`; first global admin lookup for incoming order owner | Critical: no receiving Page ID → company routing in the current handler; POST signature verification must be added |

This is a source inspection, not proof of runtime exploitability or live RLS behavior.

## 2. Recommended implementation order

### Stage 0 — shared authorization contract (no production wiring)

1. Finalize capability names and legacy mapping with the business owner.
2. Keep `lib/company-access.js` pure: it must accept authenticated user ID plus trusted database membership rows only.
3. Add a server-only helper that obtains the bearer token, validates it with Supabase Auth, fetches active memberships, requires explicit company selection for multi-company users, and returns a trusted context.
4. The helper must never trust request body values for `user_id`, `role`, `company_id`, owner ID, or capabilities.
5. Add tests for missing token, invalid token, no membership, suspended membership, multiple memberships, capability denial and mismatched user identity.

**Gate:** helper tests pass; no route imports the helper until its contract is reviewed.

### Stage 1 — read-only route first: staff list

Start with `api/manage-staff.js` read/list action, not create/update/delete.

- Resolve the company from trusted active membership.
- Require `staff.view`.
- Filter staff by company membership, not by caller-supplied owner ID.
- Do not return staff from another company, even if their IDs are guessed.
- Keep create/update/delete disabled for this first slice until target-user membership validation is implemented and tested.

**Gate:** Company A cannot list Company B staff; no permission escalation; current Mongol Metal staff list regression test passes.

### Stage 2 — low-side-effect reads: order photo status and photo access

Handle `api/get-order-photo-statuses.js` and `api/get-order-photos.js` only after company/order/file relationships are represented.

- Require order/photo view capability.
- Load the order by both ID and trusted company ID.
- Verify employee assignment or explicit all-orders capability.
- Verify every photo belongs to the same company and parent order.
- Use a server-derived storage path; never accept an arbitrary caller-supplied path.
- Create signed URL only after all checks pass; keep buckets private.

**Gate:** cross-company order ID, photo ID, session ID and storage path all fail closed.

### Stage 3 — work status and staff mutation

- Migrate `api/update-work-progress.js` to work-specific capabilities and company-scoped order lookup.
- Preserve current allowed status values and workflow semantics.
- Then enable staff create/update/assignment actions in `api/manage-staff.js`.
- Validate the target employee is an active member of the same company before assignment or permission change.
- Log actor, company, target and outcome.

**Gate:** existing production/assembly/installation flows pass regression tests; cross-company target IDs are rejected.

### Stage 4 — order status and payments (high risk)

Treat `api/update-order-status.js` and `api/receive-order-payment.js` as a coordinated, separately reviewed stage.

- Preserve current confirmation, production, completion and no-rollback rules.
- Derive order/company/owner from trusted database records, not request body.
- Require capability for the exact transition or payment action.
- Payment RPC must atomically validate actor membership, company, assignment, order status, amount and outstanding balance.
- Prevent duplicate payment submissions/retries.
- Do not change existing finance calculations or history behavior without dedicated regression coverage.
- Remove global Messenger token usage from status notifications before enabling multi-company notifications.

**Gate:** all existing Mongol Metal payment, advance, balance, completion and history tests pass, plus cross-company negative tests.

### Stage 5 — quote PDF and Messenger webhook (critical integration)

Do not enable multi-company Messenger until both are company-aware.

For `api/send-quote-pdf.js`:
- Require explicit quote/order and Messenger-send capabilities.
- Resolve the Messenger conversation by company + connected Page + sender/session, not phone number alone.
- Use the company-specific Page token stored server-side.
- Validate PDF content type and size; verify order/company before storage and sending.

For `api/webhook.js`:
- Verify Meta `X-Hub-Signature-256` against the raw request body and app secret before processing POST events.
- Resolve `entry.id` to exactly one active company Page integration.
- Reject unknown, inactive or ambiguous Page IDs.
- Use only that Page integration's server-side token and company settings.
- Write new orders under the resolved company; remove first-global-admin fallback.
- Add duplicate event/idempotency protection and audit outcome without logging secrets.

**Gate:** signed valid event routes to the correct synthetic company; invalid signature, unknown Page, duplicate mapping and duplicate event fail safely.

### Stage 6 — admin monitor and final hardening

- Scope `api/admin-monitor.js` to company and report capability.
- Distinguish platform operator from company administrator.
- Review every service-role query and RPC call for explicit company scope.
- Add real isolated-environment tests for RLS, RPC, Storage and webhook integration.
- Complete regression suite before production release.

## 3. Cross-cutting rules for every route

1. Authenticate with Supabase Auth; never trust decoded client claims alone.
2. Fetch active membership from trusted database state.
3. Require explicit company selection if the user has multiple active memberships.
4. Resolve capability from membership data, not the request body or hidden UI.
5. Scope the parent record by both record ID and trusted company ID.
6. Validate child records (finance, history, photos, Messenger sessions, files) against the same company and parent.
7. Treat service-role clients as privileged: RLS does not protect a route that bypasses it.
8. Return non-disclosing 404/403 for cross-company identifiers.
9. Keep audit logs free of access tokens, Page tokens, secrets and unnecessary personal data.
10. Preserve existing Mongol Metal behavior with explicit regression tests.

## 4. Explicit non-goals

- Do not create a paid Supabase branch/project or new paid infrastructure.
- Do not change production schema, RLS, grants, RPCs, triggers, Auth settings, storage buckets or data as part of this plan.
- Do not deploy or connect real customer Facebook Pages during synthetic testing.
- Do not rewrite the app from scratch or discard existing Mongol Metal orders, payments, history, settings or files.

## 5. Next safest implementation slice

After review, the safest first code slice is a shared authorization helper with isolated unit tests, followed by the read-only staff-list action. Do not start with payment or webhook changes: they have financial and cross-tenant messaging impact.
