# QPay storage schema and test rehearsal (design only)

## Scope

Mongol Metal only. This is a proposal, not a migration. It must not be run against production.

## Proposed records

- `qpay_invoice_intents`: one local payment request per stable request UUID, scoped by owner and actor. Stores order, exact MNT amount, sender invoice number, QPay invoice ID, status, expiry, and verified payment reference.
- `qpay_callback_receipts`: deduplicates provider callback notifications and stores minimal verification/audit metadata.
- Existing `finance_entries`, order balances, and `order_history` remain the accounting source of truth. A QPay invoice intent is not itself income.

## Important constraints

1. Stable request ID is unique per owner + actor. Same ID with changed order or amount must conflict.
2. QPay invoice ID and verified provider payment ID must be unique.
3. Callback event key is unique per invoice intent where QPay supplies a stable event key.
4. A callback is only a trigger to verify; it cannot directly mark an invoice paid.
5. A verified payment must be written to finance, order balance, history, and the idempotency receipt in one atomic transaction.
6. Existing manual payment APIs remain untouched.
7. No broad browser-role grants. Server-side authorization must validate owner, actor, order, and payment permission.
8. Refunds, late payments, reconciliation, and eBarimt remain separate design items.

## Files

- `docs/QPAY_STORAGE_SCHEMA_DRAFT.sql`: proposed DDL, clearly marked not for production.
- `tests/sql/qpay-storage-rehearsal.sql`: TEMP-table-only PostgreSQL rehearsal with rollback.
- `lib/qpay-invoice-contract.js` and `tests/qpay-invoice-contract.test.js`: pure contract and unit tests.

## Before an implementation migration

- Inspect exact deployed types, constraints, ownership, RLS, grants, and existing indexes.
- Confirm order ownership/assignment and actor permission rules.
- Design a single atomic server-side RPC for verified payment + finance + balance + history + idempotency.
- Add concurrency tests for duplicate callbacks and simultaneous verification.
- Review indexes and retention policy.
- Obtain explicit approval before any production migration or deployment.
