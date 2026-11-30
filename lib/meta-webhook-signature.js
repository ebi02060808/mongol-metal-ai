import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verify Meta's X-Hub-Signature-256 against the exact raw request bytes.
 * The caller must capture rawBody before JSON parsing or body normalization.
 * This helper performs no request parsing, logging, I/O, or secret retrieval.
 */
export function verifyMetaWebhookSignature({ rawBody, signature, appSecret }) {
  if (
    typeof appSecret !== "string" ||
    appSecret.length === 0 ||
    typeof signature !== "string" ||
    !/^sha256=[0-9a-f]{64}$/i.test(signature) ||
    !(Buffer.isBuffer(rawBody) || rawBody instanceof Uint8Array) ||
    rawBody.byteLength === 0
  ) {
    return false;
  }

  const suppliedDigest = Buffer.from(signature.slice("sha256=".length), "hex");
  if (suppliedDigest.length !== 32) return false;

  const expectedDigest = createHmac("sha256", appSecret)
    .update(rawBody)
    .digest();

  return timingSafeEqual(expectedDigest, suppliedDigest);
}
