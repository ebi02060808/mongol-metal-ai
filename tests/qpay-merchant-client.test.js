import test from "node:test";
import assert from "node:assert/strict";
import { createQPayMerchantClient } from "../lib/qpay-merchant-client.js";

const baseConfig = {
  baseUrl: "https://merchant-sandbox.qpay.mn",
  clientId: "test-client",
  clientSecret: "test-secret",
  timeoutMs: 3000
};

function response(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return payload; }
  };
}

function tokenPayload(expiresIn = 1800000000, accessToken = "token-1") {
  return { access_token: accessToken, expires_in: expiresIn };
}

function invoiceResponse(id = "qpay-invoice-1") {
  return { invoice_id: id, qr_text: "qr" };
}

test("requires an explicitly injected transport and allowlisted QPay host", () => {
  assert.equal(createQPayMerchantClient({
    ...baseConfig, fetchImpl: undefined
  }).error.code, "missing_injected_transport");
  assert.equal(createQPayMerchantClient({
    ...baseConfig, baseUrl: "https://attacker.example", fetchImpl: async () => response({})
  }).error.code, "invalid_base_url");
  assert.equal(createQPayMerchantClient({
    ...baseConfig, baseUrl: "http://merchant.qpay.mn", fetchImpl: async () => response({})
  }).error.code, "invalid_base_url");
});

test("obtains token using Basic auth, reuses it, and never returns it to caller", async () => {
  const calls = [];
  const client = createQPayMerchantClient({
    ...baseConfig,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return url.endsWith("/v2/auth/token")
        ? response(tokenPayload())
        : response(invoiceResponse(`invoice-${calls.length}`));
    }
  });
  const first = await client.createInvoice({ invoice_code: "MM", amount: 1 });
  const second = await client.createInvoice({ invoice_code: "MM", amount: 1 });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(calls.filter(x => x.url.endsWith("/v2/auth/token")).length, 1);
  assert.equal(calls[0].url, "https://merchant-sandbox.qpay.mn/v2/auth/token");
  assert.equal(calls[0].options.headers.Authorization,
    `Basic ${Buffer.from("test-client:test-secret").toString("base64")}`);
  assert.equal(calls[1].options.headers.Authorization, "Bearer token-1");
  assert.equal(JSON.stringify(first).includes("token-1"), false);
});

test("refreshes expired and near-expiry tokens by requesting a new token", async () => {
  let now = 1800000000000;
  let tokenNumber = 0;
  const client = createQPayMerchantClient({
    ...baseConfig,
    now: () => now,
    refreshSkewSeconds: 60,
    fetchImpl: async url => url.endsWith("/v2/auth/token")
      ? response(tokenPayload(Math.floor(now / 1000) + 30, `token-${++tokenNumber}`))
      : response(invoiceResponse())
  });
  await client.createInvoice({ invoice_code: "MM" });
  now += 1000;
  await client.createInvoice({ invoice_code: "MM" });
  assert.equal(tokenNumber, 2);
});

test("coalesces simultaneous token requests into one provider request", async () => {
  let tokenCalls = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const client = createQPayMerchantClient({
    ...baseConfig,
    fetchImpl: async url => {
      if (url.endsWith("/v2/auth/token")) {
        tokenCalls += 1;
        await gate;
        return response(tokenPayload());
      }
      return response(invoiceResponse());
    }
  });
  const first = client.createInvoice({ invoice_code: "MM", sender_invoice_no: "A" });
  const second = client.createInvoice({ invoice_code: "MM", sender_invoice_no: "B" });
  await Promise.resolve();
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(tokenCalls, 1);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
});

test("creates invoice with bearer token and normalizes QR response", async () => {
  const calls = [];
  const client = createQPayMerchantClient({
    ...baseConfig,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("/v2/auth/token")) return response(tokenPayload());
      return response({
        invoice_id: "qpay-invoice-1",
        qr_text: "qr",
        urls: [{ name: "Bank", link: "bank://pay" }]
      });
    }
  });
  const result = await client.createInvoice({ invoice_code: "MM", amount: 250000 });
  assert.equal(result.ok, true);
  assert.equal(result.invoice.invoiceId, "qpay-invoice-1");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, "https://merchant-sandbox.qpay.mn/v2/invoice");
  assert.equal(calls[1].options.headers.Authorization, "Bearer token-1");
  assert.equal(JSON.parse(calls[1].options.body).amount, 250000);
});

test("checks payment using bearer token and exact payment matching", async () => {
  const client = createQPayMerchantClient({
    ...baseConfig,
    fetchImpl: async url => url.endsWith("/v2/auth/token")
      ? response(tokenPayload())
      : response({ rows: [{
          payment_id: "pay-1",
          payment_date: "2026-12-05T10:00:00Z",
          payment_status: "PAID",
          payment_amount: "250000",
          payment_currency: "MNT",
          object_id: "invoice-1"
        }] })
  });
  const result = await client.checkPayment({
    object_type: "INVOICE", object_id: "invoice-1",
    offset: { page_number: 1, page_limit: 10 }
  }, "invoice-1", 250000);
  assert.equal(result.ok, true);
  assert.equal(result.status, "paid");
  assert.equal(result.payments[0].paymentId, "pay-1");
});

test("does not retry invoice POST on provider server error", async () => {
  let calls = 0;
  const client = createQPayMerchantClient({
    ...baseConfig,
    fetchImpl: async url => {
      calls += 1;
      return url.endsWith("/v2/auth/token")
        ? response(tokenPayload())
        : response({ message: "sensitive provider body" }, 503);
    }
  });
  const result = await client.createInvoice({ invoice_code: "MM" });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "provider_unavailable");
  assert.equal(calls, 2);
  assert.equal(JSON.stringify(result).includes("sensitive"), false);
});

test("returns safe timeout and invalid JSON errors without provider body leakage", async () => {
  const timeoutClient = createQPayMerchantClient({
    ...baseConfig,
    fetchImpl: async () => {
      const error = new Error("secret-bearing transport details");
      error.name = "AbortError";
      throw error;
    }
  });
  const timeout = await timeoutClient.createInvoice({ invoice_code: "MM" });
  assert.equal(timeout.error.code, "provider_timeout");
  assert.equal(JSON.stringify(timeout).includes("secret-bearing"), false);

  const jsonClient = createQPayMerchantClient({
    ...baseConfig,
    fetchImpl: async () => ({ ok: true, status: 200, async json() { throw new Error("raw"); } })
  });
  assert.equal((await jsonClient.createInvoice({ invoice_code: "MM" })).error.code,
    "provider_invalid_json");
});
