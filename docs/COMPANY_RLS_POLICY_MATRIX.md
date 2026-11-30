# Company RLS Policy Matrix — Review Draft

Date: 2026-11-30
Branch: `multi-company-foundation`
Status: DESIGN ONLY. This is a policy planning matrix, not executable SQL.

## Global rules

- The trusted tenant ID is resolved from the authenticated user's active database membership.
- A client-provided `company_id`, `user_id`, `owner_user_id`, role, or permission is never sufficient to authorize a request.
- Company status and membership status must both be active for normal business access.
- Each operation has its own capability. Read permission does not imply write, payment, export, staff administration, or integration management.
- Server endpoints using a secret/service key must repeat authentication, membership, capability, and parent-record checks because the service key bypasses RLS.
- UPDATE policies must constrain both the old row (`USING`) and the resulting row (`WITH CHECK`). Tenant reassignment is not an ordinary update.

## Table-by-table matrix

| Existing table | Tenant ownership source for migration | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|---|
| `orders` | Map legacy owner `user_id` to the first company; later use direct `company_id` | `orders.read_all` or assigned-order capability | `orders.create` | `orders.update` plus stage/assignment-specific capability | Default deny; archive/cancel instead |
| `order_history` | Derive through the parent order; verify legacy `user_id` agrees | Read only when parent order is visible | Server trigger/RPC only after validating parent and actor | Deny ordinary updates; history is append-only | Deny |
| `finance_entries` | Legacy owner `user_id`, then reconcile optional `order_id` against parent order | `finance.read` | `finance.create` or payment-specific capability | `finance.update`; preserve current calculation semantics | Default deny; use correction/reversal entries |
| `admin_users` | Legacy `owner_user_id` group maps to company membership | Own company staff admin view only | Keep existing staff-registration flow; do not let browser grant owner/admin | Owner/admin with `members.update_role`, with last-owner protection | `members.revoke`; preserve audit trail |
| `company_settings` | Existing owner `user_id` maps to first company | `company.profile.read` / settings read | Server-controlled company initialization | `company.profile.update` | Deny; disable/close company instead |
| `messenger_sessions` | Verify Page/session owner and legacy owner mapping | `messenger.read` | Verified webhook/server only | Server only; integration-specific checks | Deny or controlled retention workflow |
| `messenger_order_items` | Derive through session/order; confirm legacy owner consistency | `messenger.read` | Verified webhook/server only | Server only | Controlled retention workflow only |
| `messenger_order_photos` | Derive through session/order and verified storage object mapping | `messenger.read` plus parent-order visibility | Verified webhook/server only | Metadata-only controlled update | Controlled retention workflow only |
| `admin_monitor_reads` | Confirm whether it belongs to a company or an individual admin | Admin's own monitor state | Authenticated admin/server only | Own state only | Own state only |

## New foundation tables

| New table | Read policy | Write policy | Additional safeguards |
|---|---|---|---|
| `companies` | Members may read only companies they belong to; public signup must not expose the directory | Creation/activation is server-controlled | Protect status, owner transfer, closure, and platform support actions |
| `company_members` | A user may read their own membership rows; company admins get narrowly scoped member listing | Invitations/acceptance and role changes are server-controlled | Avoid recursive RLS; prevent self-elevation and removal of last active owner |
| `company_modules` | Members with module/settings read access | Company admin with `modules.manage` | Disabled by default; no automatic paid activation |
| `company_integrations` | Return safe metadata only to authorized integration admins | Server-side OAuth/connect/disconnect flow | Never expose raw Page tokens or secret references to ordinary clients |
| `company_audit_logs` | `audit.read` only | Server append-only | No update/delete for ordinary company members; redact secrets and excess personal data |

## Relationship checks that must be explicit

1. A history row is visible only if its parent order is visible in the same company.
2. A finance row with an `order_id` must not reference an order from another company. Rows without an order must still have an independently verified company owner.
3. Messenger items/photos must belong to a session or order in the same company. A Page ID lookup must resolve to exactly one active integration.
4. Staff assignments must reference a member of the same company. Cross-company assignment is denied.
5. A PDF/photo storage path is not authorization. Signed URL issuance must first verify company membership and parent record ownership.
6. Any trigger/RPC that writes history, receives payments, updates unpaid balances, or assigns orders must derive company scope from trusted database records and validate the actor's capability.

## Pre-migration reconciliation gates

- Record baseline row counts for every table above.
- Record baseline finance totals grouped by entry type, payment status, and date range.
- Count orphaned history rows, finance rows with missing/foreign parent orders, unowned Messenger sessions, photos without valid session/order parents, and staff assignments without a matching same-company member.
- Confirm every existing row maps to exactly one company. Stop if any row maps to zero or multiple companies.
- Compare old and new permission results for every existing employee; do not broaden permissions.
- Verify that all private Storage objects still resolve to their original business record and remain private.
- Re-run existing order, payment, finance report, quote PDF, Messenger and staff workflow regressions.

## Explicit non-actions

- No policy or SQL has been executed.
- No Supabase data, schema, grants, RLS, functions, Storage policies, or secrets were changed.
- No live API routes were changed and no deployment was made.
