import test from "node:test";
import assert from "node:assert/strict";
import { classifyMetaWebhookPayload } from "../lib/meta-webhook-payload-gate.js";

test("rejects null, primitive and array payloads", () => {
  for (const payload of [null, undefined, "page", 1, [], true]) {
    assert.deepEqual(classifyMetaWebhookPayload(payload), {
      ok: false,
      status: 400,
      reason: "invalid_payload"
    });
  }
});

test("acknowledges a non-Page object without processing it", () => {
  assert.deepEqual(classifyMetaWebhookPayload({ object: "user", entry: [] }), {
    ok: true,
    process: false,
    reason: "unsupported_object"
  });
});

test("rejects a Page payload without an entry array", () => {
  assert.deepEqual(classifyMetaWebhookPayload({ object: "page", entry: {} }), {
    ok: false,
    status: 400,
    reason: "invalid_entries"
  });
});

test("rejects malformed entries before event iteration", () => {
  for (const entry of [null, "not-an-entry", [], { messaging: {} }]) {
    assert.deepEqual(classifyMetaWebhookPayload({ object: "page", entry: [entry] }), {
      ok: false,
      status: 400,
      reason: "invalid_entry"
    });
  }
});

test("accepts valid Page entries with messaging arrays", () => {
  const entries = [{ id: "synthetic-page", messaging: [] }];
  assert.deepEqual(classifyMetaWebhookPayload({ object: "page", entry: entries }), {
    ok: true,
    process: true,
    entries
  });
});

test("accepts valid non-messaging Page change entries without processing messaging", () => {
  const entries = [{ id: "synthetic-page", changes: [] }];
  assert.deepEqual(classifyMetaWebhookPayload({ object: "page", entry: entries }), {
    ok: true,
    process: true,
    entries
  });
});
