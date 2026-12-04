# Messenger Event Receipt — Idempotency Design Notes

**Status:** contract and isolated PostgreSQL rehearsal only. This is not connected to the production webhook or Supabase.

## What is covered

- The normalized event key is Page-scoped: `page:<pageId>:message:<Meta mid>`.
- A receipt is considered duplicate only within the same trusted Page connection.
- The isolated PostgreSQL rehearsal enforces a unique constraint on `(page_connection_id, provider_event_key)`.
- `INSERT ... ON CONFLICT DO NOTHING` claims a key once, including when concurrent deliveries race at the database constraint.
- The same provider key on a different Page connection remains a separate event.
- A conflicting retry cannot overwrite the original company binding.
- The rehearsal covers explicit receipt states: `received`, `processing`, `processed`.

## Important limits

1. The current stable key is available for message events only when Meta supplies `message.mid`.
2. Postback, delivery, read, referral, opt-in, and message events without `mid` currently have no stable key in the normalizer. The receipt helper rejects events without a stable key. Do not fabricate a unique key from sender ID and timestamp; two legitimate events can share those values.
3. Therefore, do not run non-idempotent order creation, photo creation, payment, or other business actions for an event until its deduplication contract is defined.
4. The pure JavaScript helper is a decision contract, not a database lock. Only the database unique constraint can arbitrate concurrent webhook deliveries reliably.
5. A receipt row and an order write should be committed in one database transaction (for example, a carefully permissioned RPC) when both are database effects. A read-then-insert sequence in application code is race-prone.
6. External effects such as sending a Messenger reply or uploading a PDF cannot be made atomic with a PostgreSQL transaction. Use a transactional outbox with a unique effect key, bounded retries, and observable failure state; do not mark the entire event complete before required effects have been durably queued.
7. Define recovery for stuck `processing` receipts before rollout: lease/claim timestamp, attempt count, retryable vs terminal errors, and an operator-visible dead-letter path. Never blindly replay an event whose order or outbound side effect may already have happened.

## Suggested receipt record (design only)

- `company_id`: trusted company resolved from the active Page connection.
- `page_connection_id`: immutable Page connection identity.
- `provider_event_key`: stable, Page-scoped provider key.
- `status`: received / processing / processed / failed.
- `received_at`, `processing_started_at`, `processed_at`.
- `attempt_count`, `last_error_code` (sanitized code only).
- Optional `outbox_id` or link to a durable outbox record.

Do not store raw webhook payloads, customer message text, Page access tokens, App Secret, or unnecessary sender identifiers in the receipt row.

## Production integration gates

Before using this design in the real webhook:

- Create and review the schema, foreign keys, unique constraint, RLS, and service-role grants in an isolated database first.
- Resolve the Page ID to exactly one active company/Page connection using trusted server-side rows.
- Verify the request HMAC before JSON parsing and preserve body-size limits.
- Claim the event key atomically before business writes; reject unknown, inactive, duplicate, or revoked Page connections without falling back to the global legacy Page token.
- Scope every read/write by trusted company and Page connection.
- Add tests for two companies, retries, concurrent claims, failures between database and external effects, and legacy Mongol Metal regression behavior.
- Obtain explicit approval before any production migration or deployment.

## Test command

The branch CI runs:

- `node --test tests/*.test.js`
- `tests/sql/privilege-rehearsal.sql`
- `tests/sql/messenger-event-receipt-rehearsal.sql`

These tests use synthetic data and an ephemeral PostgreSQL service. They do not connect to live Supabase, Meta, or Vercel.
