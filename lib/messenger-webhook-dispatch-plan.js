/**
 * Build an all-or-nothing, tenant-resolved dispatch plan for a verified Meta
 * webhook payload. Call only after raw-body signature verification.
 * This helper performs no database reads or side effects and is not itself
 * production authorization; callers must supply trusted Page connection rows.
 */
import { normalizeMetaMessengerEvents } from "./meta-webhook-event-normalizer.js";
import { resolveActivePageConnection } from "./messenger-page-routing.js";

export function buildMessengerWebhookDispatchPlan({ payload, pageConnections, companies }) {
  const normalized = normalizeMetaMessengerEvents(payload);
  if (!normalized.ok) return normalized;

  if (!Array.isArray(pageConnections) || !Array.isArray(companies)) {
    return { ok: false, reason: "invalid_routing_data" };
  }

  const pageIds = [...new Set(normalized.events.map(event => event.pageId))];
  const resolvedByPage = new Map();

  for (const pageId of pageIds) {
    const resolved = resolveActivePageConnection({ pageId, pageConnections, companies });
    if (!resolved.ok) {
      return {
        ok: false,
        reason: resolved.reason,
        pageId
      };
    }
    resolvedByPage.set(pageId, resolved);
  }

  return {
    ok: true,
    events: normalized.events.map(event => {
      const route = resolvedByPage.get(event.pageId);
      return {
        ...event,
        companyId: route.companyId,
        pageConnectionId: route.connectionId
      };
    })
  };
}
