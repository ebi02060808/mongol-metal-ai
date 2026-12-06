import { resolveVerifiedMessengerWebhookContext } from "./messenger-verified-webhook-context.js";

/**
 * Mockable orchestration boundary for integration tests and future route wiring.
 * All dependencies are injected; this module has no production side effects.
 * Required order: signature verification -> trusted connection lookup ->
 * tenant routing -> secret resolution -> event dispatch.
 */
export async function runVerifiedMessengerWebhookBoundary({
  request, verifyRequest, loadTrustedRoutingData, resolvePageCredential, dispatchEvent
} = {}) {
  if (typeof verifyRequest !== "function" ||
      typeof loadTrustedRoutingData !== "function" ||
      typeof resolvePageCredential !== "function" ||
      typeof dispatchEvent !== "function") {
    return { ok: false, status: 500, reason: "missing_boundary_dependency", dispatched: 0 };
  }
  let verified;
  try { verified = await verifyRequest(request); }
  catch { return { ok: false, status: 401, reason: "signature_verification_failed", dispatched: 0 }; }
  if (!verified?.ok || !verified.payload) return {
    ok: false, status: Number.isInteger(verified?.status) ? verified.status : 401,
    reason: verified?.reason || "signature_verification_failed", dispatched: 0
  };
  let routingData;
  try { routingData = await loadTrustedRoutingData(); }
  catch { return { ok: false, status: 503, reason: "routing_data_unavailable", dispatched: 0 }; }
  const context = resolveVerifiedMessengerWebhookContext({
    signatureVerified: true, payload: verified.payload,
    pageConnections: routingData?.pageConnections, companies: routingData?.companies
  });
  if (!context.ok) return { ok: false, status: 403, reason: context.reason, dispatched: 0 };
  const credentials = new Map();
  for (const event of context.events) {
    if (credentials.has(event.pageConnectionId)) continue;
    let credential;
    try { credential = await resolvePageCredential(event.credentialSecretRef); }
    catch { return { ok: false, status: 503, reason: "page_credential_unavailable", dispatched: 0 }; }
    if (typeof credential !== "string" || !credential.trim()) {
      return { ok: false, status: 503, reason: "page_credential_unavailable", dispatched: 0 };
    }
    credentials.set(event.pageConnectionId, credential);
  }
  let dispatched = 0;
  for (const event of context.events) {
    if (!event.processable) continue;
    try {
      await dispatchEvent({ event, pageAccessToken: credentials.get(event.pageConnectionId) });
      dispatched += 1;
    } catch { return { ok: false, status: 502, reason: "event_dispatch_failed", dispatched }; }
  }
  return { ok: true, status: 200, dispatched };
}