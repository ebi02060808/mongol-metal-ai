import { verifyMetaWebhookSignature } from "./meta-webhook-signature.js";

const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

export async function readRawWebhookBody(req, maxBytes = DEFAULT_MAX_BODY_BYTES) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new TypeError("Invalid webhook body size limit");
  }
  if (!req || typeof req[Symbol.asyncIterator] !== "function") {
    const error = new Error("Raw request stream unavailable");
    error.code = "raw_body_unavailable";
    throw error;
  }

  const contentLength = req.headers?.["content-length"];
  if (contentLength !== undefined) {
    if (!/^\d+$/.test(String(contentLength))) {
      const error = new Error("Invalid Content-Length");
      error.code = "invalid_content_length";
      throw error;
    }
    if (Number(contentLength) > maxBytes) {
      const error = new Error("Webhook body exceeds size limit");
      error.code = "body_too_large";
      throw error;
    }
  }

  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    if (!(Buffer.isBuffer(chunk) || chunk instanceof Uint8Array)) {
      const error = new Error("Request stream did not provide raw bytes");
      error.code = "raw_body_unavailable";
      throw error;
    }
    totalBytes += chunk.byteLength;
    if (totalBytes > maxBytes) {
      const error = new Error("Webhook body exceeds size limit");
      error.code = "body_too_large";
      throw error;
    }
    chunks.push(Buffer.from(chunk));
  }

  return Buffer.concat(chunks, totalBytes);
}

/**
 * Read exact request bytes, verify Meta HMAC, then and only then parse JSON.
 * Does not write responses, log, access environment variables, or perform side effects.
 */
export async function verifyAndParseMetaWebhookRequest(
  req,
  { appSecret, maxBytes = DEFAULT_MAX_BODY_BYTES } = {}
) {
  const signature = req?.headers?.["x-hub-signature-256"];
  if (typeof signature !== "string" || !signature) {
    return { ok: false, status: 401, reason: "invalid_signature" };
  }

  let rawBody;
  try {
    rawBody = await readRawWebhookBody(req, maxBytes);
  } catch (error) {
    const reason = error?.code || "raw_body_read_failed";
    const status = reason === "body_too_large" ? 413 : 400;
    return { ok: false, status, reason };
  }

  if (!verifyMetaWebhookSignature({ rawBody, signature, appSecret })) {
    return { ok: false, status: 401, reason: "invalid_signature" };
  }

  let payload;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return { ok: false, status: 400, reason: "invalid_json" };
  }

  return { ok: true, rawBody, payload };
}
