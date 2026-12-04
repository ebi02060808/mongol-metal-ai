/**
 * Server-side credential contract for a trusted Messenger Page connection.
 *
 * This module does not load secrets or call Meta. The caller must obtain the
 * connection and token from trusted server-side storage after resolving the
 * signed webhook recipient Page ID. Never pass its credential result to a
 * browser response or log it.
 */

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Bind a secret already loaded by a trusted server-side adapter to the exact
 * active Page connection. The access token is intentionally returned only in
 * this internal credential object for server-side Graph API calls.
 */
export function resolveMessengerPageCredential({
  pageConnection,
  company,
  pageAccessToken,
} = {}) {
  if (!pageConnection || typeof pageConnection !== "object" ||
      !company || typeof company !== "object") {
    return { ok: false, reason: "invalid_input" };
  }
  if (!nonEmptyString(pageConnection.id) ||
      !nonEmptyString(pageConnection.company_id) ||
      !nonEmptyString(pageConnection.facebook_page_id)) {
    return { ok: false, reason: "invalid_connection" };
  }
  if (pageConnection.connection_status !== "active") {
    return { ok: false, reason: "inactive_page" };
  }
  if (company.id !== pageConnection.company_id) {
    return { ok: false, reason: "company_mismatch" };
  }
  if (company.status !== "active") {
    return { ok: false, reason: "company_inactive" };
  }
  if (!nonEmptyString(pageAccessToken)) {
    return { ok: false, reason: "page_token_unavailable" };
  }

  return {
    ok: true,
    credential: {
      pageConnectionId: pageConnection.id,
      companyId: company.id,
      facebookPageId: pageConnection.facebook_page_id,
      pageAccessToken,
    },
  };
}

/**
 * Whitelisted browser-safe projection. Never spread a database row into an
 * API response because it may contain a token or other private credentials.
 */
export function toPublicMessengerPageConnection(pageConnection) {
  if (!pageConnection || typeof pageConnection !== "object") {
    return { ok: false, reason: "invalid_connection" };
  }
  const { id, company_id, facebook_page_id, connection_status } = pageConnection;
  if (![id, company_id, facebook_page_id, connection_status].every(nonEmptyString)) {
    return { ok: false, reason: "invalid_connection" };
  }
  return {
    ok: true,
    connection: {
      id,
      companyId: company_id,
      facebookPageId: facebook_page_id,
      connectionStatus: connection_status,
    },
  };
}
