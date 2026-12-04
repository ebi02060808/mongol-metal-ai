# Messenger transactional outbox contract

This document defines a design contract only. The helper and tests are pure/synthetic: they do not create a production table, send a Messenger message, access Supabase, or change deployment configuration.

## Why an outbox is needed

A database transaction cannot atomically commit PostgreSQL changes and a Meta Graph API request. The safe shape is:

1. Verify the raw webhook request signature and resolve the recipient Page to exactly one active company/Page connection.
2. In one database transaction, claim the stable event receipt, apply the business change, and insert one or more outbox rows.
3. Commit the transaction.
4. A worker claims pending outbox rows using a short database transaction and a lease (typically `FOR UPDATE SKIP LOCKED`).
5. The worker resolves the active Page connection and obtains its Page-specific credential at send time from trusted server-side storage. The credential is never copied into the outbox payload.
6. Call Meta outside the database transaction.
7. Persist success or a classified failure in a separate transaction.

If the event transaction rolls back, neither the business change nor the outbox row should remain. If it commits, the worker can retry the external effect independently.

## Identity and uniqueness

The pure helper creates a deterministic key from:

- company ID
- Page connection ID
- event receipt ID
- effect type
- recipient ID

The production database should enforce a unique constraint on the same logical scope. This prevents two concurrent workers or repeated business logic from creating duplicate intents for the same effect. A different Page connection has a separate key, even if the receipt/effect/recipient values otherwise match.

The helper's key is a contract, not a concurrency lock. The database unique constraint and transaction are authoritative.

## Payload and credential boundary

Outbox payloads may contain only the minimum intended outbound content or stable attachment references needed by the worker. Do not store:

- Page access tokens or encrypted token values
- Meta app secrets or authorization headers
- passwords, private keys, or credentials
- raw inbound webhook payloads
- unnecessary customer data

The pure helper rejects credential-like field names recursively. This is a guardrail, not a substitute for server-side schema validation and code review.

At send time, the worker must re-check that the company is active and the Page connection is active and still belongs to that company. It must never select a global `PAGE_ACCESS_TOKEN` for a multi-tenant send.

## Lifecycle

Suggested states:

- `pending`: committed and ready to be claimed
- `processing`: leased by one worker; attempt count incremented
- `sent`: Meta accepted the send and the worker recorded success
- `retryable_failed`: a transient failure; retry after `next_attempt_at`
- `dead_letter`: permanent failure or retry limit reached; requires review

A lease expiry permits recovery of work abandoned by a crashed worker. Recovery must use a bounded retry policy and preserve attempt/error metadata. Use structured error codes, not raw tokens, request headers, or full sensitive API responses.

The helper models explicit claim, success, retryable-failure, and dead-letter transitions. It does not implement database locking, lease recovery, exponential backoff, or the worker itself.

## Delivery semantics and duplicate risk

A database outbox provides durable at-least-once dispatch attempts; it does not guarantee exactly-once delivery to a recipient. Some Meta send requests may succeed remotely while the network response is lost. Retrying such an ambiguous request can send a duplicate because the external API may not provide an idempotency key for that operation.

Before enabling retries for each effect type, define:
- which Meta response constitutes accepted delivery
- how timeouts and connection resets are classified
- whether an operation supports a provider idempotency mechanism
- whether duplicate sends are acceptable or need an operator review state
- a maximum attempt count and backoff schedule

Do not blindly retry an ambiguous send as though it were certainly rejected.

## Production gates (not completed)

Before production implementation:
- review the table schema, foreign keys, unique constraints, indexes, RLS, grants, and service-role access in isolation
- prove atomic event receipt + business write + outbox insert behavior
- prove concurrent claims cannot lease the same row
- prove expired-lease recovery and retry limits
- verify every send is Page-scoped and uses the current active connection credential
- test credential redaction and logs, Meta failures, timeouts, and ambiguous outcomes
- regression-test existing single-tenant Mongol Metal order, quote PDF, and quick-reply workflows
- obtain explicit approval before any production migration, Meta configuration change, or deployment

No production Supabase schema/data/permissions, Meta settings/tokens, or Vercel deployment were changed for this contract.
