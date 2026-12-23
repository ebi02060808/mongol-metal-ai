# Privileged Payment RPC Authorization Test Matrix — 2026-12-23

Branch: `company-foundation-isolated-rehearsal`

Status: proposed verification contract only. This document does not assert that the current RPC passes these tests, and does not authorize production or schema changes.

## Purpose and trust boundary

`api/receive-order-payment.js` calls `receive_assigned_order_payment` using a server-side privileged Supabase client. The route authenticates the bearer token and checks the employee role and `can_receive_payments` flag, but it does not use the loaded `owner_user_id` in the RPC arguments. Ordinary table RLS must not be assumed to protect a privileged RPC.

The actual RPC definition is not present in the repository evidence. Before implementation or sign-off, recover its exact function body, owner, SECURITY mode, search_path, EXECUTE grants, dependent triggers and table policies. Do not recreate a guessed function from its signature.

## Actors and synthetic fixture

Create two isolated tenants:

- Company A: owner A; admin A; employee A1 assigned to order A1; employee A2 not assigned to order A2.
- Company B: owner B; admin B; employee B1 assigned to order B1.
- Each company has separate orders, ledger entries and payment history.
- Provide employee records with capability enabled, disabled, revoked, missing and stale owner mapping.
- All IDs and financial data must be synthetic. Run with independent authenticated users and independent database sessions.

## Required authorization and integrity cases

| ID | Request / condition | Expected result |
|---|---|---|
| RPC-A01 | Valid employee A1, capability enabled, assigned to A1 order, valid amount | One payment recorded in Company A; actor attributed to A1 |
| RPC-A02 | Employee capability disabled | Denied; no finance, order or history mutation |
| RPC-A03 | Employee role absent, admin role presented to employee-only endpoint | Denied by the route's documented role contract |
| RPC-A04 | Employee A2 has payment capability but is not assigned to target A2 order | Denied unless a separately approved assignment exception exists |
| RPC-A05 | Employee A1 submits Company B order ID | Denied; no Company B data disclosed or changed |
| RPC-A06 | Caller tampers with actor ID in request body | RPC uses verified actor identity; forged actor ignored or rejected |
| RPC-A07 | Caller tampers with owner/company ID | RPC resolves canonical owner from trusted membership; caller-supplied scope ignored or rejected |
| RPC-A08 | Employee membership is removed or disabled after token issuance | Denied based on current trusted membership state |
| RPC-A09 | Payment capability is revoked after token issuance | Denied based on current capability state |
| RPC-A10 | Owner mapping is null, stale, self-conflicting or ambiguous | Safe denial; never silently create an actor-owned parallel ledger |
| RPC-A11 | Amount is zero, negative, malformed, excessive precision or exceeds remaining balance | Rejected; balances and ledger unchanged |
| RPC-A12 | Same idempotency key and same normalized payload retried | Return the original logical result; exactly one payment event |
| RPC-A13 | Same idempotency key reused with a different order, amount or date | Conflict response; no second mutation |
| RPC-A14 | Two independent sessions submit the same key concurrently | Exactly one logical payment; both responses reconcile to the same result |
| RPC-A15 | Two distinct concurrent requests together exceed remaining balance | No overpayment; final balance never negative |
| RPC-A16 | Failure injected after ledger insert but before order/history update | Full transaction rollback; no partial finance/order/history state |
| RPC-A17 | Successful payment with audit/history trigger active | Exactly one intended audit event with immutable authenticated actor |
| RPC-A18 | Client retries after timeout where server committed but response was lost | Retry returns prior result; no duplicate payment |
| RPC-A19 | Direct RPC invocation by a role without intended EXECUTE permission | Database denies execution |
| RPC-A20 | Function search_path/object shadowing attempt | Function resolves only trusted schema-qualified objects; no attacker-controlled object execution |

## Assertions for every case

1. Assert HTTP/RPC status and response body without exposing SQL internals or cross-company record existence.
2. Assert ledger row count and exact amount before and after.
3. Assert order balance/status before and after.
4. Assert payment history/audit event count and actor identity.
5. Assert no Company B row or aggregate is visible to Company A.
6. For every denied request, prove all relevant tables remain unchanged.
7. For idempotency and concurrency cases, use independent sessions and synchronize the requests; sequential replay alone is insufficient.

## Route tests versus database integration tests

- Route unit tests can verify bearer-token handling, trusted actor derivation, input validation, RPC name/argument mapping, generic errors and response mapping.
- Route mocks cannot prove RPC authorization, service-role privilege boundaries, row-level security, transaction rollback, unique constraints or concurrent behavior.
- Database integration tests must run against a disposable restore of the recovered schema and actual function definitions. Include authenticated Supabase Data API tests as well as server-side privileged RPC tests.
- Synthetic temporary-table rehearsals are useful design checks, but must not be reported as evidence that the deployed RPC passes this matrix.

## Evidence gate

Do not mark any RPC-A case as passed until the exact function definition and grants have been recovered and the case has executed against the disposable restored schema. Record test command, schema revision, fixture, result, and database state assertions. A source signature, a mocked route test, or a successful synthetic rehearsal is not sufficient.

No production Supabase connection, production read/write, application code change, deployment, Meta live call or QPay live flow is part of this test plan.


## Second privileged RPC path: completed-order unpaid balance

The route `api/update-order-status.js` also constructs a Supabase client with `SUPABASE_SECRET_KEY` and calls `mark_order_unpaid_balance_paid`. Unlike the employee receipt route, its HTTP handler requires an admin for `markUnpaidBalancePaid`, resolves `ownerUserId = admin.owner_user_id || user.id`, fetches the order within that owner scope, and passes both the resolved owner and authenticated actor to the RPC. These route checks are useful but do not prove the privileged function itself is safe when invoked directly.

Add the following independent database/RPC cases:

| ID | Direct RPC / route scenario | Expected result |
|---|---|---|
| BAL-RPC-01 | Company A admin marks a completed Company A order's remaining balance paid | Exactly one remaining-income record; order balance becomes zero; actor is the authenticated admin |
| BAL-RPC-02 | Employee directly invokes the RPC or calls the route | Denied; no data changes |
| BAL-RPC-03 | Company A admin supplies Company B order ID and Company A owner ID | Denied; no Company B disclosure or mutation |
| BAL-RPC-04 | Caller supplies a forged actor UUID | Rejected or ignored; actor is verified from trusted server context, not arbitrary caller input |
| BAL-RPC-05 | Caller supplies forged owner UUID | Denied; RPC verifies canonical order/company ownership rather than trusting the supplied owner |
| BAL-RPC-06 | Order is not in completed status | Denied; no income or balance mutation |
| BAL-RPC-07 | Balance is already zero / payment already recorded | Idempotent response; no second income or history event |
| BAL-RPC-08 | Two sessions invoke the operation concurrently | One logical settlement and one audit event only |
| BAL-RPC-09 | Failure injected while recording income or clearing balance | Entire operation rolls back |
| BAL-RPC-10 | Caller role lacks EXECUTE grant | Database denies direct execution |

The route unit tests currently cover admin-only access, completed-order preconditions, and server-derived owner/actor RPC arguments. They mock the RPC result; they do not validate its body, grants, atomicity, duplicate behavior, or direct invocation boundary.

## Shared service-role trust-boundary rule

Both routes instantiate a client with `SUPABASE_SECRET_KEY`. Treat both RPCs as privileged entry points. The database contract must not rely solely on HTTP route guards. Recover and test the actual function definitions, owners, SECURITY mode, search_path, grants, and all data mutations before claiming either RPC enforces the hybrid company-finance model.
