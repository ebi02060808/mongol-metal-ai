# Legacy Permission to Company Capability Mapping

Date: 2026-11-30
Branch: `multi-company-foundation`
Status: READ-ONLY CODE REVIEW AND PROPOSED MAPPING. No runtime code or database changes.

## Why this mapping exists

The current Mongol Metal system uses `admin_users` role and boolean permission columns. Multi-company migration must preserve the exact effective permissions of each existing employee. Do not replace the legacy checks with broad role presets until every route and database function has been mapped and tested.

The mapping below is based on source review of `api/manage-staff.js`, `api/receive-order-payment.js`, `api/update-work-progress.js`, and `api/update-order-status.js`. It is a starting contract, not proof that every API route has been audited.

## Existing permission fields

| Legacy field | Proposed capability | Intended meaning |
|---|---|---|
| `can_view_all_orders` | `orders.read_all` | Employee can view all orders in their company; when false, order visibility remains limited to assigned orders where the route enforces assignment |
| `can_create_orders` | `orders.create` | Employee can create a new order |
| `can_edit_orders` | `orders.update` | Employee can edit an existing order where the route checks this permission |
| `can_confirm_orders` | `orders.confirm` | Employee can change permitted order statuses; status transitions still obey workflow constraints |
| `can_receive_payments` | `finance.receive_payment` | Employee can receive and record payments; confirmation/completion currently also requires this flag |
| `can_close_orders` | `orders.close` | Employee can close/complete an order subject to work-stage and payment validation |
| `can_update_production_status` | `production.update` | Employee can update production progress |
| `can_update_installation_status` | `assembly.update` | Employee can update assembly progress |
| `can_update_site_installation_status` | `installation.update` | Employee can update on-site installation progress |

## Existing role behavior

### `admin`
Reviewed routes commonly allow the admin role to perform administrative actions without requiring each employee boolean. The company model should translate this into an explicit company-admin capability set, but only for the same company's data. Do not equate platform administrator with company administrator.

### `employee`
Employees must retain the individual booleans above. Do not automatically grant finance, staff management, integration management, company settings, or export permissions just because the user is an employee.

### Staff management
The reviewed `manage-staff.js` endpoint allows only the legacy admin role to list/manage employees and assign orders. It checks that the target employee and order belong to the same legacy owner. Proposed future capabilities:
- `members.read`
- `members.update_permissions`
- `orders.assign`

These should remain admin-only unless a future company owner explicitly delegates them.

## Important combined checks to preserve

The current order-status route checks more than a single boolean:
- Employee must be assigned to the target order.
- Confirmation requires both `can_confirm_orders` and `can_receive_payments`.
- Completion requires both `can_close_orders` and `can_receive_payments`.
- Completed orders cannot be reopened by employees.
- Once the order has advanced into later work stages, earlier statuses cannot be restored by an employee.
- Admin-only unpaid-balance adjustment and marking a completed order's remaining balance as paid must remain restricted.

The payment API separately requires an employee role and `can_receive_payments === true`, then calls the privileged `receive_assigned_order_payment` RPC. The RPC and the second balance-payment RPC require their own database-level company/parent-order/actor authorization review.

## Proposed normalization rules

1. Keep the legacy boolean columns unchanged during the first migration.
2. Create a deterministic, tested translation from each boolean to its named capability.
3. Keep `can_view_all_orders` as a visibility scope, not a write permission.
4. Keep work-stage capabilities separate; production permission must not imply assembly or installation permission.
5. Keep payment receipt separate from finance report access. Receiving a payment does not automatically grant access to all company finance entries.
6. Keep order confirmation, completion, payment receipt, and unpaid-balance administration as distinct capabilities, while preserving current combined requirements.
7. Deny by default when a legacy field is null, missing, or not exactly true.
8. Compare every existing employee's old effective permission result with the new capability result before cutover.

## Additional capabilities not represented by legacy booleans

These require a separate owner decision and must default to denied for migrated employees:
- `finance.read`, `finance.create_expense`, `finance.manage_expenses`
- `members.read`, `members.invite`, `members.update_role`, `members.revoke`
- `company.profile.update`, `modules.manage`
- `integrations.read`, `integrations.manage`, `messenger.reply`
- `customers.export`, `reports.export`, `audit.read`
- `orders.delete`, `finance.delete`

## Unresolved audit items before implementation

- Finish inventory of every API route that reads/writes `orders`, `finance_entries`, `order_history`, `admin_users`, and Messenger tables.
- Inspect full database definitions and ACLs for `receive_assigned_order_payment`, `mark_order_unpaid_balance_paid`, `assign_new_order_to_creator`, and `capture_order_history`.
- Verify frontend visibility rules match server-side permission enforcement; UI hiding is not authorization.
- Verify any route using service credentials checks authenticated user, company membership, capability, and same-company parent record.
- Add regression tests for every old boolean and every combined status/payment rule.

## Explicit non-actions

No permission values were changed. No user, staff member, role, API route, database function, Supabase policy, or production record was modified. No deployment was performed.
