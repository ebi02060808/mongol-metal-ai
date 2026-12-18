# Company settings, admin membership, and finance write test contract — 2026-12-18

**Branch:** `company-foundation-isolated-rehearsal`  
**Status:** test specification only; no application code, SQL policy, schema, or production resource changed.  
**Evidence:** sanitized live catalog inventory captured 2026-12-04, dashboard static inspection on this branch, and the existing synthetic PostgreSQL rehearsals.

## 1. Why this is a specification, not executable SQL

The repository does not contain the original applied migration SQL or a complete restorable schema baseline. The checked-in live inventory records table columns and summarizes policy names/intent, but it does not preserve every complete `USING` / `WITH CHECK` expression and all effective grants. The current synthetic company rehearsal is hand-built and does not model `company_settings` or `admin_users`; its finance table has read-only authenticated access.

Do not invent policy predicates or treat a synthetic fixture as proof of hosted Supabase behavior. Before executable SQL is authored, recover and review the complete definitions in a disposable restore: table DDL, indexes, constraints, RLS expressions, table/sequence/function grants, triggers, and the relevant Auth role setup.

## 2. Observed current contract (legacy single-company model)

### `company_settings`
- Primary key: `user_id uuid`, also FK to `auth.users(id)`.
- `settings jsonb NOT NULL DEFAULT '{}'`; `updated_at timestamptz NOT NULL DEFAULT now()`.
- Dashboard loads by `user_id = session.user.id` and upserts with conflict target `user_id`.
- The sanitized catalog inventory records authenticated admin-only SELECT, INSERT, and UPDATE policies scoped to the user's own `user_id`.
- No company-level key exists in this recorded baseline. Do not silently reinterpret this table as multi-member shared company settings.

### `admin_users`
- Primary key: `user_id uuid`, FK to `auth.users(id)`; `owner_user_id uuid NOT NULL`, also FK to Auth.
- `role` permits only `admin` and `employee`.
- Permission booleans include order visibility, creation, editing, confirmation, payment receipt, closure, and production/installation status updates.
- Dashboard uses the authenticated user's own row to determine role, owner scope, and capabilities.
- The sanitized catalog inventory records authenticated self-row SELECT. It does not record a browser INSERT/UPDATE/DELETE policy.
- `owner_user_id` is legacy owner linkage; it is not a substitute for a future trusted company membership relation.

### `finance_entries`
- Primary key: bigint identity `id`; `user_id uuid NOT NULL`; optional `created_by uuid`; optional `order_id bigint`.
- `entry_type` is `income` or `expense`; `amount numeric(14,2) > 0`; category and entry date are required; payment status is `paid` or `unpaid`.
- `order_id` references `orders(id)` with `ON DELETE SET NULL`. The recorded baseline does not show a composite owner/order foreign key.
- A partial unique index prevents duplicate income rows for the same `(user_id, order_id, category)` when `order_id` is non-null.
- The sanitized inventory records an admin ALL policy scoped to the admin's own company rows, and a separate employee SELECT policy limited to income rows for assigned orders when payment permission is enabled.
- Dashboard finance writes currently set `user_id` and `created_by` to the session user. Some reads use the session user while order reads and order-payment checks use `currentOwnerUserId`; this mixed scope must be tested explicitly.

## 3. Required disposable-database test matrix

Use synthetic users A-owner, A-employee, B-owner, and B-employee; synthetic companies/orders/finance rows only. Execute as `authenticated` with controlled JWT subject. Test table grants separately from RLS outcomes.

| Table / operation | Positive case | Negative case |
|---|---|---|
| `company_settings` SELECT | A admin reads A's settings | A cannot read B settings by guessed user ID |
| `company_settings` INSERT | A admin creates own settings row if absent | A employee cannot insert; A cannot insert for B |
| `company_settings` UPDATE/upsert | A admin updates own settings using the actual unique conflict key | A cannot overwrite B settings; employee cannot update; changing ownership key is denied |
| `company_settings` DELETE | No dashboard delete path is assumed | Authenticated client has no unintended DELETE grant/policy |
| `admin_users` SELECT | A user reads only their own membership/permission row | A cannot enumerate/read B's row |
| `admin_users` INSERT/UPDATE/DELETE | No direct browser mutation is required by current dashboard flow | Employee cannot self-promote, change `owner_user_id`, grant permissions, or alter another user's role; table grants and RLS both deny |
| `finance_entries` SELECT | A admin reads A finance; A employee reads only assigned-order income when payment permission is true | A cannot read B finance; employee cannot read expenses, unassigned income, or income without payment permission |
| `finance_entries` INSERT | A admin creates valid own income and expense entries | Employee cannot create; A cannot create a row owned by B; invalid amount/type/status is rejected |
| `finance_entries` UPDATE | A admin updates an allowed own expense payment status | Employee cannot update; A cannot update B; row ownership cannot be reassigned |
| `finance_entries` DELETE | A admin can delete only if this remains an explicitly approved legacy capability | Employee cannot delete; A cannot delete B; verify exact grant + policy rather than relying on UI role checks |
| Finance → order relationship | A admin links a finance row to an A order | A cannot attach an A finance row to B's order; test both insert and update, including guessed IDs |
| Owner-scope consistency | Admin and employee dashboard queries return the intended owner's rows | Session-user vs `currentOwnerUserId` mismatch must not hide or expose finance entries |
| Constraint behavior | Duplicate income uniqueness and `ON DELETE SET NULL` behave as documented | Cross-owner link must be denied by an explicit policy/constraint; current catalog summary alone does not prove this guarantee |

## 4. Test assertions and implementation guardrails

1. Assert both the effective table privilege (`has_table_privilege`) and the row-level result. A hidden UI button is not a security boundary.
2. For UPDATE, verify both row visibility and the post-update row identity/owner. A zero-row update must not be misreported as a successful mutation.
3. Attempt ownership reassignment in `WITH CHECK` scenarios. Do not infer safety from an UPDATE `USING` clause alone.
4. Verify the employee finance read rule with all combinations: assigned/unassigned order, income/expense, payment permission true/false, active/disabled employee.
5. Verify an optional finance `order_id` is either null or references an order within the same trusted owner/company. The current single-column FK does not itself establish owner equality.
6. Test dashboard query semantics for both admin and employee sessions, especially `session.user.id` versus `currentOwnerUserId`.
7. Preserve the existing atomic payment RPC contracts and grants; these tests must not broaden RPC execution privileges or replace atomic payment paths with direct client writes.
8. Run all tests only against a disposable schema restored from the verified baseline. Synthetic tests are contract checks, not hosted Supabase/PostgREST certification.

## 5. Exit criteria

Executable SQL coverage may be added only after the full live definitions have been recovered and checked into the isolated rehearsal as a clearly labeled, sanitized baseline. The tests must then pass in disposable PostgreSQL and, where Supabase-specific behavior is involved, a disposable Supabase-compatible environment.

**Current decision: NO-GO** for production schema/policy changes, dashboard cutover, or multi-company onboarding. No production Supabase, Auth, Storage, Meta, QPay, or Vercel resource was accessed or modified for this specification.
