import test from "node:test";
import assert from "node:assert/strict";
import { verifyMetaWebhookHandshake } from "../lib/meta-webhook-handshake.js";

test("Meta GET handshake accepts subscribe mode and exact configured token", () => {
  assert.deepEqual(
    verifyMetaWebhookHandshake({
      query: { "hub.mode": "subscribe", "hub.verify_token": "expected", "hub.challenge": "challenge-123" },
      verifyToken: "expected"
    }),
    { ok: true, challenge: "challenge-123" }
  );
});

test("Meta GET handshake rejects wrong mode", () => {
  assert.deepEqual(
    verifyMetaWebhookHandshake({
      query: { "hub.mode": "unsubscribe", "hub.verify_token": "expected", "hub.challenge": "x" },
      verifyToken: "expected"
    }),
    { ok: false }
  );
});

test("Meta GET handshake rejects wrong token", () => {
  assert.deepEqual(
    verifyMetaWebhookHandshake({
      query: { "hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "x" },
      verifyToken: "expected"
    }),
    { ok: false }
  );
});

test("Meta GET handshake fails closed when configured token is missing or query is absent", () => {
  assert.deepEqual(verifyMetaWebhookHandshake({ query: {}, verifyToken: "" }), { ok: false });
  assert.deepEqual(verifyMetaWebhookHandshake({ query: undefined, verifyToken: "expected" }), { ok: false });
});
