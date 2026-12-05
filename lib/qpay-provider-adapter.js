/**
 * Pure QPay Merchant V2 response/payload adapter.
 * No fetch, database, environment, clock, or credential access.
 * Inputs are provider JSON already obtained by a separate trusted server transport.
 */

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function positiveIntegerAmount(value) {
  const parsed = typeof value === "number" ? value :
    (typeof value === "string" && /^\\d+(?:\\.\\d{1,2})?$/.test(value.trim())
      ? Number(value.trim()) : NaN);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function safeDate(value) {
  if (!nonEmpty(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** QPay expires_in is a Unix timestamp in seconds, not a duration. */
export function normalizeQPayTokenResponse(payload) {
  if (!record(payload) || !nonEmpty(payload.access_token)) {
    return { ok: false, reason: "invalid_token_response" };
  }
  if (!Number.isSafeInteger(payload.expires_in) || payload.expires_in <= 0) {
    return { ok: false, reason: "invalid_token_expiry" };
  }
  if (payload.refresh_token !== undefined && !nonEmpty(payload.refresh_token)) {
    return { ok: false, reason: "invalid_refresh_token" };
  }
  return {
    ok: true,
    token: {
      accessToken: payload.access_token,
      refreshToken: nonEmpty(payload.refresh_token) ? payload.refresh_token : null,
      expiresAtUnixSeconds: payload.expires_in
    }
  };
}

/**
 * Build only the documented required Merchant V2 invoice fields.
 * Merchant-specific invoice_code and receiver_code are supplied by server config.
 */
export function buildQPayInvoiceCreatePayload({
  intent,
  invoiceCode,
  receiverCode,
  description,
  callbackUrl
}) {
  if (!record(intent) || !nonEmpty(intent.senderInvoiceNo) ||
      !/^[A-Za-z0-9]+$/.test(intent.senderInvoiceNo)) {
    return { ok: false, reason: "invalid_sender_invoice_no" };
  }
  if (!nonEmpty(invoiceCode) || !nonEmpty(receiverCode)) {
    return { ok: false, reason: "missing_merchant_invoice_configuration" };
  }
  if (!Number.isSafeInteger(intent.amountMnt) || intent.amountMnt <= 0) {
    return { ok: false, reason: "invalid_amount_mnt" };
  }
  if (!nonEmpty(description) || !/^[A-Za-z0-9 ]+$/.test(description.trim())) {
    return { ok: false, reason: "invalid_invoice_description" };
  }
  if (callbackUrl !== undefined) {
    try {
      const url = new URL(callbackUrl);
      if (url.protocol !== "https:") return { ok: false, reason: "invalid_callback_url" };
    } catch {
      return { ok: false, reason: "invalid_callback_url" };
    }
  }
  const body = {
    invoice_code: invoiceCode,
    sender_invoice_no: intent.senderInvoiceNo,
    invoice_receiver_code: receiverCode,
    invoice_description: description.trim(),
    amount: intent.amountMnt
  };
  if (callbackUrl) body.callback_url = callbackUrl;
  return { ok: true, body };
}

/** Normalize the documented Merchant V2 POST /v2/invoice response. */
export function normalizeQPayInvoiceResponse(payload) {
  if (!record(payload) || !nonEmpty(payload.invoice_id)) {
    return { ok: false, reason: "invalid_invoice_response" };
  }
  if (payload.urls !== undefined &&
      (!Array.isArray(payload.urls) || payload.urls.some(item =>
        !record(item) || (item.link !== undefined && !nonEmpty(item.link))))) {
    return { ok: false, reason: "invalid_invoice_deeplinks" };
  }
  return {
    ok: true,
    invoice: {
      invoiceId: payload.invoice_id,
      qrText: nonEmpty(payload.qr_text) ? payload.qr_text : null,
      qrImage: nonEmpty(payload.qr_image) ? payload.qr_image : null,
      shortUrl: nonEmpty(payload.qPay_shortUrl) ? payload.qPay_shortUrl : null,
      urls: Array.isArray(payload.urls) ? payload.urls.map(item => ({
        name: nonEmpty(item.name) ? item.name : null,
        description: nonEmpty(item.description) ? item.description : null,
        logo: nonEmpty(item.logo) ? item.logo : null,
        link: nonEmpty(item.link) ? item.link : null
      })) : []
    }
  };
}

/** QPay Merchant V2 payment-check request for a local invoice. */
export function buildQPayPaymentCheckPayload(invoiceId, pageLimit = 10) {
  if (!nonEmpty(invoiceId)) return { ok: false, reason: "missing_invoice_id" };
  if (!Number.isSafeInteger(pageLimit) || pageLimit < 1 || pageLimit > 100) {
    return { ok: false, reason: "invalid_page_limit" };
  }
  return {
    ok: true,
    body: {
      object_type: "INVOICE",
      object_id: invoiceId,
      offset: { page_number: 1, page_limit: pageLimit }
    }
  };
}

/**
 * Convert QPay rows into a conservative result.
 * A single PAID row must match invoice, amount, and MNT exactly.
 * Multiple paid rows or mismatches are review_required, never silently accepted.
 */
export function normalizeQPayPaymentCheckResponse(payload, expectedInvoiceId, expectedAmountMnt) {
  if (!record(payload) || !Array.isArray(payload.rows) ||
      !nonEmpty(expectedInvoiceId) ||
      !Number.isSafeInteger(expectedAmountMnt) || expectedAmountMnt <= 0) {
    return { ok: false, reason: "invalid_payment_check_response" };
  }
  const paidRows = payload.rows.filter(row => record(row) &&
    typeof row.payment_status === "string" &&
    row.payment_status.toUpperCase() === "PAID");

  if (paidRows.length === 0) {
    return { ok: true, status: "pending", payments: [] };
  }
  if (paidRows.length !== 1) {
    return { ok: true, status: "review_required", reason: "multiple_paid_rows", payments: [] };
  }

  const row = paidRows[0];
  const amountMnt = positiveIntegerAmount(row.payment_amount);
  const paymentDate = safeDate(row.payment_date);
  if (!nonEmpty(row.payment_id) || row.object_id !== expectedInvoiceId ||
      amountMnt !== expectedAmountMnt || row.payment_currency !== "MNT" ||
      !paymentDate) {
    return {
      ok: true,
      status: "review_required",
      reason: "paid_row_mismatch",
      payments: []
    };
  }
  return {
    ok: true,
    status: "paid",
    payments: [{
      invoiceId: expectedInvoiceId,
      paymentId: row.payment_id,
      amountMnt,
      currency: "MNT",
      paymentDate
    }]
  };
}
