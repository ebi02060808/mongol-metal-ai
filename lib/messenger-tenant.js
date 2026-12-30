import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verify Meta's X-Hub-Signature-256 against the exact raw request bytes.
 * The caller must capture the raw body before JSON parsing.
 */
export function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) return false;
  if (typeof signatureHeader !== "string" || !/^sha256=[a-f0-9]{64}$/i.test(signatureHeader)) return false;
  if (typeof appSecret !== "string" || appSecret.length === 0) return false;

  const supplied = Buffer.from(signatureHeader.slice(7), "hex");
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

/**
 * Resolve exactly one active Page integration. Fail closed for missing,
 * duplicate, inactive, or tokenless mappings.
 */
export function resolveActivePageIntegration(integrations, pageId) {
  if (typeof pageId !== "string" || !pageId.trim()) {
    throw new Error("MISSING_PAGE_ID");
  }

  const matches = (Array.isArray(integrations) ? integrations : [])
    .filter(row => String(row?.page_id || "") === pageId);

  if (matches.length === 0) throw new Error("UNKNOWN_PAGE_ID");
  if (matches.length !== 1) throw new Error("DUPLICATE_PAGE_MAPPING");

  const integration = matches[0];
  if (integration.active !== true) throw new Error("INACTIVE_PAGE");
  if (typeof integration.owner_user_id !== "string" || !integration.owner_user_id.trim()) {
    throw new Error("MISSING_PAGE_OWNER");
  }
  if (typeof integration.page_access_token !== "string" || !integration.page_access_token.trim()) {
    throw new Error("MISSING_PAGE_TOKEN");
  }

  return {
    page_id: pageId,
    owner_user_id: integration.owner_user_id,
    page_access_token: integration.page_access_token
  };
}
