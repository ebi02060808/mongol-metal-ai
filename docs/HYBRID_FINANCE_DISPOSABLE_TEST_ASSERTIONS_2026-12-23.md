# Hybrid Finance Disposable Test Assertions — 2026-12-23

Branch: `company-foundation-isolated-rehearsal`

Status: documentation-only test specification. These are expected outcomes for a future disposable restore, not claims that current production or the current synthetic SQL fixtures satisfy them.

## 1. Synthetic fixture contract

Create only synthetic records in a disposable Supabase-compatible database.

### Companies and identities

- Company A: canonical owner `owner-A`; admin `admin-A`; employees `employee-A1` and `employee-A2`.
- Company B: canonical owner `owner-B`; admin `admin-B`; employee `employee-B1`.
- `employee-A1`: active member, payment capability enabled, assigned to `order-A1`.
- `employee-A2`: active member, payment capability enabled, not assigned to `order-A2`.
- Add one A employee with payment capability disabled and one with a revoked/stale membership fixture.
- Each company has at least two orders and finance entries; at least one order has a non-zero outstanding balance.
- Use distinct UUIDs/IDs and recognizable synthetic amounts, e.g. order A1 total 1,000.00, paid 250.00, outstanding 750.00. Company B uses unrelated amounts.

The fixture must identify the canonical company owner, authenticated actor, order assignee, and capability independently. Do not overload one user ID to represent all four concepts.

## 2. Global invariants to assert after every test

1. **Tenant isolation:** every A query/export contains only A rows and A aggregates; B is never inferable from response payloads, errors, counts, or totals.
2. **Canonical ownership:** every finance event linked to an order has the same company scope as that order.
3. **Actor attribution:** committed writes store the verified authenticated actor; request-body actor/owner/company values never override trusted context.
4. **No side effects on denial:** denied requests leave finance rows, order balances/status, payment history and audit events byte-for-byte/logically unchanged.
5. **Exactly-once logical effect:** one accepted payment request produces one financial effect, one corresponding balance transition and one intended audit event.
6. **No over-collection:** outstanding balance never becomes negative unless a separately approved business rule explicitly permits it.
7. **Least privilege:** no employee gains company-wide ledger/report access merely by knowing an ID or manipulating the browser.
8. **Honest UI state:** a zero-row mutation or failed request is not displayed as successful.

For each case capture: authenticated role/actor, canonical company, target record, request payload, HTTP/RPC outcome, before/after finance rows, before/after order state, before/after history/audit rows, and any returned aggregate.

## 3. Detailed HYB-I expected assertions

| ID | Test setup/action | Required response | Required persisted-state assertion |
|---|---|---|---|
| HYB-I01 | Admin A opens finance ledger | Success | Result set equals all A ledger IDs; contains zero B IDs; totals equal sum of A rows only |
| HYB-I02 | Employee A requests known B row ID | Generic not-found/denied | No B fields returned; A/B row counts and values unchanged |
| HYB-I03 | Employee A requests company-wide totals without report capability | Denied or documented limited aggregate | No company-wide A/B totals leak; no writes |
| HYB-I04 | Assigned A1 with payment capability pays valid amount on order A1 | Success | Exactly one A finance event; actor=A1; owner=A; outstanding decreases by amount; one audit event |
| HYB-I05 | A employee without payment capability attempts payment | Denied | No finance row, balance change, history row or audit event |
| HYB-I06 | Capable A2 attempts payment on unassigned order A2 | Denied under default assignment policy | No financial/order/history mutation |
| HYB-I07 | A actor sends forged owner/company B values | Reject or ignore untrusted fields | Any accepted row is scoped to canonical A; actor is authenticated A actor; no B changes |
| HYB-I08 | A finance event references B order | Denied by database invariant | No cross-company finance row; both company ledgers unchanged |
| HYB-I09 | A employee forges created_by as admin B | Reject or normalize | If accepted, created_by/actor is authenticated A employee; no B identity attribution |
| HYB-I10 | Employee updates/deletes existing posted ledger row | Denied | Original row and audit history unchanged |
| HYB-I11 | Admin hard-deletes posted transaction | Denied under proposed baseline | Original event retained; correction/reversal required; no destructive deletion |
| HYB-I12 | Two independent sessions submit payments whose sum exceeds outstanding | One or more requests may be rejected | Sum of committed payments <= starting outstanding; final balance >= 0; no duplicate audit |
| HYB-I13 | Same logical payment is retried with same idempotency key and payload | Stable replay result | One finance event, one balance mutation, one audit event; replay returns same logical result |
| HYB-I14 | Inject failure after finance write attempt but before remaining state changes | Error | Transaction rollback leaves finance, order and audit state at exact baseline |
| HYB-I15 | Actual trigger and explicit payment audit path execute together | Success | Exactly one intended audit event; actor and company scope correct |
| HYB-I16 | Employee attempts to change owner key or actor attribution | Denied | Immutable scope/actor fields unchanged |
| HYB-I17 | A admin exports ledger/report | Success | Export IDs and totals equal A-only query; no B identifiers, rows or totals |
| HYB-I18 | Update/delete matches zero rows | No-change/not-found result | UI does not show success; database unchanged |
| HYB-I19 | Admin has null/ambiguous owner mapping | Safe denial unless one unambiguous trusted resolution exists | No fallback ledger is created under admin's personal actor ID |
| HYB-I20 | Employee has stale or invalid owner mapping | Safe denial | No write/read fallback to a personal or foreign ledger |

## 4. Additional payment RPC acceptance assertions

Run `RPC-A01..20` and `BAL-RPC-01..10` from `PRIVILEGED_PAYMENT_RPC_AUTHORIZATION_TEST_MATRIX_2026-12-23.md` against the exact recovered function definitions.

For each accepted RPC case, assert:
- one canonical finance event and its exact amount/company/order;
- order balance recomputed from ledger agrees with stored balance;
- exactly one payment/audit history event;
- actor is the verified actor;
- replay response is stable and does not create a second effect.

For each rejected RPC case, assert:
- no finance insert/update/delete;
- no order balance/status change;
- no payment history/audit event;
- no cross-company details in response.

For true concurrency cases, use two independent authenticated sessions and a barrier so both requests contend at the same time. A sequential replay test is not a concurrency test.

## 5. Test evidence record template

For each test execution, record:

| Field | Required value |
|---|---|
| Test ID | e.g. HYB-I12 |
| Source commit | Exact Git SHA |
| Disposable schema revision | Migration/archive checksum |
| Fixture revision | Seed script SHA |
| Role and actor | Synthetic authenticated identity |
| Canonical company | Company A or B |
| Request | Sanitized method/path/payload |
| Expected result | Status and state assertions |
| Actual result | Status and state assertions |
| Database diff | Finance/order/history before and after |
| Sessions | One or two independent sessions |
| Outcome | PASS / FAIL / BLOCKED |
| Notes | Failure details without secrets or real customer data |

A test is **PASS** only if both response and persisted-state assertions pass. It is **FAIL** if any expected assertion fails. It is **BLOCKED** if the schema/function/role fixture required for the test has not been recovered. Do not convert BLOCKED into PASS based on a mocked route test or a synthetic temporary-table rehearsal.

## 6. Readiness gates

Do not begin schema-specific integration testing until all of the following are present in an offline/disposable environment:

1. Complete schema DDL and relevant indexes/constraints.
2. Exact finance/order RLS predicates and effective grants/role memberships.
3. Exact payment RPC and trigger definitions, including owner, SECURITY mode, search_path and EXECUTE grants.
4. Authenticated Data API context that faithfully reproduces the relevant Supabase roles/JWT claims.
5. Synthetic A/B seed data and repeatable reset procedure.

Do not change production schema, RLS, grants, RPCs, data, Auth, application deployment, Meta configuration or QPay flows as part of this specification. Production access requires separate explicit approval.

## 7. Current status

- Source-level and historical evidence classification is documented in `HYBRID_FINANCE_EVIDENCE_CLASSIFICATION_2026-12-23.md`.
- CI run #350 passed Node tests and synthetic PostgreSQL rehearsals; this is not evidence of production behavior.
- Full schema recovery and real RPC integration remain BLOCKED.
- This file adds assertions only. It does not alter application code or database behavior.
