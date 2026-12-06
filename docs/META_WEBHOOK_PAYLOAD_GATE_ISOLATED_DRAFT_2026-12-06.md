# Meta Webhook Payload Gate — Integration Review — 2026-12-06

## What changed

- `lib/meta-webhook-payload-gate.js` now classifies malformed outer payloads, unsupported object types, missing entry arrays, and malformed Page entries. It also rejects a non-array `messaging` member before the route attempts to iterate it.
- `api/webhook.js` imports and calls the helper immediately after successful raw-body signature verification and JSON parsing.
- Invalid payloads return HTTP 400. Non-Page objects retain the existing HTTP 200 `EVENT_RECEIVED` acknowledgement. Valid Page entries continue into the existing event-processing loop.
- `tests/meta-webhook-payload-gate.test.js` covers the pure contract.
- `tests/meta-webhook-route-payload-gate.test.js` statically verifies that the production route delegates to the helper, that signature verification precedes classification, and that invalid/unsupported payload returns precede Page event iteration.

## Scope and limits

The route-level test is a source-order/static integration test, not a runtime test with injected Supabase and Meta clients. The route still creates its legacy Supabase client at module load and the existing Page processing loop still uses the legacy global Page token and tenant-unsafe data lookups. This change does not make the route multi-company safe, does not alter its event business logic, and does not prove live provider behavior.

The helper is deliberately called only after signature verification succeeds. Invalid payloads and non-Page objects return before the Page event loop, so no event-specific Supabase or Messenger operations are reached by those branches. Module initialization itself remains unchanged.

## Verification

GitHub Actions run #244:
https://github.com/ebi02060808/mongol-metal-ai/actions/runs/47614777410

- Node tests: 436 passed, 0 failed.
- API/library JavaScript syntax check passed.
- Exact dependency installation/tree verification and production dependency audit passed.
- PostgreSQL privilege and synthetic RLS rehearsals passed.

## No live operations

No production Supabase data/schema/settings, Meta Graph API, Page token, Storage, QPay, or Vercel runtime was accessed. No deployment or production configuration change was performed.
