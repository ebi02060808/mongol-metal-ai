# Dashboard company access design — 2026-12-18

**Branch:** `company-foundation-isolated-rehearsal`  
**Basis:** static dashboard review and multi-company implementation sequence.  
**Status:** design only; no application code, database schema, policy, API route, or production resource changed.

## 1. Security objective

Every dashboard operation must be authorized against the authenticated user's active membership in one trusted company. A browser-supplied `company_id`, `owner_user_id`, `user_id`, role, or permission is a selector/input at most; it is never proof of authorization.

The database must enforce tenant boundaries even if a user edits JavaScript, network requests, query filters, row IDs, or request bodies.

## 2. Recommended trust model

1. Authenticate with Supabase Auth and use the verified session subject (`auth.uid()`) as the actor identity.
2. Resolve the actor's active membership from a trusted `company_members` relation. Membership status and capabilities are stored server-side; never trust user-editable Auth metadata or browser state.
3. If the actor has more than one active company membership, require an explicit selected company, then verify that the actor is an active member of it on every server-side operation. Do not infer a default company from the first returned row.
4. RLS derives access from the authenticated actor and active membership. The company identifier in a query narrows results but does not grant access.
5. Any service-role API route must independently resolve and verify the actor, membership, company status, and required capability because service-role access bypasses ordinary RLS.
6. Fail closed for missing, suspended, ambiguous, or inconsistent membership/company context.

## 3. Data ownership decisions to settle before migration

| Data | Recommended tenant owner | Required relationship |
|---|---|---|
| `orders` | Company | Every order has one immutable `company_id`; legacy owner fields remain during migration only |
| `finance_entries` | Company | Entry company must match its order's company; actor identity is separate from tenant ownership |
| `order_history` | Company | History company must match the parent order; preserve actor and event audit fields |
| `company_settings` | Company-level settings | Unique key by company; separate member preferences into a user-owned table if needed |
| `admin_users` | Membership/role mapping, not tenant authority by itself | A staff/admin record must map to an active company membership; legacy owner linkage is not sufficient |

These are target design decisions, not claims about the current hosted schema. Confirm actual columns, constraints, and product behavior in a disposable restored schema before choosing DDL.

## 4. The 25 direct dashboard table calls — migration treatment

The static source scan found 25 direct calls in `dashboard.html`:

| Table | Calls | Target treatment |
|---|---:|---|
| `orders` | 13 | Read through company-scoped RLS; sensitive status/ownership transitions should use authorized API/RPC boundaries |
| `finance_entries` | 7 | Company-scoped RLS; create/update/delete must validate order-company relationship and actor capability; preserve atomic payment RPCs |
| `order_history` | 2 | Read-only to ordinary dashboard users unless a specific audited write contract is required; append history from trusted server-side transitions |
| `company_settings` | 2 | Convert from user-keyed upsert to company-keyed settings only after settings ownership is confirmed; member preferences remain user-scoped |
| `admin_users` | 1 | Replace as the authorization source with trusted membership/capability lookup; retain only for legacy compatibility during staged migration |

Call counts are static scan counts, not runtime traffic. This document does not claim a verified line-by-line callsite inventory.

## 5. RLS and database contract

For each tenant-owned table:

- Enable RLS and review table grants separately.
- SELECT: permit only rows whose `company_id` matches an active membership for `auth.uid()`.
- INSERT: require the same membership and require the new row's `company_id` to match the trusted company context; validate all parent rows belong to that company.
- UPDATE: use both USING and WITH CHECK so a user cannot update an accessible row and move it to another company.
- DELETE: require active membership plus a specific capability; avoid broad staff deletion rights.
- Add composite foreign keys or equivalent constraints for parent/child company consistency (for example, finance entry → order, history → order, Messenger session/photo → order/company).
- Do not rely on frontend filters, hidden controls, UUID unpredictability, or publishable-key secrecy as tenant isolation.
- Test SQL grants as well as RLS; RLS alone does not prevent every table-level operation (for example, TRUNCATE).

For company settings, enforce a unique company key and company-level RLS if settings are truly shared by members. Do not keep a user-keyed upsert and merely add a nullable `company_id`.

## 6. Authorization test matrix (negative tests are mandatory)

Run against a disposable database restored from the actual schema, with synthetic Company A and Company B users and rows.

| Actor/action | Expected result |
|---|---|
| A member SELECTs B orders/finance/history/settings | No B rows visible |
| A member INSERTs a row with B `company_id` | Denied |
| A member UPDATEs A row and changes its company to B | Denied by WITH CHECK/constraint |
| A member DELETEs B row by guessed UUID | Denied / no affected row |
| A member links A finance/history row to B order | Denied by policy and composite relationship constraint |
| Suspended or removed member accesses former company | Denied |
| Multi-company user selects a company they do not belong to | Denied |
| Client forges role, owner ID, or permission in request body | No privilege change |
| Service-role route receives B row ID from A actor | Denied after server-side membership check |
| Company A settings upsert attempts to overwrite B settings | Denied |
| Legacy user/owner fields conflict with trusted membership | Fail closed and report for reconciliation |

Also retain regression tests for ordinary single-company Mongol Metal workflows: order creation, order list/detail, finance balances, history, settings, staff access, workflow transitions, PDF/photo access, and Messenger events.

## 7. Migration sequence

1. Obtain an approved, read-only schema snapshot from the real environment through an authorized process; include tables, columns, constraints, indexes, policies, grants, functions, triggers, buckets, and Storage policies.
2. Restore the snapshot to a disposable database and verify the restore. Use synthetic identities and synthetic rows only.
3. Inventory every dashboard query and mutation against the restored schema. Reconcile `user_id` versus `owner_user_id` semantics before any backfill.
4. Decide company/member ownership and design membership/capability relations. Keep legacy columns intact.
5. Add and test company relationships in the disposable database. Run a dry-run ownership reconciliation that reports matched, unmatched, ambiguous, and orphaned records without writing data.
6. Apply deny-by-default grants/RLS in the disposable environment and pass the complete negative test matrix.
7. Migrate one low-risk read-only path first; verify existing single-company behavior and cross-company denial.
8. Move sensitive writes to company-authorized API/RPC operations or retain direct writes only where strict RLS and relationship constraints have been proven.
9. Only after a separate explicit approval, plan a staged production migration with backup, rollback, monitoring, and reconciliation gates.

## 8. Current blockers and explicit non-actions

- No verified disposable restore of the actual hosted schema has been provided in this review.
- The existing synthetic SQL rehearsal is useful for contract tests but is not a substitute for the actual schema.
- Live RLS, grants, Storage policies, and production data ownership have not been verified here.
- No migration SQL was applied; no API or dashboard code was changed; no production Supabase, Auth, Storage, Meta, QPay, or Vercel resource was accessed or modified.
- This design is not authorization to deploy or enable multi-company onboarding.

**Decision:** keep multi-company production onboarding NO-GO until the actual-schema disposable rehearsal and negative authorization matrix pass.
