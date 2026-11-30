# Meta webhook signature verification contract

Date: 2026-11-30  
Branch: `multi-company-foundation`

## Added pure helper

- `lib/meta-webhook-signature.js` verifies Meta's `X-Hub-Signature-256` format using Node's `node:crypto` HMAC-SHA256 and `timingSafeEqual`.
- It requires a non-empty app secret, a non-empty Buffer/Uint8Array raw body, and a correctly formatted `sha256=` hexadecimal digest.
- It returns `false` for missing or malformed inputs; it does not throw for ordinary invalid input.
- The helper accepts only the raw bytes supplied by its caller. It does not read request streams, parse JSON, retrieve secrets, log data, call Meta, or access Supabase.
- The app secret must be read from a server-only environment/secret manager by the future route. Never hardcode it or pass it from a client.

## Tests

`tests/meta-webhook-signature.test.js` uses synthetic test-only secrets and covers:

1. Valid signature.
2. Wrong app secret.
3. Body changed after signing (proves byte-exact matching).
4. Uint8Array input.
5. Missing signature.
6. Wrong algorithm prefix.
7. Malformed/truncated digest.
8. Missing/empty app secret.
9. Missing, non-byte, and empty body.
10. Tampered digest.

These are unit tests of the cryptographic helper, not an integration test against Meta.

## Required route integration contract (not implemented)

The production webhook must:

1. Disable automatic body parsing for the route (for example, the Vercel Node API route configuration).
2. Read the request stream exactly once into a bounded Buffer, enforcing a strict maximum request size.
3. Read the `x-hub-signature-256` header and server-only Meta App Secret.
4. Call `verifyMetaWebhookSignature({ rawBody, signature, appSecret })` before JSON parsing, Page lookup, database access, logging, or any side effect.
5. Reject invalid/missing signatures with an authorization response and no processing side effects.
6. Only after successful verification, parse the same raw bytes as JSON and validate the webhook shape.
7. Never log raw body, signature, app secret, access tokens, or message content.

The exact Vercel runtime behavior and raw-body stream handling must be confirmed with a route-level test before wiring the helper into `api/webhook.js`. Do not parse and then re-serialize JSON for signature verification: whitespace, key order, and encoding changes alter the signed bytes.

## Not changed

No production webhook route, environment variable, Meta app setting, Page token, database schema, RLS policy, customer data, or deployment was changed. The helper is not wired to production traffic. A passing unit suite does not prove the live webhook is protected.
