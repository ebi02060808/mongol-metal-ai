# Meta Webhook Request Boundary Test Review — 2026-12-06

## Scope

This review adds isolated tests for the existing Meta webhook request boundary. It does not refactor the main event handler or alter event dispatch, Supabase access, Messenger sends, storage, credentials, production configuration, or tenant behavior.

## Existing implementation inspected

- `lib/meta-webhook-handshake.js` contains a pure GET handshake decision. It accepts only the exact `subscribe` mode and exact non-empty configured verification token, and returns the challenge without side effects.
- `api/webhook.js` delegates GET verification to that helper.
- `lib/meta-webhook-request.js` reads the raw request stream with a 1 MiB default limit, verifies `x-hub-signature-256` against the exact raw bytes, and parses JSON only after successful signature verification.
- `api/webhook.js` already exports Vercel route configuration `api.bodyParser: false`, which is required so the POST handler can read the raw stream for signature verification.
- `api/webhook-signature-probe.js` is a non-production-only diagnostic route; it returns metadata only and has no database, storage, or Messenger side effects.

## Added tests

File: `tests/meta-webhook-request-boundary.test.js`

Six isolated tests cover:
1. GET handshake accepts only exact subscribe mode and token.
2. POST accepts a valid HMAC over the exact raw bytes and returns parsed JSON.
3. Invalid HMAC is rejected before JSON parsing.
4. Missing signature is rejected.
5. Correctly signed malformed JSON is rejected as invalid JSON.
6. Raw request body size limit is enforced.

## CI verification

GitHub Actions run #240:
https://github.com/ebi02060808/mongol-metal-ai/actions/runs/47614454522

- Node contract/security tests: 432 passed, 0 failed.
- JavaScript syntax check: passed.
- Dependency install, dependency tree check, and production dependency audit: passed.
- PostgreSQL privilege/RLS rehearsal job: passed, including the synthetic Messenger and QPay rehearsals.

## Explicit limitations

- These tests exercise the pure handshake and raw-body verifier, not a live Vercel request or a real Meta callback.
- The main `api/webhook.js` event-processing path still uses legacy single-Page/global-token and legacy order/session lookup behavior. This work does not make that route multi-company safe.
- No live Supabase, Meta Graph API, Page token, Storage, or production settings were accessed or changed.
- No deployment was performed.
- Before release, raw-body behavior still needs a non-production Vercel runtime rehearsal with Meta-compatible signed requests. Production deployment and live Meta verification remain separately gated.

## Result

The current route already has the necessary `bodyParser: false` setting and uses the correct verify-before-parse order. The new tests protect these boundaries against regression without changing the large event handler.
