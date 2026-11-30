/**
 * Parse the Messenger "messaging" collection into safe routing metadata.
 * This helper deliberately omits message text, attachments, and raw payloads.
 * It performs no database, Meta API, or other side effects.
 */

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function identifyEventType(event) {
  if (event.message && typeof event.message === "object") return "message";
  if (event.postback && typeof event.postback === "object") return "postback";
  if (event.delivery && typeof event.delivery === "object") return "delivery";
  if (event.read && typeof event.read === "object") return "read";
  if (event.referral && typeof event.referral === "object") return "referral";
  if (event.optin && typeof event.optin === "object") return "optin";
  return "unsupported";
}

/**
 * Returns only identifiers and event metadata needed for later authorization,
 * deduplication, and dispatch. A caller must still resolve pageId to one active
 * company connection before any data access or side effect.
 */
export function normalizeMetaMessengerEvents(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, reason: "invalid_payload" };
  }
  if (!Array.isArray(payload.entry)) {
    return { ok: false, reason: "invalid_entries" };
  }

  const normalized = [];

  for (const entry of payload.entry) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || !isNonEmptyString(entry.id)) {
      return { ok: false, reason: "invalid_page_entry" };
    }

    const messaging = entry.messaging ?? [];
    if (!Array.isArray(messaging)) {
      return { ok: false, reason: "invalid_messaging_events" };
    }

    for (const event of messaging) {
      if (!event || typeof event !== "object" || Array.isArray(event)) {
        return { ok: false, reason: "invalid_messaging_event" };
      }

      const senderId = event.sender?.id;
      const recipientId = event.recipient?.id;
      if (!isNonEmptyString(senderId) || !isNonEmptyString(recipientId)) {
        return { ok: false, reason: "invalid_participant_ids" };
      }
      if (recipientId !== entry.id) {
        return { ok: false, reason: "page_recipient_mismatch" };
      }
      if (!Number.isSafeInteger(event.timestamp) || event.timestamp < 0) {
        return { ok: false, reason: "invalid_event_timestamp" };
      }

      const eventType = identifyEventType(event);
      const messageId = eventType === "message" && isNonEmptyString(event.message?.mid)
        ? event.message.mid
        : null;

      normalized.push({
        pageId: entry.id,
        senderId,
        recipientId,
        timestamp: event.timestamp,
        eventType,
        processable: eventType !== "unsupported",
        messageId,
        idempotencyKey: messageId ? `page:${entry.id}:message:${messageId}` : null
      });
    }
  }

  return { ok: true, events: normalized };
}
