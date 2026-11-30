# Messenger event receipt and duplicate-processing contract

Branch: `messenger-webhook-event-contracts`

## Purpose

`lib/messenger-event-receipt.js` makes a pure, fail-closed decision about whether a normalized Messenger event is new or has already been received by the same company and Page connection.

The helper requires a trusted, server-resolved Page connection and scopes receipt matching by the composite identity:
- company ID;
- Page connection ID;
- stable provider event key.

It rejects inactive connections/companies, Page or recipient mismatches, missing stable event keys, malformed inputs, and ambiguous duplicate receipt rows. A receipt belonging to another company or Page connection is not considered a duplicate for this tenant.

## Critical database requirement

This helper is only a decision function. It does not make concurrent webhook delivery safe by itself. Production persistence must enforce a database UNIQUE constraint on the equivalent tuple, for example:

`(company_id, page_connection_id, provider_event_key)`

The webhook must attempt an atomic insert/upsert and treat a uniqueness conflict as an already-received event. A prior SELECT followed by INSERT is not sufficient because two concurrent deliveries can both pass the SELECT.

The receipt row should be inserted before business side effects, with a controlled status lifecycle such as `received`, `processing`, `processed`, and `failed_retryable`. Retry policy and stale-processing recovery must be explicitly designed. Do not mark an event processed before its business transaction succeeds.

## Required production sequence

1. Verify Meta's HMAC signature against the exact raw request bytes.
2. Normalize events and retain only required metadata.
3. Resolve the Page ID to exactly one active Page connection and active company using trusted database rows.
4. Apply this helper's decision.
5. Persist atomically under the unique company/Page/provider-key tuple.
6. Process the event with company-scoped reads and writes in a transaction or idempotent workflow.
7. Send replies using only the Page-specific credential associated with the resolved connection.

Events without a stable Meta event identifier are rejected by this helper for business processing; a separate event-type-specific deduplication strategy is required before safely enabling those event types.

## Tests and limitations

`tests/messenger-event-receipt.test.js` checks new events, same-tenant duplicates, cross-company and cross-Page isolation, inactive mappings, Page mismatch, missing stable keys, ambiguous receipt rows, and malformed inputs.

These are synthetic unit tests. They do not validate PostgreSQL constraints, concurrent transactions, Supabase RLS, Vercel runtime, Meta delivery, or live company data.

## Non-actions

No database schema, migration, RLS policy, production webhook, Meta configuration, Page token, storage object, customer data, or deployment was changed. This helper is not wired into `api/webhook.js`.
