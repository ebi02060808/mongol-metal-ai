# Meta webhook raw-body request adapter tests

Date: 2026-11-30  
Branch: `multi-company-foundation`

## Added adapter

`lib/meta-webhook-request.js` is a pure request adapter for the future webhook route:

1. Requires a raw async request stream; it never trusts an already-parsed `req.body`.
2. Requires `x-hub-signature-256`.
3. Checks Content-Length when present and enforces a streaming byte limit (default 1 MiB).
4. Collects the exact Buffer/Uint8Array chunks without JSON reserialization.
5. Verifies HMAC through `verifyMetaWebhookSignature`.
6. Parses JSON only after the signature passes.

It returns structured outcomes (401 signature failure, 413 oversized body, 400 malformed/raw-body/JSON failure) and performs no database, Meta, logging, or response side effects.

## Synthetic request tests

`tests/meta-webhook-request.test.js` covers chunked raw bytes, signature-before-JSON ordering, signed malformed JSON, missing signature, predeclared and streamed oversize bodies, no raw stream despite a parsed body, malformed Content-Length, decoded-string stream chunks, and wrong secret.

These tests use Node's in-memory Readable stream. They are adapter contract tests, not proof that Vercel delivers the production request stream in the same form.

## Vercel route integration requirements (not performed)

Before wiring this into `api/webhook.js`:

- Configure the route with `export const config = { api: { bodyParser: false } }` (or the currently supported equivalent for the deployed Vercel runtime).
- Confirm the deployed runtime exposes an unconsumed Node request stream and preserves raw bytes.
- Test an actual Vercel preview route with valid/invalid signatures and a bounded request body, with all downstream processing disabled.
- Do not fall back to `req.body`, JSON.stringify, or a global signature bypass.
- Only after the route-level preview test passes, explicitly review and approve the production webhook integration.

## Not changed

The existing `api/webhook.js` is untouched. No live endpoint, Meta setting, app secret, Page token, Supabase table, customer data, Vercel deployment, or production workflow was changed.
