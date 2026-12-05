import {
  normalizeQPayTokenResponse,
  normalizeQPayInvoiceResponse,
  normalizeQPayPaymentCheckResponse
} from "./qpay-provider-adapter.js";

const ALLOWED_ORIGINS = new Set([
  "https://merchant-sandbox.qpay.mn",
  "https://merchant.qpay.mn"
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function safeError(code, status = null) {
  return { ok: false, error: { code, httpStatus: status } };
}

function validateConfig({ baseUrl, clientId, clientSecret, fetchImpl, timeoutMs }) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    return "invalid_base_url";
  }
  if (!ALLOWED_ORIGINS.has(url.origin) || url.pathname !== "/" ||
      url.search || url.hash || url.username || url.password) return "invalid_base_url";
  if (typeof clientId !== "string" || !clientId.trim() ||
      typeof clientSecret !== "string" || !clientSecret.trim()) return "missing_credentials";
  if (typeof fetchImpl !== "function") return "missing_injected_transport";
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    return "invalid_timeout";
  }
  return null;
}

function mapHttpFailure(status) {
  if (status === 401 || status === 403) return "provider_auth_failed";
  if (status === 429) return "provider_rate_limited";
  if (status >= 500) return "provider_unavailable";
  return "provider_rejected_request";
}

/**
 * Server-only Merchant V2 transport.
 * Network access is impossible unless a caller explicitly injects fetchImpl.
 * No automatic retry is made for any POST (especially invoice creation).
 */
export function createQPayMerchantClient({
  baseUrl,
  clientId,
  clientSecret,
  fetchImpl,
  now = () => Date.now(),
  timeoutMs = 10000,
  refreshSkewSeconds = 60
}) {
  const configError = validateConfig({
    baseUrl, clientId, clientSecret, fetchImpl, timeoutMs
  });
  if (configError) return { ok: false, error: { code: configError } };
  if (typeof now !== "function" ||
      !Number.isSafeInteger(refreshSkewSeconds) ||
      refreshSkewSeconds < 0 || refreshSkewSeconds > 600) {
    return { ok: false, error: { code: "invalid_token_cache_config" } };
  }

  const origin = new URL(baseUrl).origin;
  let cachedToken = null;
  let tokenRequest = null;

  async function requestJson(path, { method = "POST", headers = {}, body } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${origin}${path}`, {
        method,
        headers: { Accept: "application/json", ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal
      });
      if (!response || typeof response.status !== "number" ||
          typeof response.json !== "function") {
        return safeError("provider_invalid_http_response");
      }
      if (!response.ok) return safeError(mapHttpFailure(response.status), response.status);
      let payload;
      try {
        payload = await response.json();
      } catch {
        return safeError("provider_invalid_json", response.status);
      }
      if (!isRecord(payload)) return safeError("provider_invalid_json", response.status);
      return { ok: true, payload };
    } catch (error) {
      return safeError(error?.name === "AbortError"
        ? "provider_timeout" : "provider_network_error");
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchNewToken() {
    const basic = Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");
    const result = await requestJson("/v2/auth/token", {
      headers: { Authorization: `Basic ${basic}` }
    });
    if (!result.ok) return result;
    const normalized = normalizeQPayTokenResponse(result.payload);
    if (!normalized.ok) return safeError(normalized.reason);
    cachedToken = normalized.token;
    return { ok: true, token: cachedToken };
  }

  async function getAccessToken() {
    const nowSeconds = Math.floor(now() / 1000);
    if (cachedToken &&
        cachedToken.expiresAtUnixSeconds > nowSeconds + refreshSkewSeconds) {
      return { ok: true, accessToken: cachedToken.accessToken };
    }
    if (!tokenRequest) {
      tokenRequest = fetchNewToken().finally(() => {
        tokenRequest = null;
      });
    }
    const result = await tokenRequest;
    return result.ok
      ? { ok: true, accessToken: result.token.accessToken }
      : result;
  }

  async function postAuthorized(path, payload) {
    const token = await getAccessToken();
    if (!token.ok) return token;
    return requestJson(path, {
      headers: {
        Authorization: `Bearer ${token.accessToken}`,
        "Content-Type": "application/json"
      },
      body: payload
    });
  }

  return {
    ok: true,

    async getAccessToken() {
      return getAccessToken();
    },

    async createInvoice(payload) {
      if (!isRecord(payload)) return safeError("invalid_invoice_payload");
      const result = await postAuthorized("/v2/invoice", payload);
      if (!result.ok) return result;
      const invoice = normalizeQPayInvoiceResponse(result.payload);
      return invoice.ok ? invoice : safeError(invoice.reason);
    },

    async checkPayment(payload, expectedInvoiceId, expectedAmountMnt) {
      if (!isRecord(payload)) return safeError("invalid_payment_check_payload");
      const result = await postAuthorized("/v2/payment/check", payload);
      if (!result.ok) return result;
      const payment = normalizeQPayPaymentCheckResponse(
        result.payload, expectedInvoiceId, expectedAmountMnt
      );
      return payment.ok ? payment : safeError(payment.reason);
    },

    clearTokenCache() {
      cachedToken = null;
    }
  };
}
