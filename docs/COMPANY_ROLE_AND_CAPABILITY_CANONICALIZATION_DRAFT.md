# Company Roles and Capability Keys — Canonicalization Draft

**Status:** design and contract-test alignment only. No production Auth, database, RLS, permission rows, or application access changed.

## 1. One membership table name

Use **`public.company_members`** as the canonical membership table name everywhere.

Its existing draft contract is:
- `id`, `company_id`, `user_id`
- `role`
- `status`
- `permissions jsonb` (object of explicitly enabled capability keys)
- unique `(company_id, user_id)`

Do not create a second table named `company_memberships`. Server helper `lib/server-company-access.js` already queries `company_members`.

## 2. Company roles and platform roles are separate

Company membership role values:
- `owner` — verified legal/business owner for this company; ownership transfer and company closure are owner-only unless a separately approved workflow says otherwise.
- `company_admin` — company-level administrator; cannot become a platform administrator by virtue of this role.
- `manager` — only delegated operational areas.
- `accountant` — finance scope only, as explicitly granted.
- `employee` — only individually granted capabilities.
- `viewer` — optional future read-only role.

`platform_admin` is not a `company_members.role` value. Keep platform administration in a separate platform-level authorization mechanism. Platform administration does not imply default access to customer orders, finance, Messenger conversations, or private files.

### Legacy compatibility

- Legacy `admin_users.role = 'admin'` maps to `company_admin` by default, never to `platform_admin`.
- Legacy `admin_users.role = 'employee'` maps to `employee`.
- The pure legacy adapter deliberately does not infer `owner` from the word `admin`. Owner assignment requires a separately reviewed, unique mapping from the legacy self-owned `owner_user_id` record to the first company.
- The existing `admin_users` table and current login/staff approval flow remain unchanged during the compatibility phase.
- A role name alone must not grant new permissions during migration. Compare effective access route-by-route before cutover.

## 3. Canonical capability key format

Use lowercase dotted keys everywhere: `domain.action` or `domain.action_scope`. Do not introduce underscore aliases.

| Legacy field | Canonical capability |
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

Additional capabilities are separate grants and default to denied for migrated employees:
- `orders.assign`, `orders.delete`
- `finance.read`, `finance.manage_expenses`, `finance.export`
- `members.read`, `members.invite`, `members.update_permissions`
- `messenger.read`, `messenger.reply`, `messenger.integration.manage`
- `modules.manage`, `company.settings.manage`
- `reports.export`, `audit.read`

The Messenger action contract now uses `messenger.read`, `orders.create`, and `orders.update`, matching the canonical dotted format.

## 4. Permission evaluation rules

1. Authenticate with Supabase Auth `getUser(token)`; never use user-editable `user_metadata` as authorization.
2. Load `company_members` from trusted server-side storage using the authenticated user ID.
3. Require membership status active and company status active.
4. Resolve the selected company only from that user's active membership rows.
5. Check the exact action capability. Read access does not imply update, payment, export, integration management, or staff administration.
6. Missing, null, malformed, unknown, or non-boolean permission values are denied.
7. A capability key in JSONB must be exactly `true`; truthy strings/numbers do not grant access.
8. Role presets must not silently broaden migrated employee permissions. If company_admin defaults are introduced, they must be explicit, versioned, reviewed against every API route, and tested against legacy admin behavior.
9. Combined legacy checks remain combined. In particular, order confirmation/completion may require both the relevant order capability and `finance.receive_payment`; preserve the current route-specific rules.
10. RLS policies and server APIs must use the same capability semantics. Service-role APIs must still validate the authenticated actor and company because service-role access bypasses RLS.

## 5. Current implementation alignment

- `lib/server-company-access.js` reads `company_members` and maps its `permissions` object to the pure authorization resolver.
- `lib/legacy-permission-adapter.js` maps legacy admin to `company_admin`, employee to `employee`, and maps only legacy boolean `true` values to dotted capabilities.
- `lib/messenger-company-action.js` now checks dotted Messenger/order capability keys.
- These helpers remain dormant contract code until the proposed schema is approved and separately deployed in an isolated environment.
- The legacy adapter's empty permission set for a legacy admin is fail-closed. Do not treat it as a complete admin permission preset; finish the route audit and define a reviewed company_admin capability set before enabling the adapter.

## 6. Required tests before cutover

- Legacy admin maps to `company_admin`, never `platform_admin`.
- Only the separately reconciled company owner receives `owner`.
- Employee permission mapping is exact and does not broaden.
- Dotted capability keys work consistently across company access and Messenger action contracts.
- Underscore aliases are not silently accepted as equivalent.
- Unknown capabilities and malformed values fail closed.
- Confirmation/completion combined checks match legacy behavior.
- A user cannot modify their own role/permissions or move a membership to another company.
- Company A membership cannot authorize Company B records.
- Existing Mongol Metal login, staff approval, orders, finance, payment, PDF and Messenger regressions pass.

## 7. Explicit non-actions

No production roles, memberships, permission JSON, grants, RLS policies, or records were changed. No schema migration was run and no deployment was made.
