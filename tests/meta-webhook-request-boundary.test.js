import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createHmac } from "node:crypto";
import { verifyMetaWebhookHandshake } from "../lib/meta-webhook-handshake.js";
import { verifyAndParseMetaWebhookRequest } from "../lib/meta-webhook-request.js";

const secret = "synthetic-meta-app-secret";

function requestFor(rawBody, signature) {
  const req = Readable.from([Buffer.from(rawBody)]);
  req.headers = {
    ...(signature ? { "x-hub-signature-256": signature } : {}),
    "content-length": String(Buffer.byteLength(rawBody))
  };
  return req;
}

function sign(rawBody) {
  return "sha256=" + createHmac("sha256", secret).update(Buffer.from(rawBody)).digest("hex");
}

test("Meta GET handshake accepts only exact subscribe mode and verification token", () => {
  assert.deepEqual(
    verifyMetaWebhookHandshake({
      query: { "hub.mode": "subscribe", "hub.verify_token": "expected", "hub.challenge": "challenge-123" },
      verifyToken: "expected"
    }),
    { ok: true, challenge: "challenge-123" }
  );
  assert.deepEqual(
    verifyMetaWebhookHandshake({
      query: { "hub.mode": "unsubscribe", "hub.verify_token": "expected", "hub.challenge": "x" },
      verifyToken: "expected"
    }),
    { ok: false }
  );
  assert.deepEqual(
    verifyMetaWebhookHandshake({
      query: { "hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "x" },
      verifyToken: "expected"
    }),
    { ok: false }
  );
  assert.deepEqual(
    verifyMetaWebhookHandshake({
      query: { "hub.mode": "subscribe", "hub.verify_token": "expected", "hub.challenge": "x" },
      verifyToken: ""
    }),
    { ok: false }
  );
});

test("Meta POST request verifies exact raw bytes before returning parsed JSON", async () => {
  const rawBody = JSON.stringify({ object: "page", entry: [{ id: "synthetic-page" }] });
  const result = await verifyAndParseMetaWebhookRequest(requestFor(rawBody, sign(rawBody)), {
    appSecret: secret
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.payload, { object: "page", entry: [{ id: "synthetic-page" }] });
  assert.equal(result.rawBody.toString("utf8"), rawBody);
});

test("Meta POST request rejects a bad signature before JSON parsing", async () => {
  const rawBody = "{not-json";
  const result = await verifyAndParseMetaWebhookRequest(
    requestFor(rawBody, "sha256=" + "0".repeat(64)),
    { appSecret: secret }
  );
  assert.deepEqual(result, { ok: false, status: 401, reason: "invalid_signature" });
});

test("Meta POST request rejects missing signatures", async () => {
  const result = await verifyAndParseMetaWebhookRequest(requestFor("{}", null), {
    appSecret: secret
  });
  assert.deepEqual(result, { ok: false, status: 401, reason: "invalid_signature" });
});

test("Meta POST request rejects signed malformed JSON after signature verification", async () => {
  const rawBody = "{not-json";
  const result = await verifyAndParseMetaWebhookRequest(requestFor(rawBody, sign(rawBody)), {
    appSecret: secret
  });
  assert.deepEqual(result, { ok: false, status: 400, reason: "invalid_json" });
});

test("Meta POST request enforces the raw body size limit", async () => {
  const rawBody = JSON.stringify({ value: "too-large" });
  const result = await verifyAndParseMetaWebhookRequest(requestFor(rawBody, sign(rawBody)), {
    appSecret: secret,
    maxBytes: 4
  });
  assert.deepEqual(result, { ok: false, status: 413, reason: "body_too_large" });
});
