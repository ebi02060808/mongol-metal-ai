import test from "node:test";
import assert from "node:assert/strict";
import {
  createQPayInvoiceIntent,
  compareQPayInvoiceReplay,
  verifyQPayPaymentMatch,
  transitionQPayInvoiceIntent
} from "../lib/qpay-invoice-contract.js";

const base = {
  requestId: "7d4f2e10-8b2a-4c65-9f31-2b6a7d8e9f10",
  orderId: "27",
  actorUserId: "staff-user-1",
  amountMnt: 250000
};

function makeIntent(overrides = {}) {
  const result = createQPayInvoiceIntent({ ...base, ...overrides });
  assert.equal(result.ok, true);
  return result.intent;
}

function pendingIntent() {
  const created = makeIntent();
  const pending = transitionQPayInvoiceIntent(created, "invoice_created", {
    qpayInvoiceId: "qpay-invoice-abc",
    expiresAt: "2026-12-06T12:00:00+08:00"
  });
  assert.equal(pending.ok, true);
  return pending.intent;
}

const verifiedPayment = {
  invoiceId: "qpay-invoice-abc",
  paymentId: "qpay-payment-123",
  amountMnt: 250000,
  currency: "MNT",
  status: "PAID"
};

test("creates a local MNT invoice intent without credentials or provider calls", () => {
  const intent = makeIntent();
  assert.equal(intent.status, "creating");
  assert.equal(intent.currency, "MNT");
  assert.equal(intent.senderInvoiceNo, "MM7d4f2e108b2a4c659f312b6a7d8e9f10");
  assert.equal(intent.qpayInvoiceId, null);
  assert.equal(Object.keys(intent).some(key => /token|secret|password|credential/i.test(key)), false);
});

test("rejects malformed request IDs, order IDs, actors and non-integer MNT amounts", () => {
  assert.equal(createQPayInvoiceIntent({ ...base, requestId: "not-a-uuid" }).reason, "invalid_request_id");
  assert.equal(createQPayInvoiceIntent({ ...base, orderId: "0" }).reason, "invalid_order_id");
  assert.equal(createQPayInvoiceIntent({ ...base, actorUserId: "" }).reason, "missing_actor");
  assert.equal(createQPayInvoiceIntent({ ...base, amountMnt: 0 }).reason, "invalid_amount_mnt");
  assert.equal(createQPayInvoiceIntent({ ...base, amountMnt: 10.5 }).reason, "invalid_amount_mnt");
  assert.equal(createQPayInvoiceIntent({ ...base, amountMnt: Number.MAX_SAFE_INTEGER }).reason, "invalid_amount_mnt");
});

test("same request ID and same payload returns the original intent as replay", () => {
  const original = makeIntent();
  const retry = makeIntent();
  const replay = compareQPayInvoiceReplay(original, retry);
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.intent, original);
});

test("same request ID with changed amount or order conflicts", () => {
  const original = makeIntent();
  assert.equal(compareQPayInvoiceReplay(original, makeIntent({ amountMnt: 300000 })).reason, "idempotency_conflict");
  assert.equal(compareQPayInvoiceReplay(original, makeIntent({ orderId: "28" })).reason, "idempotency_conflict");
});

test("different request IDs are not treated as retries", () => {
  const original = makeIntent();
  const nextInstallment = makeIntent({ requestId: "8d4f2e10-8b2a-4c65-9f31-2b6a7d8e9f10" });
  assert.equal(compareQPayInvoiceReplay(original, nextInstallment).reason, "different_request_id");
});

test("invoice creation moves creating to pending", () => {
  const result = transitionQPayInvoiceIntent(makeIntent(), "invoice_created", {
    qpayInvoiceId: "qpay-invoice-abc"
  });
  assert.equal(result.ok, true);
  assert.equal(result.intent.status, "pending");
  assert.equal(result.intent.qpayInvoiceId, "qpay-invoice-abc");
});

test("callback only requests verification and cannot mark an invoice paid", () => {
  const pending = pendingIntent();
  const callback = transitionQPayInvoiceIntent(pending, "callback_received", {
    status: "PAID",
    amountMnt: 250000
  });
  assert.equal(callback.ok, true);
  assert.equal(callback.verificationRequired, true);
  assert.equal(callback.intent.status, "pending");
});

test("only normalized verified matching payment can mark invoice paid", () => {
  const result = transitionQPayInvoiceIntent(pendingIntent(), "payment_verified", {
    verifiedPayment
  });
  assert.equal(result.ok, true);
  assert.equal(result.intent.status, "paid");
  assert.equal(result.intent.verifiedPaymentId, "qpay-payment-123");
  assert.equal(result.intent.paidAmountMnt, 250000);
});

test("rejects unpaid, wrong invoice, wrong amount, wrong currency and missing payment ID", () => {
  const pending = pendingIntent();
  for (const payment of [
    { ...verifiedPayment, status: "PENDING" },
    { ...verifiedPayment, invoiceId: "other-invoice" },
    { ...verifiedPayment, amountMnt: 249999 },
    { ...verifiedPayment, currency: "USD" },
    { ...verifiedPayment, paymentId: "" }
  ]) {
    assert.equal(verifyQPayPaymentMatch(pending, payment).ok, false);
  }
});

test("cannot expire, cancel, or verify an already paid invoice", () => {
  const paid = transitionQPayInvoiceIntent(pendingIntent(), "payment_verified", {
    verifiedPayment
  }).intent;
  assert.equal(transitionQPayInvoiceIntent(paid, "expire").reason, "invalid_expiry_transition");
  assert.equal(transitionQPayInvoiceIntent(paid, "cancel").reason, "invalid_cancel_transition");
  assert.equal(transitionQPayInvoiceIntent(paid, "payment_verified", {
    verifiedPayment
  }).reason, "invalid_payment_transition");
});

test("mismatch can be routed to review without financial mutation", () => {
  const result = transitionQPayInvoiceIntent(pendingIntent(), "mark_review_required", {
    reasonCode: "AMOUNT_MISMATCH"
  });
  assert.equal(result.ok, true);
  assert.equal(result.intent.status, "review_required");
  assert.equal(result.intent.reviewReasonCode, "AMOUNT_MISMATCH");
});

test("unsupported actions and invalid state transitions are rejected", () => {
  assert.equal(transitionQPayInvoiceIntent(makeIntent(), "callback_received").reason, "invalid_callback_transition");
  assert.equal(transitionQPayInvoiceIntent(makeIntent(), "unknown").reason, "unsupported_action");
});

test("expired invoice cannot be marked paid and can only expire while pending", () => {
  const pending = pendingIntent();
  const expired = transitionQPayInvoiceIntent(pending, "expire");
  assert.equal(expired.ok, true);
  assert.equal(expired.intent.status, "expired");
  assert.equal(transitionQPayInvoiceIntent(expired.intent, "payment_verified", {
    verifiedPayment
  }).reason, "invalid_payment_transition");
});

test("callback receipt handling does not trust callback amount or status fields", () => {
  const pending = pendingIntent();
  const callback = transitionQPayInvoiceIntent(pending, "callback_received", {
    amountMnt: 1,
    status: "PAID",
    paymentId: "forged"
  });
  assert.equal(callback.ok, true);
  assert.equal(callback.intent.status, "pending");
  assert.equal(callback.intent.verifiedPaymentId, undefined);
});
