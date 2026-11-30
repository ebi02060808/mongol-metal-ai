# Messenger webhook event normalization contract

Branch: `messenger-webhook-event-contracts`

## Scope

This change adds a pure helper, `lib/meta-webhook-event-normalizer.js`, that converts Meta Page webhook `entry[].messaging[]` items into a minimal event envelope for later routing and dispatch.

The helper:
- requires a Page ID on every entry;
- requires sender and recipient IDs on every messaging event;
- rejects an event when its recipient Page ID differs from its enclosing entry Page ID;
- validates a non-negative safe-integer timestamp;
- classifies message, postback, delivery, read, referral, opt-in, and unsupported event types;
- creates an idempotency key only for a message carrying Meta's stable `message.mid`;
- omits customer message text, attachments, and the raw event object from its result.

Unsupported event types are returned with `processable: false`; downstream code must not execute business actions for them.

## Required downstream order

This helper is not an authorization boundary. A future webhook handler must:
1. verify the raw-body Meta HMAC signature;
2. normalize the payload;
3. resolve each Page ID to exactly one active Page connection and active company;
4. verify that the event recipient ID equals that trusted Page ID;
5. persist the event idempotently under the Page connection/company;
6. only then invoke company-scoped business logic and outbound messaging with that Page's credential.

Do not use sender ID, message text, phone, order number, or event timestamp as a substitute for company/Page authorization. Do not fabricate an idempotency key for events without a stable provider ID.

## Tests and limitations

`tests/meta-webhook-event-normalizer.test.js` covers valid messages, multiple Pages, empty entries, event classification, malformed payloads, missing participant IDs, recipient/Page mismatch, invalid timestamps, privacy of normalized output, and missing provider message IDs.

These are synthetic Node.js unit tests. They do not exercise a live Meta webhook, Vercel runtime, Supabase, RLS, Page tokens, or production data.

## Non-actions

No production webhook behavior, database schema, RLS policy, Meta App setting, Page token, storage object, customer record, or deployment was changed. The helper is not wired into `api/webhook.js`.
