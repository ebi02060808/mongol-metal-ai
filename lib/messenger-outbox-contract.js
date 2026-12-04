/**
 * Pure contract for durable Messenger outbound effects.
 * No database, Meta API, clock, or credential access belongs in this module.
 */

const ALLOWED_EFFECT_TYPES = new Set([
  "send_text",
  "send_quick_reply",
  "send_attachment"
]);
const SECRET_FIELD_PATTERN = /(access.?token|app.?secret|authorization|password|credential|private.?key)/i;

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function hasSecretField(value) {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(hasSecretField);
  return Object.entries(value).some(([key, child]) =>
    SECRET_FIELD_PATTERN.test(key) || hasSecretField(child)
  );
}

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function ownsLease(item, details) {
  return nonEmpty(item.leaseToken) &&
    nonEmpty(details.leaseToken) &&
    item.leaseToken === details.leaseToken;
}

/**
 * Construct a deterministic Page-scoped outbox contract.
 * The payload contains the intended outbound content/reference, never credentials.
 */
export function createMessengerOutboxItem(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, reason: "invalid_input" };
  }
  const {
    companyId,
    pageConnectionId,
    eventReceiptId,
    effectType,
    recipientId,
    payload
  } = input;

  if (![companyId, pageConnectionId, eventReceiptId, recipientId].every(nonEmpty)) {
    return { ok: false, reason: "missing_scope_or_recipient" };
  }
  if (!ALLOWED_EFFECT_TYPES.has(effectType)) {
    return { ok: false, reason: "unsupported_effect_type" };
  }
  if (!isPlainObject(payload)) {
    return { ok: false, reason: "invalid_payload" };
  }
  if (hasSecretField(payload)) {
    return { ok: false, reason: "credential_field_forbidden" };
  }
  try {
    JSON.stringify(payload);
  } catch {
    return { ok: false, reason: "payload_not_serializable" };
  }

  const outboxKey = [
    "company", companyId,
    "page", pageConnectionId,
    "receipt", eventReceiptId,
    "effect", effectType,
    "recipient", recipientId
  ].join(":");

  return {
    ok: true,
    item: {
      companyId,
      pageConnectionId,
      eventReceiptId,
      outboxKey,
      effectType,
      recipientId,
      payload: structuredClone(payload),
      status: "pending",
      attemptCount: 0,
      nextAttemptAt: null,
      leaseExpiresAt: null,
      leaseToken: null,
      sentAt: null,
      lastErrorCode: null
    }
  };
}

/**
 * Apply an explicit worker transition.
 * The caller supplies timestamps and an opaque unique lease token; this module
 * deliberately does not generate IDs, read the clock, or access a database.
 */
export function transitionMessengerOutboxItem(item, action, details = {}) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return { ok: false, reason: "invalid_item" };
  }

  if (action === "claim") {
    const reclaimingExpiredLease =
      item.status === "processing" && details.recoverExpiredLease === true;
    if (!["pending", "retryable_failed"].includes(item.status) && !reclaimingExpiredLease) {
      return { ok: false, reason: "invalid_transition" };
    }
    if (!nonEmpty(details.leaseExpiresAt)) {
      return { ok: false, reason: "missing_lease_expiry" };
    }
    if (!nonEmpty(details.leaseToken)) {
      return { ok: false, reason: "missing_lease_token" };
    }
    return {
      ok: true,
      item: {
        ...item,
        status: "processing",
        attemptCount: (Number.isSafeInteger(item.attemptCount) ? item.attemptCount : 0) + 1,
        nextAttemptAt: null,
        leaseExpiresAt: details.leaseExpiresAt,
        leaseToken: details.leaseToken,
        lastErrorCode: null
      }
    };
  }

  if (item.status !== "processing") {
    return { ok: false, reason: "invalid_transition" };
  }
  if (!ownsLease(item, details)) {
    return { ok: false, reason: "lease_not_owned" };
  }

  if (action === "sent") {
    if (!nonEmpty(details.sentAt)) {
      return { ok: false, reason: "missing_sent_at" };
    }
    return {
      ok: true,
      item: {
        ...item,
        status: "sent",
        sentAt: details.sentAt,
        leaseExpiresAt: null,
        leaseToken: null,
        nextAttemptAt: null
      }
    };
  }

  if (action === "retryable_failure") {
    if (!nonEmpty(details.nextAttemptAt) || !nonEmpty(details.errorCode)) {
      return { ok: false, reason: "missing_retry_details" };
    }
    return {
      ok: true,
      item: {
        ...item,
        status: "retryable_failed",
        nextAttemptAt: details.nextAttemptAt,
        leaseExpiresAt: null,
        leaseToken: null,
        lastErrorCode: details.errorCode
      }
    };
  }

  if (action === "dead_letter") {
    if (!nonEmpty(details.errorCode)) {
      return { ok: false, reason: "missing_error_code" };
    }
    return {
      ok: true,
      item: {
        ...item,
        status: "dead_letter",
        nextAttemptAt: null,
        leaseExpiresAt: null,
        leaseToken: null,
        lastErrorCode: details.errorCode
      }
    };
  }

  return { ok: false, reason: "unsupported_action" };
}
