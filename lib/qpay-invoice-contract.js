/**
 * Pure QPay invoice contract for Mongol Metal.
 * No network, database, environment variables, secrets, or clock access.
 * Provider responses must be normalized by a trusted server adapter before verification.
 */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const POSITIVE_INTEGER_PATTERN = /^[1-9][0-9]*$/;
const MAX_AMOUNT_MNT = 100_000_000_000;

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function normalizeOrderId(value) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return String(value);
  }
  if (typeof value === "string" && POSITIVE_INTEGER_PATTERN.test(value.trim())) {
    return value.trim();
  }
  return null;
}

function fingerprint(input) {
  return [
    input.orderId,
    String(input.amountMnt),
    input.currency,
    input.actorUserId
  ].join("|");
}

/**
 * Build the local intent and stable provider invoice reference.
 * requestId must be generated once by the caller and reused for retries.
 */
export function createQPayInvoiceIntent(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, reason: "invalid_input" };
  }

  const requestId = typeof input.requestId === "string" ? input.requestId.trim() : "";
  const orderId = normalizeOrderId(input.orderId);
  const actorUserId = typeof input.actorUserId === "string" ? input.actorUserId.trim() : "";
  const amountMnt = input.amountMnt;

  if (!UUID_PATTERN.test(requestId)) {
    return { ok: false, reason: "invalid_request_id" };
  }
  if (!orderId) {
    return { ok: false, reason: "invalid_order_id" };
  }
  if (!nonEmpty(actorUserId)) {
    return { ok: false, reason: "missing_actor" };
  }
  if (!Number.isSafeInteger(amountMnt) || amountMnt <= 0 || amountMnt > MAX_AMOUNT_MNT) {
    return { ok: false, reason: "invalid_amount_mnt" };
  }

  const normalized = {
    requestId: requestId.toLowerCase(),
    orderId,
    actorUserId,
    amountMnt,
    currency: "MNT"
  };

  return {
    ok: true,
    intent: {
      ...normalized,
      senderInvoiceNo: `MM${normalized.requestId.replaceAll("-", "")}`,
      fingerprint: fingerprint(normalized),
      status: "creating",
      qpayInvoiceId: null,
      expiresAt: null
    }
  };
}

/**
 * Compare a retry with the original persisted intent.
 * Same key + same fingerprint is a replay; changed data is a conflict.
 */
export function compareQPayInvoiceReplay(existingIntent, requestedIntent) {
  if (!existingIntent || !requestedIntent ||
      !nonEmpty(existingIntent.requestId) || !nonEmpty(requestedIntent.requestId)) {
    return { ok: false, reason: "invalid_intent" };
  }
  if (existingIntent.requestId.toLowerCase() !== requestedIntent.requestId.toLowerCase()) {
    return { ok: false, reason: "different_request_id" };
  }
  if (existingIntent.fingerprint !== requestedIntent.fingerprint) {
    return { ok: false, reason: "idempotency_conflict" };
  }
  return {
    ok: true,
    replay: true,
    intent: structuredClone(existingIntent)
  };
}

/**
 * Validate a normalized, server-verified QPay payment against the local invoice.
 * This function must never be called with an unverified browser/callback payload.
 */
export function verifyQPayPaymentMatch(intent, verifiedPayment) {
  if (!intent || !verifiedPayment || typeof verifiedPayment !== "object") {
    return { ok: false, reason: "invalid_verification_input" };
  }
  if (!nonEmpty(intent.qpayInvoiceId) || !nonEmpty(verifiedPayment.invoiceId) ||
      intent.qpayInvoiceId !== verifiedPayment.invoiceId) {
    return { ok: false, reason: "invoice_mismatch" };
  }
  if (verifiedPayment.status !== "PAID") {
    return { ok: false, reason: "payment_not_confirmed" };
  }
  if (verifiedPayment.amountMnt !== intent.amountMnt) {
    return { ok: false, reason: "amount_mismatch" };
  }
  if (verifiedPayment.currency !== "MNT" || intent.currency !== "MNT") {
    return { ok: false, reason: "currency_mismatch" };
  }
  if (!nonEmpty(verifiedPayment.paymentId)) {
    return { ok: false, reason: "missing_provider_payment_id" };
  }
  return {
    ok: true,
    verified: {
      invoiceId: intent.qpayInvoiceId,
      paymentId: verifiedPayment.paymentId,
      amountMnt: intent.amountMnt,
      currency: "MNT"
    }
  };
}

/**
 * Pure state transition. A callback alone is not an accepted transition.
 */
export function transitionQPayInvoiceIntent(intent, action, details = {}) {
  if (!intent || typeof intent !== "object" || Array.isArray(intent)) {
    return { ok: false, reason: "invalid_intent" };
  }

  if (action === "invoice_created") {
    if (intent.status !== "creating" || !nonEmpty(details.qpayInvoiceId)) {
      return { ok: false, reason: "invalid_invoice_created_transition" };
    }
    return {
      ok: true,
      intent: {
        ...intent,
        status: "pending",
        qpayInvoiceId: details.qpayInvoiceId,
        expiresAt: nonEmpty(details.expiresAt) ? details.expiresAt : null
      }
    };
  }

  if (action === "callback_received") {
    if (intent.status !== "pending") {
      return { ok: false, reason: "invalid_callback_transition" };
    }
    return { ok: true, intent: structuredClone(intent), verificationRequired: true };
  }

  if (action === "payment_verified") {
    if (intent.status !== "pending") {
      return { ok: false, reason: "invalid_payment_transition" };
    }
    const verification = verifyQPayPaymentMatch(intent, details.verifiedPayment);
    if (!verification.ok) return verification;
    return {
      ok: true,
      intent: {
        ...intent,
        status: "paid",
        verifiedPaymentId: verification.verified.paymentId,
        paidAmountMnt: verification.verified.amountMnt
      }
    };
  }

  if (action === "mark_review_required") {
    if (!["creating", "pending"].includes(intent.status) || !nonEmpty(details.reasonCode)) {
      return { ok: false, reason: "invalid_review_transition" };
    }
    return {
      ok: true,
      intent: { ...intent, status: "review_required", reviewReasonCode: details.reasonCode }
    };
  }

  if (action === "expire") {
    if (intent.status !== "pending") {
      return { ok: false, reason: "invalid_expiry_transition" };
    }
    return { ok: true, intent: { ...intent, status: "expired" } };
  }

  if (action === "cancel") {
    if (!["creating", "pending"].includes(intent.status)) {
      return { ok: false, reason: "invalid_cancel_transition" };
    }
    return { ok: true, intent: { ...intent, status: "cancelled" } };
  }

  return { ok: false, reason: "unsupported_action" };
}
