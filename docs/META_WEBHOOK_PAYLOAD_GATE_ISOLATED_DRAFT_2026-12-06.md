# Meta Webhook Payload and Event Selection Boundary — Integration Review — 2026-12-06

## Payload gate integration

- `lib/meta-webhook-payload-gate.js` classifies malformed outer payloads, unsupported object types, missing entry arrays, and malformed Page entries.
- `api/webhook.js` calls the helper after raw-body signature verification and JSON parsing.
- Invalid payloads return HTTP 400. Non-Page objects retain HTTP 200 `EVENT_RECEIVED` acknowledgement. Valid Page entries continue into the existing handler.

## Event-selection boundary

- `lib/meta-webhook-event-selection.js` is a pure selector. It accepts a Page entry and returns only message events or payload-postback events with a sender.
- `api/webhook.js` uses this selector before entering the existing per-event handler.
- The selector has no Supabase, Storage, filesystem, credential, or Meta API dependencies.
- Unit tests cover valid message/postback selection, malformed events, missing sender, unsupported event types, and zero downstream adapter calls when no event is selected.
- Route source tests verify signature validation, payload validation, and event selection are ordered before the legacy per-event Supabase/Messenger operations.

## Verification

GitHub Actions run #250:
https://github.com/ebi02060808/mongol-metal-ai/actions/runs/47615244597

- Node tests: 448 passed, 0 failed.
- API/library JavaScript syntax check passed.
- Exact dependency installation/tree verification and production dependency audit passed.
- PostgreSQL privilege and synthetic RLS rehearsals passed.

## Important limitations

The event selector is a boundary around event eligibility, not a full dependency-injected rewrite of the legacy event handler. The actual handler still directly uses the module-level Supabase client, global Page token, and legacy single-Page/session/order lookups. Route tests are source-order/static integration tests plus pure helper tests; they are not live or runtime-injected Supabase/Meta tests. This work does not make the webhook multi-company safe.

## No live operations

No production Supabase data/schema/settings, Meta Graph API, Page token, Storage, QPay, or Vercel runtime was accessed. No deployment or production configuration change was performed.
