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


## 8. Repository payment-write-path audit (2026-12-23)

Scope: static source inspection of `dashboard.html`, `api/receive-order-payment.js`, `api/update-order-status.js`, and the two synthetic payment SQL rehearsals. No application code was changed and no production database was accessed.

### Findings

1. **Assigned-employee payment API has no request idempotency input at the route boundary.**
   - `api/receive-order-payment.js` validates the bearer token, employee role/capability, order ID, amount and date, then calls `receive_assigned_order_payment` with order, actor, amount, date and description.
   - The route does not read or pass a request/idempotency key.
   - The RPC body is absent from the repository evidence. It may have internal duplicate protection, but that cannot be established from this route; the route alone does not prove safe retries.

2. **Order confirmation uses a read-then-write sequence for income.**
   - `api/update-order-status.js` selects prior deposit/full-payment income rows, then updates the one existing row or inserts a new row, and later updates the order status.
   - For non-admin users, an existing matching confirmation income causes HTTP 409. For admins, one existing row is updated in place; this is not an append-only payment event.
   - The SELECT and INSERT/UPDATE are separate requests. Two simultaneous requests can both observe no prior row before either inserts. A database uniqueness constraint may reject one request, but the route does not demonstrate a transaction or retry/reconciliation path for that race.
   - The historical baseline notes a partial unique index for one income row per `(user_id, order_id, category)`; that index is not a substitute for atomicity across finance entry, order status and history, and its current deployed presence has not been re-verified.

3. **Completion-time remaining income also uses read-then-insert.**
   - The route checks for an existing `Үлдэгдэл орлого` row and then inserts if none was found.
   - Concurrent completion requests can race between the check and insert. The route does not show an idempotency key or a transaction encompassing this income row, order update and history writes.
   - On a later order-update failure, the route attempts compensating deletes/restores. Those are separate calls; failures of the compensating calls are not promoted into a durable reconciliation state.

4. **Payment history is written separately from the finance/order mutation.**
   - The route inserts `payment_received` history rows after the order update. Some history insert errors are only logged; the request can still return HTTP 200.
   - Therefore the route does not guarantee exactly-once or even successful history persistence for every successful finance mutation.
   - The trigger-generated status history actor is subsequently located and patched in a separate query/update, which is also best-effort in the inspected code.

5. **Dashboard direct finance writes remain a separate path.**
   - The dashboard reads finance entries scoped to the signed-in session user while its paired order list uses `currentOwnerUserId`; this mixed scope is already recorded in the owner-scope audit.
   - Order confirmation/completion UI performs preflight reads of order-linked income before calling the status endpoint. These client-side reads improve the prompt but do not provide concurrency control.
   - Browser-side checks and preflight reads cannot replace database constraints, authorization and atomic server-side operations.

### What the existing SQL rehearsals do and do not prove

- `payment-request-idempotency-rehearsal.sql` tests a temporary receipt table's unique key and sequential replay/conflict scenarios. It does not call the route or the real RPC and does not run concurrent sessions.
- `payment-atomicity-rehearsal.sql` tests a synthetic transaction-like workflow with temporary tables and rollback on an injected failure. It does not execute the application's actual RPC or route and does not prove deployed behavior.
- These tests are useful design contracts, not evidence that current application payment requests are idempotent or that the deployed payment path is atomic.

### Risk classification and next safe work

| Risk | Evidence-based classification | Required proof/fix before sign-off |
|---|---|---|
| Retry of employee payment request | Idempotency key absent from route contract; RPC unknown | Recover RPC body; define stable request key and payload conflict semantics; test concurrent same-key retries |
| Concurrent confirmation income | Separate prior-row SELECT and INSERT/UPDATE | Reproduce with two sessions against recovered disposable schema; move to atomic DB operation or enforce a verified constraint plus safe conflict handling |
| Concurrent remaining-income insert | Separate existence check and INSERT | Two-session duplicate race test; atomic operation and unique invariant |
| Finance/order/history partial completion | Separate writes and best-effort compensation/logging | One transaction/RPC for financial row, order balance/status and audit history; failure injection |
| Dashboard mixed owner/user scopes | Previously documented source pattern | Resolve hybrid company scope consistently and validate with actual RLS |

No production fix is authorized or proposed against the unrecovered schema. The next implementation step remains schema recovery followed by disposable-database integration and concurrency tests. No deployment, production Supabase read/write, Meta live call or QPay live flow occurred.


6. **Assigned-payment route delegates company/order authorization entirely to the privileged RPC.**
   - The route loads `admin_users.role`, `owner_user_id` and `can_receive_payments`, but the inspected handler only uses the role and capability. The loaded `owner_user_id` is not passed to the RPC or otherwise used in the route.
   - The RPC call uses a privileged Supabase client created with `SUPABASE_SECRET_KEY`; therefore ordinary user-scoped RLS must not be assumed to protect this operation.
   - The RPC must independently verify that the authenticated actor is an active employee, the actor belongs to the resolved company, the order belongs to that company, the actor is assigned to that order (or otherwise explicitly authorized), the payment capability is current, and the amount does not exceed the payable balance. It must also enforce idempotency and atomic writes.
   - The route's mocked tests verify that the actor ID comes from the authenticated user, but they cannot prove any of these RPC-side checks. Since the function body is not present in the repository, this remains a high-priority verification blocker, not a confirmed vulnerability.


## 9. Completed-order balance RPC boundary audit (2026-12-23)

Scope: static inspection of `api/update-order-status.js`, `tests/update-order-status-handler.test.js`, and `lib/order-unpaid-balance-contract.js`. No code execution or database access was performed.

### Confirmed route behavior

- The handler authenticates the bearer token and loads the caller's `admin_users` row.
- It resolves `ownerUserId = admin.owner_user_id || user.id`, loads the target order constrained by both order ID and that owner ID, and rejects a missing order.
- For `markUnpaidBalancePaid`, the shared validator requires an admin and requires both requested and current order status to be `Дууссан`.
- The RPC arguments are assembled server-side from the normalized order ID, resolved owner ID, authenticated user ID and validated date. Request-body `actorUserId` / `ownerUserId` are not used.
- The route's default handler creates the Supabase client with `SUPABASE_SECRET_KEY`; therefore the RPC is a privileged entry point and cannot rely solely on the preceding HTTP route checks.
- The route maps the RPC result to `amount`, `alreadyPaid` and `incomeRecorded`. A mocked unit test verifies the route argument mapping, but does not execute the database function.

### Important unresolved questions

1. Does the RPC independently verify that the actor is an active admin of the supplied company, and that the supplied owner is the canonical owner of the order?
2. Does it reject direct employee/service-role invocation that bypasses the HTTP handler's admin-only guard?
3. Does it lock the order and make the remaining-income insert, balance reset and required history event atomic?
4. Does the already-paid branch avoid creating a second ledger or audit event under concurrent calls?
5. Are function ownership, SECURITY mode, fixed search_path and EXECUTE grants sufficiently restrictive?

The RPC body and exact deployed grants are absent from repository evidence. These are unknowns, not confirmed defects.

### Test coverage interpretation

Existing `tests/update-order-status-handler.test.js` proves only route-level preconditions and server-side argument derivation using a mock client. It does not prove database-side authorization, direct RPC restrictions, cross-company protection, idempotency, concurrency, transaction rollback or exactly-once history. The 10 `BAL-RPC` cases in `docs/PRIVILEGED_PAYMENT_RPC_AUTHORIZATION_TEST_MATRIX_2026-12-23.md` are the required database integration contract.

No application code, schema, database, production setting or deployment was changed.


## 10. CI verification for finance owner-scope audit tripwire (2026-12-23)

The static test added in commit `ab91070dace29eb0425102af49a875fa2c9c32f8` was included in the branch's `tests/*.test.js` Node test command and the `Multi-company contract tests` workflow completed successfully.

Verified GitHub Actions run #346 on branch `company-foundation-isolated-rehearsal`:
- `node-tests`: success. Steps included locked dependency installation, dependency-tree verification, production dependency audit, API/library syntax checks, and all Node contract/security tests.
- `postgres-privilege-rehearsal`: success. All configured synthetic PostgreSQL rehearsals completed, including the hybrid company finance RLS rehearsal and payment/order atomicity and idempotency rehearsals.
- Overall workflow: `success`.

Run: https://github.com/ebi02060808/mongol-metal-ai/actions/runs/51240958906

Interpretation boundary:
- This confirms the repository's current Node test suite and synthetic PostgreSQL rehearsal suite passed at commit `ab91070`.
- The owner-scope test is a static audit tripwire: it confirms the known split between session-user finance filtering and company-owner order filtering remains explicitly detected. It does not fix that split.
- Synthetic SQL rehearsals run against a disposable PostgreSQL 17 service. They do not execute the recovered production schema or the actual deployed payment RPC definitions.
- This CI result is not production approval and does not remove the schema-recovery blocker. No production Supabase connection, production write, Meta live call, QPay live call or deployment occurred.
