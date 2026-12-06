/**
 * Validate the outer Meta webhook payload envelope after raw-body signature
 * verification and JSON parsing. This helper has no side effects.
 */
export function classifyMetaWebhookPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, status: 400, reason: "invalid_payload" };
  }

  if (payload.object !== "page") {
    return { ok: true, process: false, reason: "unsupported_object" };
  }

  if (!Array.isArray(payload.entry)) {
    return { ok: false, status: 400, reason: "invalid_entries" };
  }

  return { ok: true, process: true, entries: payload.entry };
}
