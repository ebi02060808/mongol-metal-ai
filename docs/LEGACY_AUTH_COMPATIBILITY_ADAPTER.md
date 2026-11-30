# Legacy authorization compatibility adapter

Date: 2026-11-30  
Branch: `multi-company-foundation`  
Status: DESIGN + PURE ADAPTER TESTS ONLY. No API route wiring, database changes, or deployment.

## Decision

Use a temporary, server-only compatibility adapter to translate a trusted legacy `admin_users` row into the proposed company-membership shape. The adapter is intentionally pure: it does not authenticate, query Supabase, infer a company, or write data.

The authenticated user ID must come from `supabase.auth.getUser(token)`. The legacy row must be fetched server-side and match that exact user ID. The `companyId` argument must come from a separately reviewed, trusted legacy-owner-to-company mapping. Never derive it from `req.body`, query parameters, headers, or a caller-supplied `owner_user_id`.

## Role translation

| Legacy `admin_users.role` | Proposed membership role | Rule |
|---|---|---|
| `admin` | `company_admin` | Company-level administrator only; never platform administrator |
| `employee` | `employee` | Keep individual legacy permission booleans |
| Anything else / missing | Deny | No implicit role promotion |

A legacy admin's current admin-only behavior must remain enforced by explicit company-admin role checks in each migrated route. Do not create a `platform_admin` role from a legacy `admin` row. Do not assume every future capability (for example platform billing, global company management, or cross-company reporting) belongs to a company admin.

## Canonical employee capability mapping

Only the literal boolean value `true` grants a mapped capability. Missing, null, false, strings, and numeric values deny.

| Legacy boolean | Canonical capability |
|---|---|
| `can_view_all_orders` | `orders.read_all` |
| `can_create_orders` | `orders.create` |
| `can_edit_orders` | `orders.update` |
| `can_confirm_orders` | `orders.confirm` |
| `can_receive_payments` | `finance.receive_payment` |
| `can_close_orders` | `orders.close` |
| `can_update_production_status` | `production.update` |
| `can_update_installation_status` | `assembly.update` |
| `can_update_site_installation_status` | `installation.update` |

Canonical spelling is fixed here. Existing test fixtures that use alternatives such as `payments.receive` must be updated to this vocabulary before the adapter is wired into the server resolver.

## Keep combined business rules

A capability is not a replacement for the complete route policy. Preserve these combinations from the legacy behavior:
- Order confirmation: `orders.confirm` AND `finance.receive_payment`, plus the existing status-transition rules.
- Order completion: `orders.close` AND `finance.receive_payment`, plus existing work-stage and payment validation.
- Payment receipt: `finance.receive_payment` AND same-company order scope AND the existing employee assignment rule.
- Work-stage updates: require only the capability for the specific stage; production does not imply assembly or installation.
- `orders.read_all` changes read scope only; it never grants edit, payment, or status-change rights.
- Completed-order reopening, rollback prevention, unpaid-balance administration, and admin-only actions remain separately enforced.

## Capabilities not inferable from legacy booleans

For employees, default to denied until an owner explicitly grants and tests them:
- `finance.read`, expense create/manage, finance export
- staff/member listing, invitation, permission editing, revocation
- company profile, modules, subscription/billing
- Page/Messenger integration management and sending
- customer/report export, audit access
- order/finance deletion

For company admins, retain only the company-scoped admin actions already present in the current application. Build an explicit per-route admin policy; do not use this adapter as a blanket grant for future platform features.

## Compatibility contract

1. Authenticate the request with Supabase Auth first.
2. Fetch the legacy `admin_users` row using the authenticated user ID.
3. Resolve the legacy owner's company using a reviewed database mapping, not user input.
4. Call `mapLegacyAdminUserToCompanyMembership` with those trusted values.
5. Pass the resulting membership into the company access resolver only in the compatibility phase.
6. Keep the legacy path active as the source of truth until a reviewed migration and parity check are complete.
7. If a legacy row is missing, duplicated, disabled, or cannot be mapped to exactly one company, fail closed; do not silently create a membership or fall back to the first company.
8. Do not write the derived membership into `company_members` during request handling. Backfill is a separate reviewed migration.
9. Keep platform operator identity separate from company membership and company-admin role.
10. Remove the adapter only after all legacy routes, database functions, RLS policies, and data reconciliation are migrated and verified.

## Known compatibility gaps to resolve before route wiring

- `lib/server-company-access.js` currently queries only proposed `company_members` and `companies`; it does not yet support this legacy adapter.
- `admin_users.owner_user_id` is a legacy tenant/owner key, not automatically a `companies.id`. A one-to-one mapping must be established and duplicate/missing owner mappings reported before use.
- Current API route checks are not all audited end-to-end. Route-specific role bypasses and combined permission conditions must be captured before implementation.
- Database RPCs and SECURITY DEFINER functions need independent actor/company checks; translating a permission in JavaScript does not secure an RPC.
- RLS and Storage remain based on legacy policies. A JavaScript adapter does not provide database isolation.
- The proposed resolver and adapter vocabulary must be aligned; tests should assert exact capability names.

## Test scope

`tests/legacy-permission-adapter.test.js` uses synthetic rows and verifies identity matching, trusted company mapping, role separation, exact-true boolean semantics, and every legacy field mapping. These tests do not validate live Supabase Auth, RLS, RPC, Storage, or production data.

## Explicit non-actions

No production API routes were modified or wired. No Supabase table, policy, grant, RPC, trigger, Auth setting, storage bucket, or record was changed. No deployment was performed.
