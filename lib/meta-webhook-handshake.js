/**
 * Pure Meta webhook GET handshake decision.
 * Keeps the existing strict subscribe-mode and exact-token contract.
 */
export function verifyMetaWebhookHandshake({ query, verifyToken } = {}) {
  const mode = query?.["hub.mode"];
  const token = query?.["hub.verify_token"];
  const challenge = query?.["hub.challenge"];

  if (mode === "subscribe" && typeof verifyToken === "string" &&
      verifyToken.length > 0 && token === verifyToken) {
    return { ok: true, challenge };
  }

  return { ok: false };
}
