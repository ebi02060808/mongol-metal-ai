/**
 * Pure helpers for the future multi-company Messenger webhook.
 * No database, Meta API, secrets, or production route imports.
 */

export function resolveActivePageConnection({ pageId, pageConnections, companies }) {
  if (!Array.isArray(pageConnections) || !Array.isArray(companies)) {
    return { ok: false, reason: "invalid_input" };
  }

  if (typeof pageId !== "string" || !pageId.trim()) {
    return { ok: false, reason: "invalid_page_id" };
  }

  const matches = pageConnections.filter(
    connection => connection?.page_id === pageId && connection?.status === "active"
  );

  if (matches.length === 0) {
    return { ok: false, reason: "page_not_connected" };
  }
  if (matches.length !== 1) {
    return { ok: false, reason: "ambiguous_page_connection" };
  }

  const connection = matches[0];
  const companyMatches = companies.filter(company => company?.id === connection.company_id);

  if (companyMatches.length !== 1) {
    return { ok: false, reason: "company_missing_or_ambiguous" };
  }
  if (companyMatches[0].status !== "active") {
    return { ok: false, reason: "company_inactive" };
  }

  if (!connection.id || !connection.company_id) {
    return { ok: false, reason: "invalid_connection" };
  }

  return {
    ok: true,
    connectionId: connection.id,
    companyId: connection.company_id,
    pageId
  };
}

/**
 * Returns a stable key only when Meta supplies a message ID.
 * Events without a stable provider ID must be handled by a separately
 * designed deduplication strategy; do not fabricate a supposedly unique key.
 */
export function getMessengerEventIdempotencyKey({ pageId, event }) {
  if (typeof pageId !== "string" || !pageId.trim() || !event || typeof event !== "object") {
    return null;
  }

  const messageId = event.message?.mid;
  if (typeof messageId !== "string" || !messageId.trim()) {
    return null;
  }

  return `page:${pageId}:message:${messageId}`;
}
