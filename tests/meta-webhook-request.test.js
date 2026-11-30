import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createHmac } from "node:crypto";
import { verifyAndParseMetaWebhookRequest } from "../lib/meta-webhook-request.js";

const secret = "synthetic-request-test-secret";
const body = Buffer.from('{"object":"page","entry":[{"id":"page-42"}]}', "utf8");

function signature(bytes = body, key = secret) {
  return "sha256=" + createHmac("sha256", key).update(bytes).digest("hex");
}

function request(chunks, header = signature(), headers = {}) {
  const stream = Readable.from(chunks);
  stream.headers = { "x-hub-signature-256": header, ...headers };
  return stream;
}

test("verifies exact bytes split across stream chunks before returning parsed JSON", async () => {
  const req = request([body.subarray(0, 9), body.subarray(9)]);
  const result = await verifyAndParseMetaWebhookRequest(req, { appSecret: secret });
  assert.equal(result.ok, true);
  assert.deepEqual(result.payload, { object: "page", entry: [{ id: "page-42" }] });
  assert.deepEqual(result.rawBody, body);
});

test("rejects invalid signature before attempting JSON parsing", async () => {
  const malformedJson = Buffer.from("{not-json");
  const result = await verifyAndParseMetaWebhookRequest(
    request([malformedJson], signature(body)),
    { appSecret: secret }
  );
  assert.deepEqual(
    { ok: result.ok, status: result.status, reason: result.reason },
    { ok: false, status: 401, reason: "invalid_signature" }
  );
});

test("parses JSON only after a valid signature and reports signed malformed JSON", async () => {
  const malformedJson = Buffer.from("{not-json");
  const result = await verifyAndParseMetaWebhookRequest(
    request([malformedJson], signature(malformedJson)),
    { appSecret: secret }
  );
  assert.deepEqual(
    { ok: result.ok, status: result.status, reason: result.reason },
    { ok: false, status: 400, reason: "invalid_json" }
  );
});

test("rejects missing signature without accepting a parsed body fallback", async () => {
  const req = request([body], "");
  req.body = JSON.parse(body.toString("utf8"));
  const result = await verifyAndParseMetaWebhookRequest(req, { appSecret: secret });
  assert.deepEqual(
    { ok: result.ok, status: result.status, reason: result.reason },
    { ok: false, status: 401, reason: "invalid_signature" }
  );
});

test("rejects an oversized body using Content-Length before reading", async () => {
  const req = request([body], signature(), { "content-length": "9999" });
  const result = await verifyAndParseMetaWebhookRequest(req, { appSecret: secret, maxBytes: 100 });
  assert.deepEqual(
    { ok: result.ok, status: result.status, reason: result.reason },
    { ok: false, status: 413, reason: "body_too_large" }
  );
});

test("rejects an oversized chunked body while reading", async () => {
  const req = request([body], signature());
  const result = await verifyAndParseMetaWebhookRequest(req, { appSecret: secret, maxBytes: 10 });
  assert.deepEqual(
    { ok: result.ok, status: result.status, reason: result.reason },
    { ok: false, status: 413, reason: "body_too_large" }
  );
});

test("rejects a request without a raw async stream", async () => {
  const result = await verifyAndParseMetaWebhookRequest(
    { headers: { "x-hub-signature-256": signature() }, body: JSON.parse(body.toString("utf8")) },
    { appSecret: secret }
  );
  assert.deepEqual(
    { ok: result.ok, status: result.status, reason: result.reason },
    { ok: false, status: 400, reason: "raw_body_unavailable" }
  );
});

test("rejects malformed Content-Length", async () => {
  const req = request([body], signature(), { "content-length": "10 bytes" });
  const result = await verifyAndParseMetaWebhookRequest(req, { appSecret: secret });
  assert.deepEqual(
    { ok: result.ok, status: result.status, reason: result.reason },
    { ok: false, status: 400, reason: "invalid_content_length" }
  );
});

test("rejects a stream that yields decoded strings instead of raw bytes", async () => {
  const req = request(["decoded text"], signature());
  const result = await verifyAndParseMetaWebhookRequest(req, { appSecret: secret });
  assert.deepEqual(
    { ok: result.ok, status: result.status, reason: result.reason },
    { ok: false, status: 400, reason: "raw_body_unavailable" }
  );
});

test("rejects invalid signature even when JSON is valid and content length is correct", async () => {
  const req = request([body], signature(body, "another-secret"), { "content-length": String(body.length) });
  const result = await verifyAndParseMetaWebhookRequest(req, { appSecret: secret });
  assert.deepEqual(
    { ok: result.ok, status: result.status, reason: result.reason },
    { ok: false, status: 401, reason: "invalid_signature" }
  );
});
