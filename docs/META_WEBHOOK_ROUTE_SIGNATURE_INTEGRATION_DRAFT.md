# Meta webhook signature integration draft

## Scope

This draft adds request-signature verification to `api/webhook.js` on the
`meta-webhook-signature-draft` branch only. It is not deployed and is not
merged into the production branch.

## Request boundary

- Vercel body parsing is disabled for this route with
  `export const config = { api: { bodyParser: false } }`.
- POST requests are read as raw bytes by `readRawWebhookBody`.
- The `X-Hub-Signature-256` header is checked with HMAC-SHA256 against
  `META_APP_SECRET` before JSON parsing or any Messenger/Supabase side effect.
- Missing, malformed, or incorrect signatures are rejected.
- Invalid JSON and malformed payload structure are rejected.
- Request bodies are no longer written to application logs. Only the entry
  count and rejection reason are logged.
- GET webhook verification and the existing Messenger order, photo, and PDF
  handling logic remain otherwise unchanged in this draft.

## Required Vercel environment variable

Before any deployment, configure `META_APP_SECRET` as a server-side Vercel
Environment Variable for the intended deployment environments. Do not place
the value in source code, GitHub commits, chat messages, or client-side
variables. If the variable is absent, signature verification fails closed and
POST requests are rejected.

## Verification status

The existing Node.js contract tests cover raw byte preservation, HMAC
verification, invalid signatures, malformed JSON, and body-size boundaries.
They use synthetic requests and test secrets. They do not prove that a live
Vercel deployment receives the original Meta request bytes, nor do they prove
delivery from Meta.

Before production use, verify in a non-production deployment with Meta's test
webhook delivery:
1. Confirm Vercel passes the raw request stream with body parsing disabled.
2. Confirm a valid Meta-signed POST is accepted.
3. Confirm a changed body or incorrect signature is rejected before side effects.
4. Confirm GET verification still succeeds.
5. Confirm a test order, image attachment, and quote PDF quick reply still work.
6. Confirm no message body or customer data is emitted to logs.

## Explicitly not done

- No production deployment or merge.
- No Supabase schema, policy, data, storage, or Auth changes.
- No Meta app settings or webhook subscription changes.
- No App Secret or Page Access Token was read or stored.
- No multi-company Page routing or Page-specific token changes.
