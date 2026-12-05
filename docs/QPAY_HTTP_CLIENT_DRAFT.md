# QPay Merchant V2 HTTP client and token cache — draft

**Status: server-side transport implementation with injected fake transport tests only. No real network access is configured or exercised.**

## Client behavior

`lib/qpay-merchant-client.js` exposes `createQPayMerchantClient`. It requires:
- an explicit injected `fetchImpl` (there is no default global fetch);
- a QPay allowlisted origin only: `https://merchant-sandbox.qpay.mn` or `https://merchant.qpay.mn`;
- server-provided merchant client ID and secret;
- bounded request timeout.

It implements:
- `POST /v2/auth/token` with Basic authentication;
- in-memory access-token reuse until the expiry safety window;
- early re-authentication when expiry is within the configured skew;
- one shared in-flight token request for concurrent callers;
- `POST /v2/invoice` and `POST /v2/payment/check` with Bearer auth;
- response normalization using the existing pure provider adapter;
- safe error codes that do not return provider response bodies, credentials, or exception messages.

## Retry and payment safety

- No automatic POST retry. In particular, a timeout during invoice creation is ambiguous: retrying blindly could create a second invoice. The server route must reconcile the durable local invoice intent before deciding what to do.
- A 401/403 does not trigger a hidden retry. The route should handle it as a provider-auth failure and alert an operator safely.
- The client does not write to the database, verify Supabase users, mutate order balances, or mark payments as received.
- A payment is only returned as `paid` after the pure adapter matches one PAID row against invoice ID, exact MNT amount, payment ID, and date.
- The token cache is process-local. A serverless deployment may have multiple instances; each instance can request its own token. Do not assume a globally shared cache or add a shared token store without a separate security review.

## Tests

`tests/qpay-merchant-client.test.js` injects fake HTTP responses and covers:
- missing transport and disallowed host;
- Basic-auth token request and cache reuse;
- expiry-window re-authentication;
- concurrent token-request coalescing;
- invoice creation and payment check with Bearer token;
- no automatic retry for provider errors;
- safe timeout/invalid JSON handling;
- explicit token-cache clearing.

## Not done

No Sandbox or production request was sent. No QPay credentials were added to the repository or environment. No API route, callback, database migration/RPC, UI, or deployment was enabled.
