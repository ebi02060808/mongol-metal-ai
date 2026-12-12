# Messenger order reservation key contract — 2026-12-12

## Purpose

Added a pure helper that defines a future immutable order-reservation identity using the tuple:

`(company_id, page_connection_id, draft_id)`

The helper encodes the tuple as JSON to avoid ambiguous delimiter concatenation. It rejects missing, blank, untrimmed, or control-character identifiers.

## Files

- `lib/messenger-order-idempotency.js`
- `tests/messenger-order-idempotency.test.js`

## Tests

- Same tenant/Page/draft produces the same key on retry.
- Different companies or Page connections produce different keys for an otherwise identical draft ID.
- Delimiter-like characters do not create tuple collisions.
- Missing or malformed identifiers are rejected.

## Critical limitations

This is an identity contract only. It does not perform a database reservation, provide concurrency safety, add a unique constraint, or make the current legacy webhook idempotent.

The current legacy `messenger_sessions` model is keyed by `sender_id` alone and does not provide the verified `company_id`, `page_connection_id`, and immutable draft identity required by this helper. Therefore it is intentionally not imported into `api/webhook.js`.

A future implementation must use a database-enforced unique key and a single atomic insert-or-get transaction/RPC. It must also create the order association and notification outbox record transactionally. The exact SQL must wait until the target tables, key types, FK constraints, RLS, and owner semantics are reviewed in a disposable database. No production migration is authorized or included.

## Verification boundary

Unit tests use synthetic identifiers only. No Supabase, Meta, Storage, payment, or deployment operation is performed.
