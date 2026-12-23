# Hybrid Finance Test Coverage Gap — 2026-12-23

Branch: `company-foundation-isolated-rehearsal`

Scope: static review of repository SQL rehearsal files and the finance authorization matrix. No SQL was executed in this review. No production Supabase connection, query, write, schema change, Meta call, QPay call or deployment occurred.

## 1. Files reviewed

- `tests/sql/company-rls-rehearsal.sql`
- `tests/sql/payment-atomicity-rehearsal.sql`
- `tests/sql/payment-request-idempotency-rehearsal.sql`
- `tests/sql/order-completion-atomicity-rehearsal.sql`
- `docs/FINANCE_AUTHORIZATION_TEST_MATRIX_2026-12-21.md`

## 2. What the current synthetic tests cover

### Company RLS rehearsal
- Uses synthetic companies, memberships and orders.
- Tests active membership visibility, cross-company order SELECT isolation, same-company order UPDATE, cross-company INSERT denial, tenant reassignment denial, membership self-elevation denial, suspended-company denial, and strict JSON boolean capability values.
- Does not define or test a finance_entries table.
- Does not test finance INSERT/UPDATE/DELETE policies, company settings, finance-to-order owner consistency, or the actual live schema.

### Payment atomicity rehearsal
- Uses temporary tables and a PL/pgSQL block to simulate payment receipt, finance insert, balance update, history insert and stored response.
- Tests rollback after an injected failure, same-key replay without repeated writes, and changed-payload conflict behavior.
- Does not execute the application's real payment RPC or its actual grants, RLS, Auth identity resolution, row locks, or concurrent sessions.
- The replay test is a sequential simulation; it does not establish concurrent idempotency under two real database sessions.

### Payment request idempotency rehearsal
- Tests a temporary unique key on actor + request ID, same-key duplicate suppression, stored result lookup, changed payload distinction, and separate actor/request scopes.
- Does not exercise the live receipt table, route, RPC or concurrent claim race.

### Order completion atomicity rehearsal
- Uses temporary tables and a temporary function to test order lock, owner matching, stage completion, amount reconciliation, duplicate/orphan remaining-income rejection, injected rollback and successful finance/order/history writes.
- This is a model rehearsal, not the actual production RPC or recovered schema.
- It does not establish real concurrent behavior or exact trigger interaction in the deployed database.

## 3. Coverage classification

| Area | Current repository evidence | Gap before sign-off |
|---|---|---|
| Company/order SELECT RLS | Synthetic test present | Reconcile with exact live policies |
| Company/order INSERT and UPDATE | Synthetic test present | Reconcile with exact live grants/policies |
| Finance SELECT | Matrix only | Test recovered finance RLS |
| Finance INSERT | Matrix only | Test owner, actor, capability and order link |
| Finance UPDATE | Matrix only | Test USING and WITH CHECK, immutable attribution |
| Finance DELETE | Matrix only | Test role restriction and audit behavior |
| Company settings | Matrix only | Confirm personal vs company-owned model and test |
| Payment authorization | Route source + synthetic model | Execute recovered RPC with real role/actor context |
| Payment idempotency | Sequential synthetic model | Two-session concurrency and same-key conflict tests |
| Payment over-collection | Model checks | Concurrent row-lock tests on recovered RPC |
| Atomic rollback | Synthetic model | Inject failures in actual RPC in disposable DB |
| History/audit exactly-once | Synthetic model | Recover trigger/function definitions and test duplication |
| Cross-company finance/order association | Matrix only | Add FK/trigger/policy tests on recovered schema |

## 4. Required next test additions (after schema recovery)

1. Add a synthetic `finance_entries` RLS rehearsal covering SELECT, INSERT, UPDATE and DELETE with owners A/B and staff capability variants.
2. Include a forged `user_id`, `created_by`, and cross-company `order_id` attempt; assert persisted state remains unchanged after denial.
3. Add explicit UPDATE `USING` versus `WITH CHECK` tests for changing owner/actor/order linkage.
4. Add company settings ownership and staff access tests only after the product's intended ownership model is confirmed.
5. Add two-session payment tests: same idempotency key, different payload with same key, distinct valid installments, and simultaneous payments near the outstanding balance.
6. Test the recovered RPC's EXECUTE grants, SECURITY INVOKER/DEFINER behavior, fixed search_path, actor derivation and row locking.
7. Verify trigger plus RPC history behavior produces exactly one trusted actor event.
8. Run all tests against a disposable restore of the recovered schema and record the migration/schema revision.

## 5. Exit decision

The current synthetic tests are useful contract rehearsals and should be retained. They do not provide sufficient evidence to approve the hybrid finance implementation or production readiness.

No code or database changes are proposed in this document. Do not implement finance RLS or RPC changes against guessed schema. The next prerequisite remains recovery of the exact migration SQL/schema definitions, or separately approved sanitized schema-only evidence.

## 6. CI execution evidence (verified 2026-12-23)

The workflow `.github/workflows/multi-company-contract-tests.yml` explicitly runs the following SQL rehearsals in a disposable GitHub Actions PostgreSQL 17 service:
- `company-rls-rehearsal.sql`
- `payment-request-idempotency-rehearsal.sql`
- `payment-atomicity-rehearsal.sql`
- `order-completion-atomicity-rehearsal.sql`

GitHub Actions run #341 completed successfully on commit `d4dcf94f5796ebedce56ce263749ad8167b5e532`:
- Node contract/security tests: success.
- PostgreSQL privilege/RLS rehearsal job: success.
- Each of the four listed company/payment/order SQL rehearsal steps: success.

Run: https://github.com/ebi02060808/mongol-metal-ai/actions/runs/51228623964

Important boundary: this CI run validates the synthetic rehearsal scripts at that commit. It does not validate recovered production migrations, live `finance_entries` policies, the actual payment RPC definitions, or production data. The current branch head when this note was updated is a later documentation-only commit; no CI run for that exact head was found. The workflow's path filters do not include this coverage-gap document, so a documentation-only update does not trigger that workflow.


## 7. Added synthetic hybrid finance RLS rehearsal (verified 2026-12-23)

Added `tests/sql/hybrid-company-finance-rls-rehearsal.sql` and wired it into `.github/workflows/multi-company-contract-tests.yml`.

The isolated contract rehearsal covers:
- Company-wide finance SELECT for active members with `finance.read`.
- Staff INSERT restricted to their active company and self-attributed `actor_user_id` / `created_by`.
- Rejection of forged actor attribution and cross-company INSERT.
- Staff UPDATE/DELETE denial when those capabilities are false.
- Column-level protection against changing actor/creator identity fields.
- Company owner visibility and update/delete capabilities within their own company.
- Cross-company ledger isolation.

GitHub Actions run #344 completed successfully on commit `2cad05761e5f600fa5e94d6bbc51e28b644da5eb`:
- `postgres-privilege-rehearsal`: success, including the new “Run synthetic hybrid company finance RLS rehearsal” step.
- `node-tests`: success.
- The complete workflow concluded `success`.

Run: https://github.com/ebi02060808/mongol-metal-ai/actions/runs/51232936393

Scope limitation: this is a newly authored synthetic schema and policy contract, not the recovered live Supabase schema. Its success proves the proposed authorization rules behave as expected in this isolated PostgreSQL rehearsal; it does not prove the deployed `finance_entries` table, current RLS policies, grants, payment RPCs, or production data match this contract. Exact schema recovery and disposable restore remain prerequisites for implementation sign-off.
