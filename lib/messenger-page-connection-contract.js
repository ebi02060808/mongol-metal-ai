/**
 * Pure contract helpers for tenant-scoped Meta Page routing.
 * No database, network, token, or webhook side effects.
 */

const ACTIVE_STATUS = "active";

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Resolve a recipient Page ID against trusted database rows.
 * The caller must fetch these rows from the server-side database; webhook
 * payload company IDs and client-provided selectors are never authoritative.
 */
export function resolveMessengerPageConnection({ recipientPageId, pageConnections } = {}) {
  if (!nonEmptyString(recipientPageId) || !Array.isArray(pageConnections)) {
    return { ok: false, reason: "invalid_input" };
  }

  const matches = pageConnections.filter(
    (connection) => connection && connection.facebook_page_id === recipientPageId
  );

  if (matches.length === 0) return { ok: false, reason: "unknown_page" };
  if (matches.length > 1) return { ok: false, reason: "ambiguous_page" };

  const connection = matches[0];
  if (!nonEmptyString(connection.id) || !nonEmptyString(connection.company_id)) {
    return { ok: false, reason: "invalid_connection" };
  }
  if (connection.connection_status !== ACTIVE_STATUS) {
    return { ok: false, reason: "inactive_page" };
  }

  return {
    ok: true,
    pageConnectionId: connection.id,
    companyId: connection.company_id,
    facebookPageId: connection.facebook_page_id,
  };
}

/**
 * Stable tenant-scoped identity for a Messenger conversation.
 * Uniqueness is enforced in the database by (page_connection_id, sender_id).
 */
export function buildMessengerConversationIdentity({ companyId, pageConnectionId, senderId } = {}) {
  if (![companyId, pageConnectionId, senderId].every(nonEmptyString)) {
    return { ok: false, reason: "invalid_identity" };
  }
  return { ok: true, companyId, pageConnectionId, senderId };
}
