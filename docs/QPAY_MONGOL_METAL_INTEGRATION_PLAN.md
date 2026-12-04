# Mongol Metal QPay Integration Plan (Design Only)

## Status and scope

- Status: planning document only; no production implementation.
- Scope: Mongol Metal only. This is not a multi-tenant payment integration.
- First provider: QPay Merchant V2.
- Card acquiring is out of scope for this phase.
- Existing manual payment entry remains available and unchanged.
- No production database, Supabase settings, Vercel environment variables, Meta settings, customer records, orders, or finance records are changed by this plan.

## Decisions

1. Prepare the integration boundary and test contracts before requesting or entering merchant credentials.
2. Keep QPay credentials and access tokens on the server only. Never place them in browser code, localStorage, source control, logs, or client responses.
3. Use QPay Sandbox for integration tests after merchant sandbox credentials are issued. Do not call Production until a separate explicit go-live approval.
4. Treat a callback as a notification, not proof of payment. After receiving it, independently verify the invoice/payment with QPay Merchant V2 payment-check API.
5. Only a verified successful payment may enter the existing atomic payment-recording boundary.
6. Reuse the existing payment idempotency design: same request/event key and same payload replays the original result; changed payload conflicts; a genuinely new installment has a new key.
7. Do not automatically issue eBarimt in this phase. Decide tax-receipt requirements separately with the merchant/accountant.

## Customer and staff flow

1. Staff opens an existing Mongol Metal order and chooses **QPay нэхэмжлэх үүсгэх** for a specific amount.
2. Server validates the authenticated staff member's existing order/payment permissions, order ownership/assignment, and payable balance.
3. Server creates a local pending invoice intent with a stable internal request ID and the order ID, amount, currency (MNT), creator, and creation time.
4. Server calls QPay `POST /v2/invoice` using server-side merchant credentials and a unique sender invoice number.
5. Server stores QPay invoice ID and expiry metadata, then returns only customer-safe data: QR image/text, QPay short URL if provided, bank-app links, amount, and expiry.
6. Customer pays using the displayed QR or bank-app link.
7. QPay callback reaches a dedicated HTTPS server endpoint. The endpoint validates the expected invoice reference and records the callback as an untrusted notification.
8. Server calls QPay `POST /v2/payment/check` and validates the result against the expected invoice, amount, currency, merchant context, and successful payment status.
9. A verified payment is passed once to the atomic payment-recording operation. The operation writes the finance entry, updates order paid/balance totals, records order history, and stores the idempotent result in one transaction.
10. UI refreshes from saved records and displays paid amount, remaining balance, provider reference, and confirmation time.

## Proposed local data concepts (not a migration)

### qpay_invoice_intents

- id (internal UUID)
- order_id
- created_by (authenticated staff user)
- amount_mnt (exact decimal/numeric; never float arithmetic)
- currency (MNT)
- request_id (stable idempotency UUID)
- sender_invoice_no (unique local reference sent to QPay)
- qpay_invoice_id (unique provider invoice ID after creation)
- status: creating, pending, paid, expired, cancelled, failed, review_required
- expires_at, created_at, updated_at
- safe error code; never store credentials or access tokens

### qpay_callback_receipts

- id
- qpay_invoice_id
- provider_event/reference identifier when available
- received_at
- verification_status: received, verified, rejected, duplicate, review_required
- verified_payment_id (when supplied by QPay)
- payload fingerprint / minimal audit metadata only

Store only the minimum callback data needed for audit and reconciliation. Do not log raw secrets or unnecessarily retain personal/bank details.

## Amount and payment rules

- Invoice amount is fixed at creation and checked again during server verification.
- Do not trust an amount, order ID, status, or payment ID supplied only by the browser or callback.
- A callback with an unknown invoice, wrong amount, wrong merchant context, or ambiguous payment result must not change finance/order balances; mark it for review.
- Duplicate callbacks and repeated verification must not create duplicate finance entries.
- Partial installments are allowed only when the verified amount equals the issued invoice amount and does not exceed the current outstanding balance at the atomic write boundary.
- If an order balance changes after invoice creation, re-check the current balance before recording payment. If the invoice amount now exceeds the balance, do not silently cap or split it; mark for review and require an authorized resolution/refund.
- Expired or cancelled invoices cannot be treated as paid unless QPay independently confirms a valid successful payment; route late/ambiguous results to review.
- Refunds and payment reversals are not automated in this phase. They require a separate authorized workflow and corresponding finance/history reversal.

## Security boundaries

- QPay username/password, invoice code, and tokens are server-only environment secrets.
- No credentials in GitHub, frontend bundles, browser storage, API response bodies, logs, or screenshots.
- Callback endpoint must be HTTPS, rate-limited, schema-validated, and safe against replay. Callback receipt uniqueness and QPay payment verification are both required.
- Callback delivery must not directly write finance data before provider verification.
- Use least-privilege server-side access; do not broaden existing Supabase RPC grants or weaken RLS.
- Preserve authenticated actor identity and existing payment permission checks.
- Avoid exposing full provider payloads to employees or customers.

## API boundary (proposed, not implemented)

- `POST /api/qpay/create-invoice`: authenticated staff; validates order and amount; creates or replays an invoice intent; returns QR/deep-link presentation data.
- `POST /api/qpay/callback`: provider callback receiver; stores notification and schedules/executes verification; returns promptly.
- Internal verifier: calls QPay payment-check API, validates invoice and amount, then invokes the atomic payment-recording boundary.
- `GET /api/qpay/invoice-status?id=...`: authenticated staff/customer-safe status only; never proxies credentials or raw provider payload.

The exact callback HTTP method and payload schema must be confirmed against the merchant's QPay account/API documentation before implementation.

## Failure and retry behavior

- Invoice creation timeout: retry only with the same stable local request ID and first determine whether QPay created the invoice; do not blindly create a second invoice.
- Callback duplicate: acknowledge safely; do not repeat financial writes.
- QPay verification timeout/temporary error: keep pending and retry with bounded backoff; never mark paid based on timeout.
- Verification says unpaid: remain pending until paid/expired or staff cancels.
- Verification mismatch: review_required; no finance write.
- Atomic payment write fails: roll back finance, order balance, history, and idempotency receipt together; retry safely using the same stable request ID.
- UI must distinguish **Нэхэмжлэх үүссэн**, **Төлбөр хүлээгдэж байна**, **Төлбөр баталгаажсан**, **Хугацаа дууссан**, and **Шалгах шаардлагатай**.

## Test plan before any live integration

1. Invoice creation success and safe QR/deep-link response.
2. Invoice creation retry with same request ID does not create a second invoice intent.
3. Same request ID with changed order/amount conflicts.
4. Callback cannot mark an invoice paid without server-side QPay verification.
5. Valid verified payment creates exactly one finance entry and one order-history event.
6. Duplicate callback and concurrent verifier runs create no duplicate payment.
7. Wrong amount, unknown invoice, expired invoice, cancelled invoice, and unknown provider status do not mutate finance/order balances.
8. Order balance changed after invoice creation is handled as review_required.
9. Failure between finance write and history write rolls back the complete payment transaction.
10. Manual payment entry continues to work unchanged.
11. No QPay secret appears in API output, frontend bundle, logs, or test artifacts.

Use synthetic fixtures and QPay Sandbox only. No real-money tests until separately approved.

## Go-live gates (all require a separate approval)

- Mongol Metal merchant account and contract confirmed with QPay.
- Sandbox credentials and invoice code obtained through the official secure channel.
- Callback URL and expected callback schema confirmed with QPay.
- Sandbox tests pass, including duplicate callback and concurrency tests.
- Finance/accounting reconciliation procedure approved.
- Refund/late-payment/manual-review procedure documented.
- Production secrets added directly to the hosting provider's secure environment by the authorized owner; never committed to GitHub or sent in chat.
- Explicit user approval to deploy and enable production payments.

## Official reference

- QPay Merchant V2 documentation: https://developer.qpay.mn/mn/docs/merchant?version=2.0.0
- QPay documents token authentication, invoice creation/cancellation, payment checks, callbacks, payment lists, refunds, and eBarimt endpoints. Its guidance recommends verifying a callback with `POST /v2/payment/check`.
