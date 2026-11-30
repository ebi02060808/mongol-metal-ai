# Company API and authorization implementation plan

Branch: `multi-company-foundation`
Date: 2026-11-30
Status: IMPLEMENTATION PLAN ONLY — no runtime code or Supabase changes.

## 1. Goal

Define a safe, incremental server-side API layer for the multi-company platform. The first release must support company onboarding and membership invitations without changing the live Mongol Metal order, finance, Messenger, or staff workflows.

## 2. Non-negotiable security rules

- Every protected API authenticates the bearer token with Supabase Auth before reading or writing business data.
- Every company-scoped request resolves membership on the server. A request's `company_id` is a selector, never proof of authorization.
- Every action checks both membership status and an explicit permission.
- Company status and membership status are checked on every sensitive request.
- The service-role/secret key stays server-side only.
- Never authorize from `user_metadata`, request-body role values, or client-side UI visibility.
- Do not use a global fallback owner/company when company context is absent.
- Return minimal data; do not leak whether another company's user, invitation, order, or customer exists.
- Validate request method, content type, body size, field lengths, UUIDs, email format, and allowed enum values.
- Apply rate limits to signup, invitation creation/acceptance, password-related flows, and integration authorization.
- Write audit events for company creation/activation/suspension, invitation actions, membership/role changes, integration changes, ownership transfer, and sensitive finance administration.

## 3. Shared server authorization helper

Proposed server-only helper responsibilities (final filename/module depends on the existing project structure):

1. Read bearer token from the Authorization header.
2. Call Supabase Auth `getUser(token)`; reject invalid/expired sessions.
3. Read requested company ID from a validated route/body/header field.
4. Query `company_members` for `user_id = authenticated user`, `company_id = requested company`, and active membership.
5. Query/verify company status is `active` for normal operations; allow pending-company actions only in the narrow onboarding endpoints.
6. Return a trusted context object: authenticated user ID, company ID, company role, and normalized permissions.
7. Provide a separate permission assertion for the requested action.

The helper must not accept a caller-provided owner ID as trusted context. It must not infer access from a matching email address.

## 4. Proposed endpoint boundaries

These are logical API contracts, not existing routes.

| Endpoint | Purpose | Authorization |
|---|---|---|
| `POST /api/company-onboarding` | Submit company signup request | Public rate-limited signup; no client-assigned role |
| `POST /api/company-onboarding/verify` | Complete verified owner setup | Authenticated user + one-time server-validated onboarding proof |
| `GET /api/my-companies` | List caller's active/pending memberships | Authenticated user; return only own memberships |
| `POST /api/company-invitations` | Invite a member | Active owner/admin with invite permission |
| `GET /api/company-invitations/preview` | Validate invite before acceptance | Single-use token; minimal response |
| `POST /api/company-invitations/accept` | Accept invitation | Authenticated matching email + valid unexpired invite |
| `POST /api/company-members/update` | Change role/permissions/status | Owner or explicitly authorized admin; never self-elevate |
| `POST /api/company-members/remove` | Revoke membership | Owner/admin under policy; protect last owner |
| `POST /api/company/active` | Set active company in UI/session preference | Authenticated active membership; server revalidates on every subsequent request |

Avoid building all endpoints in one deployment. Implement and verify one vertical slice at a time.

## 5. Signup design details

- Public request contains company display name, business category, owner display name, contact details, email, and password.
- Server validates allowed business categories and normalizes values.
- Supabase Auth handles credentials; never store passwords in application tables or logs.
- If email confirmation is enabled, do not grant an active owner membership before verification.
- Company creation and first owner membership must be atomic or recoverable through a server-controlled pending state.
- Duplicate submissions must be idempotent or return a safe generic result.
- Signup must not accept `role`, `owner_user_id`, `permissions`, `company_id`, `subscription_status`, or `is_verified` as trusted client fields.
- New companies start as `pending`; activation is an explicit server-side transition after verification and required checks.

## 6. Invitation design details

- Generate a cryptographically random, high-entropy token on the server.
- Store only a hash of the token; return/send the raw token once through the chosen delivery channel.
- Bind token to one company, one normalized email, one role, a constrained permission set, expiry, and inviter.
- Use single-use consumption and prevent race conditions when two requests attempt acceptance.
- Re-check inviter's permission at acceptance if the invitation policy requires continuing authority.
- Prevent removing or demoting the last active company owner.
- Revoke all active sessions or require re-authentication for especially sensitive ownership changes where supported.
- Do not include raw tokens in logs, analytics, error messages, or audit payloads.

## 7. Permission model

Use named capabilities, not role-name checks scattered throughout endpoints. Initial capability vocabulary:

- `company.profile.read`, `company.profile.update`
- `members.read`, `members.invite`, `members.update_role`, `members.revoke`
- `modules.read`, `modules.manage`
- `integrations.read`, `integrations.manage`
- `orders.read_all`, `orders.read_assigned`, `orders.create`, `orders.update`, `orders.confirm`
- `production.update`, `assembly.update`, `installation.update`
- `finance.read`, `finance.create`, `finance.update`, `finance.close_order`, `finance.manage_settings`
- `customers.read`, `customers.update`
- `reports.read`, `audit.read`

Role templates supply default capabilities, while owner/admin may delegate only within policy. Existing employee booleans (for example `can_create_orders`, `can_receive_payments`, and production/installation flags) must map exactly to equivalent capabilities during migration. Do not silently broaden an employee's access.

## 8. Database/RLS implementation sequence

Before any SQL is applied, confirm the final schema against current Supabase documentation and inspect current policies/functions in the target environment.

1. Finalize `companies`, `company_members`, `company_invitations`, and permission representation.
2. Add constraints and indexes: unique membership per company/user; unique token hash; expiry/status indexes; valid status/role checks.
3. Define a minimal, non-recursive membership lookup strategy for RLS. Avoid policies that recursively query the same protected table without a carefully reviewed helper.
4. Enable RLS on every exposed table and add explicit policies for each operation.
5. Use both `USING` and `WITH CHECK` for updates so a member cannot move a row into another company.
6. Keep private storage buckets private; signed URL generation must validate membership and ownership of the target object.
7. Review all SECURITY DEFINER functions, trigger functions, views, and grants. Do not introduce SECURITY DEFINER as a shortcut around RLS.
8. Run Supabase security advisors and targeted cross-company tests before any production cutover.

Do not rely on UI filtering or a company ID in local storage as data isolation.

## 9. Incremental delivery order

### Slice A — Read-only membership resolution
- Add a server-only membership resolver and tests using a temporary/test environment.
- No production table writes or UI changes.
- Verify unauthorized and suspended memberships are rejected.

### Slice B — Company signup request
- Add a pending onboarding request flow.
- Verify email and duplicate handling.
- Do not activate companies until atomic owner membership creation is verified.

### Slice C — Owner activation
- Complete verified signup to create company + owner membership.
- Add audit trail and recovery for partial failures.
- Test that users cannot assign themselves owner of an existing company.

### Slice D — Invitations and permissions
- Add invitation create/preview/accept/revoke.
- Add role/capability administration with last-owner protections.
- Test multiple memberships and company switching.

### Slice E — First-company migration
- Map existing Mongol Metal owner and employee to the new company.
- Compare legacy and new permissions.
- Keep old model available until all regression gates pass.

### Slice F — Module activation and integrations
- Add company module configuration.
- Route Messenger webhooks by the receiving Facebook Page ID to the correct company integration.
- Remove dependence on a single global Page access token only after secure per-company credential storage and webhook verification are ready.

## 10. Minimum cross-company security test matrix

Create two test companies A and B and users:
- A-owner, A-employee, B-owner, shared-user (member of both), outsider.

Verify:
- A-owner cannot read or mutate B records.
- A-employee can only perform assigned A capabilities.
- B-owner cannot read or mutate A records.
- Shared-user can access A and B only when explicitly selecting a valid membership, with permissions evaluated separately for each.
- Outsider cannot enumerate company names, members, invitations, orders, or files.
- Forged `company_id`, `owner_user_id`, role, and permission values do not grant access.
- Suspended company/member is denied immediately at the server layer.
- Storage signed URLs cannot be issued for another company's files.
- Webhook events for one Page cannot be routed to another company's integration.
- Existing Metal workflows remain unchanged through migration and rollback.

## 11. Open decisions before implementation

- Whether company signup requires manual platform approval, or verified email plus automated checks is sufficient.
- Which email delivery provider will send staff invitations; do not add a paid service without explicit approval.
- Whether a user may be owner of multiple companies from the first release.
- The exact permission storage shape (normalized capability rows vs constrained JSON) after query/RLS review.
- The safe ownership-transfer and company-closure procedures.
- Whether the first implementation is limited to company onboarding or includes invitations in the same release.

## 12. Explicit non-actions

No code, Auth configuration, database schema, RLS policy, function, storage setting, production data, or deployment was changed while preparing this plan.
