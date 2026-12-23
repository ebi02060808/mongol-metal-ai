# Finance Dashboard Owner-Scope Audit — 2026-12-23

Branch: `company-foundation-isolated-rehearsal`

Scope: repository-only source inspection of `dashboard.html`. No Supabase connection, SQL execution, production data access, production writes, Meta calls, QPay calls, or deployment occurred.

## Confirmed source-level observations

1. Dashboard initialization sets:
   - `currentUserId = session.user.id`
   - `currentOwnerUserId = admin.owner_user_id || session.user.id`
   This creates two distinct identity values for employee/admin sessions when `owner_user_id` is non-null.

2. `loadFinance()` reads:
   - `finance_entries` filtered by `user_id = session.user.id`
   - `orders` filtered by `user_id = currentOwnerUserId`
   Thus the finance ledger and order selector/report data can use different owner keys in the same finance screen.

3. Finance write operations use the signed-in user's ID:
   - Insert: `user_id = session.user.id`, `created_by = session.user.id`
   - Expense paid-status update: filters by `user_id = session.user.id`
   - Delete: filters by `user_id = session.user.id`

4. Order-linked finance reads elsewhere in the dashboard use `currentOwnerUserId`, while the main finance ledger uses `session.user.id`. This is a further source-level scope difference.

5. `company_settings` read and upsert also use `session.user.id`, with `onConflict: "user_id"`. This is consistent with per-user settings, but does not establish whether the intended product model is per-user or company-wide.

## Risk assessment

- **Confirmed:** the client code uses mixed identity keys across finance entries and orders.
- **Conditional risk:** if an admin/staff account has a non-null `owner_user_id`, finance rows created/listed under the signed-in user may not align with orders scoped to the owner. The actual user-visible effect depends on the live data model, grants, and RLS policies.
- **Not established:** whether any unauthorized cross-owner read/write is possible. Exact live RLS expressions and effective grants are not available in the repository, and no production database was queried.
- **Not established:** whether `company_settings` should be per-user or shared across a company. This is a product/ownership decision.

## Safe next steps

1. Recover the complete migration SQL and exact live schema/policy/grant definitions into a disposable test environment.
2. Confirm the canonical owner identity for admins and employees.
3. Add authenticated-role tests for finance SELECT/INSERT/UPDATE/DELETE, cross-owner order references, immutable attribution, and direct REST requests.
4. Only after those tests define the intended owner model, update dashboard queries and writes consistently.
5. Do not simply replace every `session.user.id` with `currentOwnerUserId` (or vice versa) before the ownership rule and RLS model are confirmed.

## Explicit exclusions

This document records source observations and a test plan only. It does not change application code, database schema, RLS, grants, authentication, Meta, QPay, or production deployment.
