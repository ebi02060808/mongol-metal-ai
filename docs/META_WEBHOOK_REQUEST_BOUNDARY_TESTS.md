# Meta webhook raw-request boundary tests

Branch: `multi-company-foundation`

## Added

- `lib/meta-webhook-request.js` reads a Node/Vercel request stream once, preserves exact bytes, and enforces a configurable byte limit (default 1 MiB).
- `tests/meta-webhook-request.test.js` covers exact byte preservation across chunks, Uint8Array chunks, size boundaries, oversized streamed bodies, Content-Length validation, invalid chunk types, non-stream inputs, invalid limits, and empty streams.
- The CI workflow includes this test file and helper.

## Required use by a future route

1. Configure the Vercel API route to disable automatic body parsing.
2. Call `readMetaWebhookRawBody(req)` before any JSON parsing.
3. Verify `X-Hub-Signature-256` over the returned Buffer using `verifyMetaWebhookSignature`.
4. Reject invalid signatures before parsing JSON or performing database, Messenger, logging, or other side effects.
5. Parse the same Buffer only after successful verification.

The helper does not itself authenticate Meta, parse JSON, handle HTTP responses, or guarantee that Vercel's runtime is configured for raw streams. Its tests use synthetic async-iterable request objects, not a live Vercel deployment. The production `api/webhook.js` remains unchanged and is not protected by these helpers yet.

## Safety boundary

No production API route, environment variable, Meta setting, token, Supabase schema/data, storage, or deployment was changed. No paid service was added.
