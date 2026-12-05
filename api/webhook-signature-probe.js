import { verifyAndParseMetaWebhookRequest } from "../lib/meta-webhook-request.js";

export const config = {
  api: { bodyParser: false }
};

/**
 * Non-production signature probe.
 * Verifies Meta's raw-body signature and payload shape, then returns metadata only.
 * It intentionally has no Supabase, Messenger, storage, or customer-data side effects.
 */
export default async function handler(req, res) {
  // This diagnostic endpoint is only for non-production signature rehearsals.
  if (process.env.NODE_ENV === "production") {
    return res.status(404).json({ ok: false, error: "not_found" });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "method_not_allowed" });
  }

  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret) {
    return res.status(503).json({ ok: false, error: "signature_secret_not_configured" });
  }

  const result = await verifyAndParseMetaWebhookRequest(req, { appSecret });
  if (!result.ok) {
    return res.status(result.status).json({ ok: false, error: result.reason });
  }

  if (
    !result.payload ||
    typeof result.payload !== "object" ||
    !Array.isArray(result.payload.entry)
  ) {
    return res.status(400).json({ ok: false, error: "invalid_payload" });
  }

  return res.status(200).json({
    ok: true,
    verified: true,
    entryCount: result.payload.entry.length
  });
}
