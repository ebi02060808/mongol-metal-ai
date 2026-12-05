import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeQPayTokenResponse,
  buildQPayInvoiceCreatePayload,
  normalizeQPayInvoiceResponse,
  buildQPayPaymentCheckPayload,
  normalizeQPayPaymentCheckResponse
} from "../lib/qpay-provider-adapter.js";

const invoiceId = "d50f49f2-9032-4a74-8929-530531f28f63";
const intent = { senderInvoiceNo: "MM1234567890ABCDEF", amountMnt: 250000 };

test("normalizes token and treats expires_in as Unix timestamp", () => {
  const result = normalizeQPayTokenResponse({
    access_token: "access-token",
    refresh_token: "refresh-token",
    expires_in: 1800000000
  });
  assert.equal(result.ok, true);
  assert.equal(result.token.expiresAtUnixSeconds, 1800000000);
  assert.equal(result.token.accessToken, "access-token");
});

test("rejects missing token and duration-like or malformed expiry", () => {
  assert.equal(normalizeQPayTokenResponse({ expires_in: 1800000000 }).reason,
    "invalid_token_response");
  assert.equal(normalizeQPayTokenResponse({ access_token: "x", expires_in: "3600" }).reason,
    "invalid_token_expiry");
  assert.equal(normalizeQPayTokenResponse({ access_token: "x", expires_in: 0 }).reason,
    "invalid_token_expiry");
});

test("builds documented Merchant V2 invoice request without credentials", () => {
  const result = buildQPayInvoiceCreatePayload({
    intent,
    invoiceCode: "MM_INVOICE",
    receiverCode: "83",
    description: "Mongol Metal Order 27",
    callbackUrl: "https://example.test/api/qpay/callback"
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.body, {
    invoice_code: "MM_INVOICE",
    sender_invoice_no: intent.senderInvoiceNo,
    invoice_receiver_code: "83",
    invoice_description: "Mongol Metal Order 27",
    amount: 250000,
    callback_url: "https://example.test/api/qpay/callback"
  });
});

test("rejects unsafe invoice payload inputs", () => {
  assert.equal(buildQPayInvoiceCreatePayload({
    intent: { ...intent, senderInvoiceNo: "MM-123" },
    invoiceCode: "MM_INVOICE",
    receiverCode: "83",
    description: "Order 27"
  }).reason, "invalid_sender_invoice_no");
  assert.equal(buildQPayInvoiceCreatePayload({
    intent, invoiceCode: "MM_INVOICE", receiverCode: "83",
    description: "Захиалга 27"
  }).reason, "invalid_invoice_description");
  assert.equal(buildQPayInvoiceCreatePayload({
    intent, invoiceCode: "MM_INVOICE", receiverCode: "83",
    description: "Order 27", callbackUrl: "http://insecure.test/callback"
  }).reason, "invalid_callback_url");
});

test("normalizes invoice QR, short URL, and bank deeplinks", () => {
  const result = normalizeQPayInvoiceResponse({
    invoice_id: invoiceId,
    qr_text: "QR-TEXT",
    qr_image: "BASE64",
    qPay_shortUrl: "https://s.qpay.mn/abc",
    urls: [{ name: "Khan bank", description: "Хаан банк", link: "khanbank://pay" }]
  });
  assert.equal(result.ok, true);
  assert.equal(result.invoice.invoiceId, invoiceId);
  assert.equal(result.invoice.qrText, "QR-TEXT");
  assert.equal(result.invoice.urls[0].link, "khanbank://pay");
});

test("rejects invoice response without provider invoice ID", () => {
  assert.equal(normalizeQPayInvoiceResponse({ qr_text: "QR" }).reason,
    "invalid_invoice_response");
});

test("builds invoice payment-check request", () => {
  assert.deepEqual(buildQPayPaymentCheckPayload(invoiceId).body, {
    object_type: "INVOICE",
    object_id: invoiceId,
    offset: { page_number: 1, page_limit: 10 }
  });
  assert.equal(buildQPayPaymentCheckPayload("").ok, false);
  assert.equal(buildQPayPaymentCheckPayload(invoiceId, 0).ok, false);
});

test("keeps empty and unpaid payment-check rows pending", () => {
  assert.equal(normalizeQPayPaymentCheckResponse({ count: 0, rows: [] }, invoiceId, 250000).status,
    "pending");
  assert.equal(normalizeQPayPaymentCheckResponse({
    count: 1, rows: [{ payment_status: "NEW" }]
  }, invoiceId, 250000).status, "pending");
});

test("accepts one exact paid MNT payment row", () => {
  const result = normalizeQPayPaymentCheckResponse({
    count: 1,
    paid_amount: "250000.00",
    rows: [{
      payment_id: "payment-001",
      payment_date: "2026-12-05T10:00:00.000Z",
      payment_status: "PAID",
      payment_amount: "250000.00",
      payment_currency: "MNT",
      object_type: "INVOICE",
      object_id: invoiceId
    }]
  }, invoiceId, 250000);
  assert.equal(result.ok, true);
  assert.equal(result.status, "paid");
  assert.equal(result.payments[0].paymentId, "payment-001");
  assert.equal(result.payments[0].amountMnt, 250000);
});

test("does not accept amount, currency, invoice, or date mismatches", () => {
  const base = {
    payment_id: "payment-001",
    payment_date: "2026-12-05T10:00:00.000Z",
    payment_status: "PAID",
    payment_amount: "249000",
    payment_currency: "MNT",
    object_id: invoiceId
  };
  assert.equal(normalizeQPayPaymentCheckResponse({ rows: [base] }, invoiceId, 250000).status,
    "review_required");
  assert.equal(normalizeQPayPaymentCheckResponse({
    rows: [{ ...base, payment_amount: "250000", payment_currency: "USD" }]
  }, invoiceId, 250000).status, "review_required");
  assert.equal(normalizeQPayPaymentCheckResponse({
    rows: [{ ...base, payment_amount: "250000", object_id: "another-invoice" }]
  }, invoiceId, 250000).status, "review_required");
  assert.equal(normalizeQPayPaymentCheckResponse({
    rows: [{ ...base, payment_amount: "250000", payment_date: "not-a-date" }]
  }, invoiceId, 250000).status, "review_required");
});

test("routes multiple paid rows to review instead of guessing", () => {
  const row = {
    payment_id: "payment-001",
    payment_date: "2026-12-05T10:00:00.000Z",
    payment_status: "PAID",
    payment_amount: "250000",
    payment_currency: "MNT",
    object_id: invoiceId
  };
  const result = normalizeQPayPaymentCheckResponse({
    rows: [row, { ...row, payment_id: "payment-002" }]
  }, invoiceId, 250000);
  assert.equal(result.status, "review_required");
  assert.equal(result.reason, "multiple_paid_rows");
});

test("does not turn malformed provider data into a payment result", () => {
  assert.equal(normalizeQPayPaymentCheckResponse(null, invoiceId, 250000).ok, false);
  assert.equal(normalizeQPayPaymentCheckResponse({ rows: "not-an-array" }, invoiceId, 250000).ok,
    false);
});
