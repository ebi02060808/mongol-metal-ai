# QPay Merchant V2 provider adapter — draft

**Status: pure payload/response normalization and fake-response tests only. No HTTP client, network calls, credentials, database writes, Sandbox requests, or deployment.**

## Official contract checked

The current QPay Merchant V2 documentation describes:

- Token: `POST /v2/auth/token`, using Basic authentication with merchant client ID and secret.
- Invoice: `POST /v2/invoice`, using Bearer token and the required `invoice_code`, unique `sender_invoice_no`, `invoice_receiver_code`, and `invoice_description`; `amount` and `callback_url` are optional in the documented schema.
- Invoice response: `invoice_id`, `qr_text`, `qr_image`, `qPay_shortUrl`, and `urls[]` containing bank-app links.
- Payment check: `POST /v2/payment/check`, with `object_type: "INVOICE"`, `object_id`, and pagination offset. The response shape used by this adapter is `count`, `paid_amount`, and `rows[]`; each row carries `payment_id`, `payment_date`, `payment_status`, `payment_amount`, `payment_currency`, and `object_id`.

References:
- https://developer.qpay.mn/mn/docs/merchant?version=2.0.0
- https://developer.qpay.mn/mn/docs/merchant/post-v2-invoice
- https://qpay-sdk.github.io/qpay-docs/sdks/curl

## Adapter contents

`lib/qpay-provider-adapter.js` contains pure functions:

- `normalizeQPayTokenResponse`: requires an access token and a positive integer `expires_in` Unix timestamp. It deliberately does not treat that field as a duration.
- `buildQPayInvoiceCreatePayload`: builds only Merchant V2 required fields and accepts merchant-specific invoice/receiver codes from server configuration. It does not accept credentials.
- `normalizeQPayInvoiceResponse`: returns only the invoice ID, QR presentation values, short URL, and bank deeplinks.
- `buildQPayPaymentCheckPayload`: creates an invoice check request with bounded pagination.
- `normalizeQPayPaymentCheckResponse`: only reports paid when exactly one paid row matches the expected invoice, exact integer MNT amount, provider payment ID, and parseable payment date. Multiple paid rows or mismatches go to `review_required`; no paid rows remain pending.

## Deliberate limits

- No `fetch`, HTTP client, token cache, Basic Auth header construction, environment variable access, or secret handling.
- No callback authentication or signature verification is implemented here. Callback remains an untrusted trigger; payment-check must be called independently by a future server route.
- No finance/order mutation is performed. A future route must pass the normalized verified payment through the existing server authorization boundary and reviewed atomic database RPC.
- QPay documentation warns that deeplink values should be used as returned and token string lengths are variable. Store/display them without truncation or rewriting.
- Before live integration, confirm the merchant account's configured invoice code, receiver code, callback requirements, and current payment-check response against QPay's account-specific documentation.

## Test coverage

`tests/qpay-provider-adapter.test.js` uses synthetic provider responses only. It covers token and expiry parsing, invoice request validation, QR/deeplink normalization, payment-check request construction, unpaid responses, exact paid payment, amount/currency/invoice/date mismatch, duplicate paid rows, and malformed responses.
