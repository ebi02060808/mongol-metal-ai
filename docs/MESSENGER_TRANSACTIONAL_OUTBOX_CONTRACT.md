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
7. Persist success or a classified failure in a separate transaction, but only while the worker still owns the lease.

If the event transaction rolls back, neither the business change nor the outbox row should remain. If it commits, the worker can retry the external effect independently.

## Identity and uniqueness

The pure helper creates a deterministic key from company ID, Page connection ID, event receipt ID, effect type, and recipient ID. The production database should enforce a unique constraint on the same logical scope. This prevents duplicate intents for the same effect. A different Page connection has a separate key.

The helper's key is a contract, not a concurrency lock. The database unique constraint and transaction are authoritative.

## Payload and credential boundary

Outbox payloads may contain only the minimum intended outbound content or stable attachment references needed by the worker. Never store Page access tokens, encrypted tokens, Meta app secrets, authorization headers, passwords, private keys, raw inbound webhook payloads, or unnecessary customer data.

The pure helper rejects credential-like field names recursively. This is a guardrail, not a substitute for server-side schema validation and code review.

At send time, the worker must re-check that the company is active and the Page connection is active and still belongs to that company. It must never select a global `PAGE_ACCESS_TOKEN` for a multi-tenant send.

## Worker claim, lease and stale-worker fencing

Each successful claim must set both a lease expiry and a fresh, unpredictable lease token. The token is an ownership/fencing value, not a Meta credential. Store it only in the protected outbox row and worker memory; never log it or expose it to a browser.

- A worker claims a bounded batch in a short transaction using `FOR UPDATE SKIP LOCKED`, then commits before making network calls.
- Pending and due retryable rows may be claimed. An expired processing lease may be reclaimed only after the database confirms expiry.
- Reclaiming replaces the lease token and increments the attempt count.
- Every completion update (`sent`, `retryable_failed`, or `dead_letter`) must include a compare-and-set predicate for the current lease token and processing status.
- If the update affects zero rows, the worker lost ownership and must not overwrite the newer worker's state.
- The pure helper models this rule: stale tokens are rejected for success and failure transitions.

The lease token prevents a stale worker from overwriting the database state after recovery. It cannot cancel an HTTP request already in flight. A timeout around the lease boundary can therefore still produce an ambiguous external send; use a suitable lease duration/heartbeat and preserve the duplicate-risk policy below.

## Lifecycle

Suggested states:

- `pending`: committed and ready to be claimed
- `processing`: leased by one worker; attempt count incremented
- `sent`: Meta accepted the send and the current lease owner recorded success
- `retryable_failed`: a transient failure; retry after `next_attempt_at`
- `dead_letter`: permanent failure or retry limit reached; requires review

Lease recovery must be bounded and preserve attempt/error metadata. Apply exponential backoff with a maximum delay and a maximum attempt count. Use structured error codes, not raw tokens, request headers, or full sensitive API responses.

## Delivery semantics and duplicate risk

A database outbox provides durable at-least-once dispatch attempts; it does not guarantee exactly-once delivery to a recipient. Some Meta send requests may succeed remotely while the network response is lost. Retrying such an ambiguous request can send a duplicate because the external API may not provide an idempotency key for that operation.

Classify ambiguous timeouts separately from definite rejection. For effects where a duplicate would be harmful, route ambiguous outcomes to operator review rather than blindly retrying.

## Production gates (not completed)

Before production implementation:
- review the table schema, foreign keys, unique constraints, indexes, RLS, grants, and service-role access in isolation
- prove atomic event receipt + business write + outbox insert behavior
- prove concurrent claims cannot lease the same row
- prove expired-lease recovery replaces the token and stale workers cannot write results
- verify every send is Page-scoped and uses the current active connection credential
- test credential redaction and logs, Meta failures, timeouts, and ambiguous outcomes
- regression-test existing single-tenant Mongol Metal order, quote PDF, and quick-reply workflows
- obtain explicit approval before any production migration, Meta configuration change, or deployment

No production Supabase schema/data/permissions, Meta settings/tokens, or Vercel deployment were changed for this contract.
