import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import handler from "../api/webhook-signature-probe.js";

function makeRequest({ body, signature, method = "POST" }) {
  const bytes = Buffer.from(body);
  return {
    method,
    headers: signature ? { "x-hub-signature-256": signature } : {},
    async *[Symbol.asyncIterator]() {
      yield bytes;
    }
  };
}

function makeResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    }
  };
}

function sign(body, secret) {
  return "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
}

test("probe accepts valid signature and returns only entry count", async () => {
  const secret = "synthetic-test-secret";
  const body = JSON.stringify({ object: "page", entry: [{ id: "page-test" }] });
  process.env.META_APP_SECRET = secret;
  const req = makeRequest({ body, signature: sign(body, secret) });
  const res = makeResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true, verified: true, entryCount: 1 });
});

test("probe rejects invalid signature without processing payload", async () => {
  process.env.META_APP_SECRET = "synthetic-test-secret";
  const body = JSON.stringify({ object: "page", entry: [{ id: "page-test" }] });
  const req = makeRequest({ body, signature: "sha256=" + "0".repeat(64) });
  const res = makeResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { ok: false, error: "invalid_signature" });
});

test("probe rejects invalid payload shape after signature verification", async () => {
  const secret = "synthetic-test-secret";
  const body = JSON.stringify({ object: "page", notEntry: [] });
  process.env.META_APP_SECRET = secret;
  const req = makeRequest({ body, signature: sign(body, secret) });
  const res = makeResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { ok: false, error: "invalid_payload" });
});

test("probe rejects non-POST requests", async () => {
  const req = makeRequest({ body: "", method: "GET" });
  const res = makeResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 405);
  assert.deepEqual(res.body, { ok: false, error: "method_not_allowed" });
});

test("probe fails closed when app secret is absent", async () => {
  const previous = process.env.META_APP_SECRET;
  delete process.env.META_APP_SECRET;
  const req = makeRequest({ body: "{}" });
  const res = makeResponse();

  try {
    await handler(req, res);
    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.body, { ok: false, error: "signature_secret_not_configured" });
  } finally {
    if (previous === undefined) delete process.env.META_APP_SECRET;
    else process.env.META_APP_SECRET = previous;
  }
});


test("non-production signature probe is unavailable in production", async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const req = makeRequest({ body: JSON.stringify({ object: "page", entry: [] }) });
  const res = makeResponse();
  try {
    await handler(req, res);
    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.body, { ok: false, error: "not_found" });
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});
