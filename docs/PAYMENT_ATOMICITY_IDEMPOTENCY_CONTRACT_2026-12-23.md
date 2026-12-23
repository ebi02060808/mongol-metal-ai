# Payment Atomicity and Idempotency Contract — 2026-12-23

Branch: `company-foundation-isolated-rehearsal`

Status: design and test contract only. This document does not define production SQL and must not be implemented against an unrecovered schema.

## 1. Scope and evidence

Static source review covered:
- `api/receive-order-payment.js`
- `api/update-order-status.js`
- The existing synthetic payment idempotency and atomicity SQL rehearsals.

No production Supabase connection, query, write, migration, deployment, Meta live call or QPay live flow occurred.

Observed application paths:
- Assigned employee receipt calls `receive_assigned_order_payment`, passing order, authenticated actor, amount, date and description. The route does not accept or pass an idempotency key.
- Order confirmation reads existing order-linked income, then updates an existing row or inserts a new one, and separately updates the order.
- Completion reads existing income, checks for a remaining-income row, conditionally inserts it, and separately updates the order.
- Payment-history events are inserted after the order update. Some history failures are logged but do not fail the request.
- The trigger-created status history actor is looked up and patched separately on a best-effort basis.

The actual RPC bodies, exact current schema, grants, RLS expressions and trigger definitions are not present in the repository evidence. Therefore no production SQL or schema-specific implementation is prescribed here.

## 2. Required hybrid-finance invariants

1. **Company ledger, employee attribution:** each committed finance event belongs to the correct company ledger and records the authenticated actor. The actor must be derived/validated server-side, not trusted from a client-supplied identity.
2. **Single business event, single financial effect:** retrying the same logical payment request must not create a second income row or alter the balance twice.
3. **Idempotency key scope:** a stable request key must be scoped to the authenticated actor and company (and, where appropriate, operation type). The database must retain enough canonical request data and result data to recognize a replay.
4. **Payload mismatch:** reusing the same key with a different order, amount, date, or other financially material field must return a conflict and must not mutate financial state.
5. **Atomic state transition:** finance entry, order balance/status mutation and required audit-history event must commit together or roll back together.
6. **Concurrent balance safety:** two distinct valid payments against one order must serialize/lock the relevant order state and must not over-collect beyond the permitted balance unless an explicitly authorized overpayment policy exists.
7. **Audit completeness:** a successful financial mutation must have exactly one corresponding trusted audit event. A failed transaction must leave neither a financial row nor a success audit event.
8. **Correction semantics:** any correction to a previously recorded payment must be explicit and auditable. Do not silently overwrite a real receipt in a way that destroys its original actor, amount or history. Product owner must confirm whether a correction is a reversal plus replacement or an audited amendment.
9. **Company boundary:** neither the order nor finance row may be linked across companies, even when an actor has access to more than one company.
10. **Permission enforcement:** the database operation must validate active membership and the precise capability for the requested operation. Browser checks alone are not authorization.

## 3. Proposed operation boundaries (not SQL)

Prefer narrowly scoped database operations, with one transaction per logical action:

### A. Record assigned employee payment
Input should include:
- order identifier
- authenticated actor identity (validated against the database session/context)
- amount, date and payment details
- client-generated stable idempotency key

The operation should:
- resolve company and order ownership from trusted database records;
- validate actor membership, assignment and payment capability;
- claim or retrieve the idempotency record;
- lock the order/balance row;
- validate amount against the current outstanding balance and the approved payment policy;
- insert exactly one finance event and exactly one payment-history event;
- update the order balance in the same transaction;
- persist the canonical result for replay.

### B. Confirm order with initial payment
The current admin path may update a prior income row. Before changing this behavior, the product owner must decide whether confirmation is a new receipt, a correction of an earlier receipt, or merely classification of an existing receipt. The database contract must preserve the original financial event and its audit trail. Confirmation status, balance and any new/corrected financial event must be atomic.

### C. Complete order with remaining payment
The operation should lock the order, recompute outstanding balance from trusted ledger rows, validate the received amount and unpaid remainder, then commit the remaining income event, final order state and required audit event together. A repeated request must replay the stored result or return a safe already-completed response without another financial effect.

## 4. Required disposable-database tests

Run only after exact schema/migrations, grants, RLS, RPCs and triggers have been recovered and restored into a disposable Supabase-compatible environment.

| Test | Setup | Required assertion |
|---|---|---|
| Same-key retry | Submit identical request twice, sequentially | One finance event, one balance mutation, one audit event; second response matches stored result |
| Same-key concurrent retry | Two DB sessions submit same actor/company/key simultaneously | Exactly one committed financial effect; both callers receive deterministic replay/conflict outcome |
| Same key, changed payload | Reuse key with changed amount/order/date | Conflict; no second write and no balance change |
| Distinct valid installments | Two different keys, serialized against same order | Both valid receipts recorded once; balance equals ledger calculation |
| Competing over-balance payments | Two sessions attempt amounts whose sum exceeds outstanding | At most the allowed total is accepted; no negative/incorrect balance |
| Cross-company order | Actor submits order from another company | Denied; no finance, order or history mutation |
| Revoked capability | Remove payment capability before request | Denied by database operation; no mutation |
| Finance insert failure | Inject failure after operation begins | Full rollback, including order and history |
| History insert failure | Inject failure at audit write | Full rollback; no success response |
| Order update failure | Inject failure after finance insert attempt | Full rollback; no orphan finance event |
| Trigger interaction | Exercise actual recovered order-history trigger | Exactly one status event with correct actor; no duplicate manual/trigger event |
| Replay after completion | Retry original key after order has completed | Stored result or safe completed response; no duplicate income |
| Correction workflow | Amend/reverse a previously recorded receipt | Original event remains auditable; correction has actor and reason |

Capture row counts and before/after ledger, balance and history state for each test. Include both sequential and true two-session concurrency tests; a single-session simulation is insufficient.

## 5. Acceptance criteria

Do not sign off until:
- exact schema and migration history are recovered or independently reconstructed and verified;
- RLS, grants, function ownership, SECURITY mode, search_path and Auth identity behavior are inspected;
- actual RPC definitions are tested in the disposable restore;
- all tests above pass, including concurrent sessions and injected failures;
- the dashboard and API paths call the approved atomic operations consistently;
- no direct browser write can bypass the intended hybrid company/actor policy;
- the test run is linked to the exact source commit and disposable schema revision.

## 6. Explicit safety boundary

This is a contract and test plan, not authorization to alter production. Do not connect to production Supabase, apply migrations, change live RLS/RPCs, deploy, call Meta live APIs or execute QPay flows under the existing approval. Any such activity requires separate explicit approval.
