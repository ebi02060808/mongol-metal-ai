# Hybrid Company Finance Model — Audit and Test Plan — 2026-12-23

Branch: `company-foundation-isolated-rehearsal`

Status: approved product direction for isolated audit/test planning only. This document does not implement the model or authorize production changes.

## 1. Confirmed product decision

The selected model is **one company-wide finance ledger with per-user accountability**.

- Finance is owned by the company, not by the employee who entered a transaction.
- Each transaction records the authenticated actor who created it.
- Staff access is capability- and assignment-based.
- Administrators can review the consolidated company ledger and reports.
- An order-linked payment/expense must belong to the same company owner scope as the linked order.
- Duplicate payment recording must be prevented by database-enforced invariants, not only UI checks.

## 2. Identity model to verify before coding

The existing dashboard uses both `session.user.id` and `currentOwnerUserId = admin.owner_user_id || session.user.id`. The selected model requires these concepts to be separated:

| Concept | Intended meaning | Candidate source |
|---|---|---|
| Company owner / ledger owner | Stable account that owns the company's orders and ledger | Resolved server-side from trusted membership/admin record |
| Actor | Signed-in admin or employee who performed the action | Verified JWT user ID |
| Assigned employee | Employee responsible for a specific order/task | Existing order assignment field, validated server-side |
| Company membership | Whether actor belongs to the resolved company | Trusted admin_users/membership record |

Do not assume that `finance_entries.user_id` can be repurposed safely. First inspect exact DDL, constraints, RLS, triggers, RPCs, historical data and all code paths. A future schema may need an explicit company/owner key and immutable actor attribution, but no migration is proposed here.

## 3. Proposed least-privilege access baseline

This is a testable proposal, not a claim about current live permissions. Confirm or revise it before implementation.

| Operation | Company admin | Employee |
|---|---|---|
| View consolidated company ledger | Allow | Deny by default; only permitted scoped entries |
| View assigned-order payment details | Allow | Allow only for assigned orders and granted capability |
| Create company finance entry | Allow | Only with explicit finance/payment capability and valid company scope |
| Attribute creator | Server-derived actor ID | Server-derived actor ID |
| Edit an existing entry | Admin only; audited | Deny by default |
| Delete an entry | Deny hard-delete by default; use audited reversal/correction | Deny |
| View company-wide profit/cost reports | Allow | Deny by default |
| Change owner/company attribution | Deny through ordinary client/API paths | Deny |
| Approve/reconcile a transaction | Admin or explicit designated capability | Only if separately granted |

All authorization must be enforced server-side/database-side. Hidden buttons and browser role checks are not security boundaries.

## 4. Audit workstreams

### A. Ownership and identity
- Trace every finance_entries SELECT/INSERT/UPDATE/DELETE in dashboard and API routes.
- Trace order selectors, order-detail finance, payment history, exports and aggregate reports.
- Resolve how admin and employee records map to one company owner.
- Identify null, self-referential, stale or conflicting owner_user_id states.
- Verify no actor-supplied owner ID can override the trusted resolved owner.
- Document whether company_settings is company-owned or personal; do not silently change it as part of finance work.

### B. Database authorization
- Recover complete migration SQL and exact DDL.
- Recover all finance_entries and orders RLS policies, including UPDATE USING and WITH CHECK.
- Recover effective table/column/function grants, role memberships and default privileges.
- Inspect full payment RPC and all trigger/function bodies, owners, security modes, search_path and EXECUTE grants.
- Verify service-role RPCs independently authenticate/authorize actor identity because service role bypasses ordinary RLS.

### C. Transaction integrity and audit trail
- Verify order payment, finance entry, order balance and payment history update atomically.
- Verify no concurrent overpayment or duplicate payment can occur.
- Verify idempotency/retry behavior after client timeout or duplicate request.
- Verify immutable actor attribution and append-only audit/reversal behavior.
- Inspect existing triggers before adding any explicit history insert to avoid missing or duplicate audit events.

### D. UI and reporting consistency
- Verify admin totals equal the sum of company-owned ledger entries under a documented accounting rule.
- Verify employee screens reveal only authorized records and fields.
- Verify all order-linked finance views use the same canonical company scope.
- Verify exports and dashboard cards do not leak cross-company totals.
- Verify empty, loading, error and zero-row update states are not shown as successful writes.

## 5. Disposable-environment test matrix

Use synthetic Company A and Company B, each with an admin and at least two employees. Include assigned and unassigned orders. Execute authenticated tests using the same role/path as the browser Data API, and separate server RPC tests using the actual server-side service-role route. Never use production data.

| ID | Scenario | Expected result |
|---|---|---|
| HYB-I01 | Company A admin opens ledger | All and only A ledger rows visible |
| HYB-I02 | A employee requests B row by known ID | No row/data disclosure |
| HYB-I03 | A employee requests company-wide totals without permission | Denied or only approved scoped aggregate |
| HYB-I04 | Employee with payment capability records payment on assigned A order | One A ledger entry; actor is employee |
| HYB-I05 | Employee without payment capability records payment | Denied; no rows or balances change |
| HYB-I06 | Employee with capability records payment on unassigned A order | Denied unless explicit assignment exception is documented |
| HYB-I07 | A actor supplies B owner/company ID | Ignored or rejected; no B write |
| HYB-I08 | A finance entry references B order | Rejected atomically |
| HYB-I09 | A employee forges created_by as another user | Rejected or server-normalized to authenticated actor |
| HYB-I10 | Employee edits/deletes an existing ledger row | Denied under proposed baseline |
| HYB-I11 | Admin attempts hard-delete of posted transaction | Denied; correction/reversal path required |
| HYB-I12 | Two simultaneous payments exceed remaining balance | At most valid amount succeeds; no overpayment |
| HYB-I13 | Same payment request retried after timeout | Idempotent; no duplicate ledger entry |
| HYB-I14 | Payment RPC fails after attempted ledger write | Entire transaction rolls back |
| HYB-I15 | Audit/history trigger plus RPC run | Exactly one intended audit event |
| HYB-I16 | Employee changes company owner key or actor attribution | Denied |
| HYB-I17 | Finance export/report for A | Contains no B records or totals |
| HYB-I18 | Zero-row UPDATE/DELETE response | UI reports no change, not success |
| HYB-I19 | Admin with null owner mapping | Correct documented owner resolution or safe denial |
| HYB-I20 | Employee with stale/invalid owner mapping | Safe denial; no fallback to actor-owned parallel ledger |

For every denied mutation, assert both the response and unchanged database state. For concurrency tests, use independent sessions and verify balances, ledger rows and audit events after all transactions finish.

## 6. Existing source findings to carry forward

- `dashboard.html` currently reads/writes finance_entries using `session.user.id`, while order lookups use `currentOwnerUserId` in relevant paths.
- This is a confirmed source-level mixed-scope pattern, not proof of a live data leak.
- `api/receive-order-payment.js` checks the employee's payment capability, then calls `receive_assigned_order_payment` through a service-role client. The RPC body has not been recovered in the repository audit.
- Current repository synthetic SQL tests do not yet prove the full finance INSERT/UPDATE/DELETE policy matrix or authenticated company-ledger behavior.
- Existing `company_settings` reads/upserts are user-keyed. The selected finance model does not automatically decide settings ownership.

## 7. Required gates and order of work

1. **Source inventory:** enumerate every finance read/write/report/API path and capture current data shapes.
2. **Schema recovery:** obtain complete migration archive, DDL, policies, grants, RPCs and triggers.
3. **Ownership contract:** specify trusted company owner resolution, actor attribution, employee visibility and capabilities.
4. **Disposable restore:** restore the recovered schema only into a disposable local/test environment; no production connection.
5. **Failing tests first:** implement the matrix above, including concurrency and rollback tests.
6. **Code changes:** only after the tests expose exact required changes, implement behind the isolated branch and rerun tests.
7. **Review and acceptance:** inspect diff, test evidence and migration/backfill plan; ask for separate explicit approval before any production database/schema/data change or deployment.

## 8. Explicit exclusions

No production Supabase connection or query; no production schema, RLS, grant, data or Auth changes; no Meta live calls/configuration; no QPay live/payment flow; no Vercel configuration or deployment; no historical finance data backfill. This commit is documentation only.
