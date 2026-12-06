import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createHmac } from "node:crypto";
import signatureProbe from "../api/webhook-signature-probe.js";
import { runQuotePdfDeliveryBoundary } from "../lib/messenger-media-boundaries.js";

function responseRecorder() {
  return {
    statusCode: 200, body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

const secret = "synthetic-meta-app-secret";
const payload = { object: "page", entry: [{ id: "page-a", messaging: [] }] };
const rawBody = Buffer.from(JSON.stringify(payload));
const signature = "sha256=" + createHmac("sha256", secret).update(rawBody).digest("hex");
function signedRequest(method = "POST", sig = signature) {
  const req = Readable.from([rawBody]);
  req.method = method;
  req.headers = { "x-hub-signature-256": sig, "content-length": String(rawBody.length) };
  return req;
}

test("signature probe is hidden in production", async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const res = responseRecorder();
    await signatureProbe(signedRequest(), res);
    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.body, { ok: false, error: "not_found" });
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test("signature probe rejects non-POST methods", async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  try {
    const res = responseRecorder();
    await signatureProbe(signedRequest("GET"), res);
    assert.equal(res.statusCode, 405);
    assert.equal(res.body.error, "method_not_allowed");
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test("signature probe reports missing secret without exposing payload", async () => {
  const previousMode = process.env.NODE_ENV, previousSecret = process.env.META_APP_SECRET;
  process.env.NODE_ENV = "test";
  delete process.env.META_APP_SECRET;
  try {
    const res = responseRecorder();
    await signatureProbe(signedRequest(), res);
    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.body, { ok: false, error: "signature_secret_not_configured" });
  } finally {
    if (previousMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousMode;
    if (previousSecret === undefined) delete process.env.META_APP_SECRET;
    else process.env.META_APP_SECRET = previousSecret;
  }
});

test("signature probe rejects invalid signature and returns metadata only for valid signature", async () => {
  const previousMode = process.env.NODE_ENV, previousSecret = process.env.META_APP_SECRET;
  process.env.NODE_ENV = "test";
  process.env.META_APP_SECRET = secret;
  try {
    const invalid = responseRecorder();
    await signatureProbe(signedRequest("POST", "sha256=" + "0".repeat(64)), invalid);
    assert.equal(invalid.statusCode, 401);
    assert.equal(invalid.body.verified, undefined);

    const valid = responseRecorder();
    await signatureProbe(signedRequest(), valid);
    assert.equal(valid.statusCode, 200);
    assert.deepEqual(valid.body, { ok: true, verified: true, entryCount: 1 });
    assert.equal(JSON.stringify(valid.body).includes("page-a"), false);
  } finally {
    if (previousMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousMode;
    if (previousSecret === undefined) delete process.env.META_APP_SECRET;
    else process.env.META_APP_SECRET = previousSecret;
  }
});

const connection = {
  id: "page-connection-a", company_id: "company-a", page_id: "page-a",
  status: "active", credential_secret_ref: "secret://page-a"
};
const admin = { user_id: "admin-a", company_id: "company-a", role: "admin", status: "active" };
const records = {
  orders: [{ id: "order-a", company_id: "company-a", assigned_to: null }],
  sessions: [{
    id: "session-a", company_id: "company-a", page_connection_id: "page-connection-a",
    page_id: "page-a", order_id: "order-a", sender_id: "sender-a"
  }],
  photos: [],
  quotePdfs: [{
    id: "pdf-a", company_id: "company-a", page_connection_id: "page-connection-a",
    order_id: "order-a", storage_path: "company-a/orders/order-a/quote.pdf"
  }]
};
function deliveryHarness(overrides = {}) {
  const calls = [];
  return {
    calls,
    args: {
      member: admin, connection, orderId: "order-a",
      loadDeliveryRecords: async scope => { calls.push(["load", scope]); return records; },
      resolvePageCredential: async ref => { calls.push(["credential", ref]); return "mock-page-token"; },
      downloadPdf: async path => { calls.push(["download", path]); return Buffer.from("%PDF-mock"); },
      sendPdf: async args => { calls.push(["send", args.senderId, args.pageAccessToken]); },
      ...overrides
    }
  };
}

test("mock PDF route boundary sends only after scoped metadata, credential and download succeed", async () => {
  const { calls, args } = deliveryHarness();
  const result = await runQuotePdfDeliveryBoundary(args);
  assert.deepEqual(result, { ok: true, sent: true });
  assert.deepEqual(calls.map(call => call[0]), ["load", "credential", "download", "send"]);
  assert.deepEqual(calls[0][1], {
    company_id: "company-a", page_connection_id: "page-connection-a",
    page_id: "page-a", order_id: "order-a"
  });
  assert.deepEqual(calls[3], ["send", "sender-a", "mock-page-token"]);
});

test("mock PDF route blocks an employee not assigned to the order before credential or provider calls", async () => {
  const calls = [];
  const { args } = deliveryHarness({
    member: { user_id: "staff-b", company_id: "company-a", role: "employee", status: "active" },
    resolvePageCredential: async () => { calls.push("credential"); return "token"; },
    downloadPdf: async () => { calls.push("download"); return Buffer.from("pdf"); },
    sendPdf: async () => { calls.push("send"); }
  });
  const result = await runQuotePdfDeliveryBoundary(args);
  assert.equal(result.reason, "order_access_denied");
  assert.deepEqual(calls, []);
});

test("mock PDF route does not send when storage download fails", async () => {
  const calls = [];
  const { args } = deliveryHarness({
    downloadPdf: async () => { calls.push("download"); throw new Error("storage unavailable"); },
    sendPdf: async () => { calls.push("send"); }
  });
  const result = await runQuotePdfDeliveryBoundary(args);
  assert.equal(result.reason, "quote_pdf_download_failed");
  assert.deepEqual(calls, ["download"]);
});

test("mock PDF route reports provider failure without retrying or leaking credentials", async () => {
  const calls = [];
  const { args } = deliveryHarness({
    sendPdf: async ({ pageAccessToken }) => { calls.push(["send", pageAccessToken]); throw new Error("provider rejected"); }
  });
  const result = await runQuotePdfDeliveryBoundary(args);
  assert.equal(result.reason, "quote_pdf_send_failed");
  assert.equal(JSON.stringify(result).includes("mock-page-token"), false);
  assert.deepEqual(calls, [["send", "mock-page-token"]]);
});
