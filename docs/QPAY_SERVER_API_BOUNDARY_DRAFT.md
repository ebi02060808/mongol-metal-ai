# QPay server API boundary — implementation draft

**Status: design and pure helper only. No provider calls, database writes, credentials, or deployment.**

## Current scope

The branch now contains `lib/qpay-server-boundary.js`, a pure helper that:
- accepts a Supabase Auth user ID only after the API has validated the bearer token with `supabase.auth.getUser(token)`;
- requires an `admin_users` membership row whose `user_id` equals that authenticated ID;
- allows company admins, or employees only when `can_receive_payments = true`;
- derives `actorUserId` and `ownerUserId` from server-verified data, ignoring browser-supplied actor/company IDs;
- validates the request through the existing pure QPay invoice contract;
- parses a strict Bearer authorization header.

The helper has no environment access, network access, database client, or QPay credentials.

## Proposed endpoint: POST /api/qpay/create-invoice

1. Require POST and a JSON body with only:
   - `requestId`: client-generated UUID, reused unchanged for retries;
   - `orderId`: positive integer ID;
   - `amountMnt`: positive integer MNT amount.
2. Parse one strict Bearer token. Validate it with the server-side Supabase Auth client using `auth.getUser(token)`. Never trust a user ID from the request body.
3. Load the authenticated user's `admin_users` membership. Use `buildAuthenticatedQPayCreateRequest` to derive actor and owner and enforce role/payment permission.
4. Load the order using both `id = orderId` and `user_id = membership.owner_user_id`. For employees, require `assigned_to = authenticatedUser.id`.
5. Under a database transaction/locking boundary, calculate current outstanding amount using the same active/completed order rules documented in `QPAY_FINANCE_BOUNDARY_DESIGN.md`. Reject amount above current balance. Do not rely on a client-calculated balance.
6. Persist or load the local invoice intent by `(owner_user_id, actor_user_id, request_id)`. Same request ID + same fingerprint is a replay; changed data is a 409 conflict. Do not create a second provider invoice for a retry.
7. Only after a durable local intent exists, request a QPay invoice from the provider using server-only credentials. Persist the provider invoice ID, expiry, and safe status. Return only invoice ID, QR/deep-link presentation fields, amount, currency, expiry, and local status. Never return tokens, merchant secrets, or raw provider payloads.
8. If the provider request times out, keep the local intent in a recoverable state and reconcile by stable invoice reference before retrying provider creation. Do not blindly create a second invoice.

## Proposed callback and verification boundary

- Callback endpoint accepts only the provider's documented method/schema and applies request size/rate limits.
- Treat callback fields as an untrusted notification. It may identify a local intent but must never directly mark it paid.
- Persist a minimal callback receipt with a unique provider event key where the provider supplies one.
- Independently obtain a QPay access token server-side and call the official payment-check endpoint.
- Normalize the provider response and validate invoice ID, PAID status, exact MNT amount, currency, unique provider payment ID, and provider payment date using `verifyQPayPaymentMatch`.
- Call `record_qpay_verified_payment` only with those server-verified fields. That RPC is still a draft and must not be deployed yet.
- On provider timeout, unknown status, amount mismatch, late payment, or ambiguous result, leave finance and order balances unchanged and move the intent to pending/review as appropriate.
- A callback retry or verifier retry must be idempotent.

## Proposed endpoint: GET /api/qpay/invoice-status

- Require a valid Supabase Auth session.
- Confirm company membership and order ownership before returning status.
- Return only local intent ID, order ID, amount, currency, safe status, expiry, and verified timestamp.
- Never proxy QPay credentials or raw provider responses.

## Response contract (illustrative)

Success:
```json
{
  "success": true,
  "status": "pending",
  "invoiceIntentId": "local-uuid",
  "qpayInvoiceId": "provider-invoice-id",
  "amountMnt": 250000,
  "currency": "MNT",
  "qrText": "provider-qr-text",
  "qrImage": "provider-qr-image-data-or-url",
  "deepLink": "provider-deep-link",
  "expiresAt": "provider-expiry"
}
```

Errors use stable safe codes: `unauthenticated`, `payment_permission_denied`, `order_not_found`, `invalid_amount`, `insufficient_balance`, `idempotency_conflict`, `provider_unavailable`, `review_required`. Do not expose stack traces, SQL errors, access tokens, merchant credentials, or raw provider payloads.

## Explicit implementation gates

Before adding network/database behavior:
- Confirm the exact QPay Merchant V2 invoice-create and payment-check request/response schemas against the merchant account's current official documentation.
- Confirm callback schema and signature/verification expectations with QPay.
- Confirm exact live table columns, constraints, grants, and RPC signature again.
- Add transactional invoice-intent creation/idempotency before provider invoice creation.
- Add a server-side token manager with expiry-aware caching and bounded refresh; never cache tokens in the browser.
- Add rate limits and request body size limits.
- Add tests for admin, authorized employee, unauthorized employee, unassigned employee, cross-company order, duplicate request, altered replay, provider timeout, and no-secret response.
- Obtain explicit approval before adding sandbox credentials, invoking QPay Sandbox, applying migrations, or deploying/enabling any payment endpoint.

## Security note

The database RPC is granted only to `service_role`; that key must remain server-only. Because a service-role RPC can accept caller-supplied actor UUIDs, the API route must bind the actor UUID to the Auth user returned by `getUser`. The pure helper enforces this binding contract but does not itself authenticate a token or prove database state.
