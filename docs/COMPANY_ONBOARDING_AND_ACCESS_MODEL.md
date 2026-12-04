# Company onboarding and access-control model

Branch: `multi-company-foundation`
Date: 2026-11-30
Status: DESIGN ONLY — no application code or Supabase schema changed.

## 1. Existing behavior found in the code

- `register.html` is an employee self-registration page. It creates a Supabase Auth user and stores name, phone, and position in user metadata. It does not create an `admin_users` row; an existing system admin later grants the employee access.
- `index.html` signs users in with email/password and redirects to `dashboard.html`.
- `dashboard.html` checks the current session and reads `admin_users` for role, legacy owner, and employee permissions.
- Current app roles are `admin` and `employee`, scoped by legacy `owner_user_id`.
- Several server APIs also use the legacy `admin_users` + `owner_user_id` model.

These behaviors are relied on by the current Mongol Metal business. Do not repurpose or remove them during the first multi-company foundation step.

## 2. Separate entry points

Keep the existing employee registration page and add a separate company onboarding flow in a later implementation phase.

| Entry point | Intended user | Result |
|---|---|---|
| Existing `register.html` | Employee candidate for the current Metal company | Auth user created; existing admin approval process remains |
| Future `company-register.html` | New business owner | Auth user + pending company onboarding request; no elevated role from browser metadata |
| Future company invitation | Invited employee/manager/accountant | Auth user linked to a company only after server-side invitation validation |
| Existing `index.html` login | All approved users | Authenticated session, then resolve active company memberships |

The public company registration page must not allow a visitor to submit `role=platform_admin`, `owner`, `company_admin`, permissions, or an arbitrary `company_id` and have those values trusted.

## 3. Company owner onboarding lifecycle

1. Visitor submits company name, business type, owner name, contact details, email, and password.
2. Server validates fields, normalizes business type, applies rate limits, and creates the Auth account using the supported secure flow.
3. Company is created in `pending` status, or a pending onboarding request is created if email confirmation is required first.
4. Email ownership is confirmed according to the project's Auth configuration.
5. A server-controlled operation verifies the account and creates the first company membership as `owner` with `active` status.
6. AI recommends business modules based on the declared business type and supplied information.
7. Owner reviews and explicitly enables selected modules.
8. Owner completes company profile, products/services, pricing, and integration setup.
9. Company becomes `active` only after required checks are complete.

The exact atomicity strategy (database transaction/RPC or server-side orchestration) must be chosen after current Supabase docs and deployment constraints are checked. A partial signup must not leave an ownerless active company or grant an unverified account elevated privileges.

## 4. Employee invitation lifecycle

1. Company owner/company_admin enters employee email, name (optional until accepted), role, and a limited permission set.
2. Server authenticates the inviter and verifies active company membership plus permission to invite.
3. Server creates a single-use, expiring invitation bound to company ID, intended email, role, and permitted permissions.
4. Invitee signs in or creates an Auth account and verifies email as required.
5. Server validates invitation token, expiry, intended email, company status, and inviter authority.
6. Server creates/activates the membership. The browser cannot choose or upgrade the role.
7. Invitation is marked consumed; the event is audited.
8. Owner/admin may later change permissions, suspend membership, or revoke an unused invitation.

Invitations must be single-use, expire, and never expose raw secret tokens in logs or database-readable client responses.

## 5. Roles and permission boundaries

### Platform level
- `platform_admin`: platform operations and company lifecycle metadata. This role does not automatically grant access to customer orders, finance, private files, or Messenger conversations.
- Support access, if needed, must be a separate, time-bound, explicitly approved and audited grant.

### Company level
- `owner`: full control of their own company, membership, modules, integrations, and billing settings.
- `company_admin`: company administration delegated by owner; cannot transfer ownership or close the company unless explicitly granted.
- `manager`: selected operational modules and staff coordination.
- `accountant`: finance records and reports within the company; no implicit staff/integration administration.
- `employee`: only assigned modules and actions.
- Optional future `viewer`: read-only access to explicitly allowed modules.

Legacy `admin` and `employee` roles must be mapped to the first Metal company's new memberships without changing their current permission behavior. The legacy role should not be blindly copied into a global platform role.

## 6. Active company selection

A user may belong to multiple companies. The interface may let them choose a company, but the selected ID is only a request hint, not proof of access.

For every server request:
1. Validate the Supabase access token and resolve the authenticated user.
2. Resolve the requested company against that user's active `company_members` membership.
3. Verify company status, membership status, role, and action-specific permission.
4. Scope every read/write to the verified company.
5. Reject missing or ambiguous company context; never fall back to a global query.
6. Record sensitive actions in company audit logs.

For browser-direct table access, RLS must independently enforce the same membership boundary. A company selector must never bypass RLS.

## 7. Authorization data placement

- Do not use user-editable `user_metadata` fields for role, company ownership, permissions, or authorization decisions.
- Store authoritative roles and permissions in database membership records, with server-side checks and RLS.
- Do not treat a browser-supplied role, permission, owner ID, or company ID as authoritative.
- If app metadata/JWT claims are ever used as an optimization, account for token staleness and keep database authorization as the source of truth for sensitive operations.
- Never send Supabase service-role or secret keys to the browser.

## 8. Compatibility and migration rules

- Keep `register.html` as employee registration until a separately tested replacement is approved.
- Keep `admin_users` and existing permission columns during the transition.
- Add the new company onboarding pages/routes separately; do not rewrite the current login or dashboard at the same time as the database migration.
- For the initial Metal company, create memberships only from the verified existing owner/company_admin/employee mapping.
- Compare each legacy employee permission with its new membership permission before cutover.
- Preserve current login, order entry, staff management, payments, production progress, Messenger, and finance behavior.
- Provide a rollback path that leaves the legacy access model usable until the new model has passed all tests.

## 9. Required tests before implementation is accepted

### Company signup
- Duplicate email and duplicate company submissions are handled safely.
- Unverified email cannot gain active owner membership.
- Browser-supplied `role`, `owner_user_id`, `company_id`, or permission fields cannot create elevated access.
- Failed signup cannot leave an orphaned active company.
- Rate limiting and generic error messages prevent account enumeration.

### Invitations
- Expired, reused, revoked, wrong-email, and tampered invitations are rejected.
- A manager without invite permission cannot invite.
- A user cannot accept an invitation for another email.
- Invitees receive only the role/permissions authorized by the inviter.

### Multi-company users
- A user with A and B memberships can switch only between active memberships.
- A suspended membership cannot be selected.
- Removing A membership does not remove B membership.
- A user with no active membership cannot read company data.

### Legacy regression
- Current Metal owner can still log in and administer the company.
- Current employee retains exactly their existing allowed actions and denied actions.
- Existing employee registration does not create a company or grant owner role.
- Existing production workflows, payment permissions, reports, PDFs, and Messenger functions remain unchanged.

## 10. Explicit non-actions

This document is a design artifact only:
- no `company-register.html` page was created;
- no API endpoint was added;
- no Auth setting was changed;
- no role or membership was inserted;
- no Supabase table, policy, function, or trigger was changed;
- no production deployment was made.
