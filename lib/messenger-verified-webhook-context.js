/**
 * Fail-closed boundary for the future multi-company Messenger integration.
 *
 * This helper must receive the payload returned by
 * verifyAndParseMetaWebhookRequest and the trusted server-side connection rows.
 * It never reads the database, retrieves secrets, calls Meta, or performs writes.
 * The credential reference is returned; the Page access token is never returned.
 */
import { normalizeMetaMessengerEvents } from "./meta-webhook-event-normalizer.js";
import { resolveActivePageConnection } from "./messenger-page-routing.js";

function fail(reason, extra = {}) {
  return { ok: false, reason, events: [], ...extra };
}

export function resolveVerifiedMessengerWebhookContext({
  signatureVerified,
  payload,
  pageConnections,
  companies
} = {}) {
  if (signatureVerified !== true) {
    return fail("signature_not_verified");
  }
  if (!payload || payload.object !== "page") {
    return fail("invalid_page_payload");
  }

  const normalized = normalizeMetaMessengerEvents(payload);
  if (!normalized.ok) return fail(normalized.reason);

  if (!Array.isArray(pageConnections) || !Array.isArray(companies)) {
    return fail("invalid_routing_data");
  }

  const pageIds = [...new Set(normalized.events.map(event => event.pageId))];
  const routes = new Map();

  for (const pageId of pageIds) {
    const resolved = resolveActivePageConnection({ pageId, pageConnections, companies });
    if (!resolved.ok) return fail(resolved.reason, { pageId });

    const matches = pageConnections.filter(connection =>
      connection?.id === resolved.connectionId &&
      connection?.page_id === pageId &&
      connection?.company_id === resolved.companyId &&
      connection?.status === "active"
    );
    if (matches.length !== 1) return fail("ambiguous_page_connection", { pageId });

    const connection = matches[0];
    if (typeof connection.credential_secret_ref !== "string" ||
        !connection.credential_secret_ref.trim()) {
      return fail("missing_page_credential_reference", { pageId });
    }

    // Explicit allow-list: never copy tokens or arbitrary DB fields into context.
    routes.set(pageId, {
      companyId: resolved.companyId,
      pageConnectionId: resolved.connectionId,
      pageId,
      credentialSecretRef: connection.credential_secret_ref
    });
  }

  return {
    ok: true,
    events: normalized.events.map(event => ({
      ...event,
      ...routes.get(event.pageId)
    }))
  };
}

/**
 * Declarative equality filters for future Supabase reads/writes. Callers must
 * apply every listed key to the corresponding query; sender ID, order number,
 * phone, and order ID are never sufficient tenant selectors by themselves.
 */
export function buildMessengerTenantQueryScope(connection) {
  if (!connection ||
      typeof connection.company_id !== "string" || !connection.company_id.trim() ||
      typeof connection.id !== "string" || !connection.id.trim() ||
      typeof connection.page_id !== "string" || !connection.page_id.trim() ||
      connection.status !== "active") {
    return fail("invalid_active_page_connection");
  }

  const companyId = connection.company_id;
  const pageConnectionId = connection.id;
  const pageId = connection.page_id;

  return {
    ok: true,
    orders: { company_id: companyId },
    sessions: {
      company_id: companyId,
      page_connection_id: pageConnectionId,
      page_id: pageId
    },
    photos: {
      company_id: companyId,
      page_connection_id: pageConnectionId
    },
    quotePdfs: {
      company_id: companyId,
      page_connection_id: pageConnectionId
    }
  };
}
