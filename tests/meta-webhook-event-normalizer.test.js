import test from "node:test";
import assert from "node:assert/strict";
import { normalizeMetaMessengerEvents } from "../lib/meta-webhook-event-normalizer.js";

const message = (overrides = {}) => ({
  sender: { id: "user-1" },
  recipient: { id: "page-1" },
  timestamp: 1700000000000,
  message: { mid: "mid.1", text: "private customer text" },
  ...overrides
});

test("normalizes message metadata without returning customer message content", () => {
  const result = normalizeMetaMessengerEvents({
    object: "page",
    entry: [{ id: "page-1", messaging: [message()] }]
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.events[0], {
    pageId: "page-1",
    senderId: "user-1",
    recipientId: "page-1",
    timestamp: 1700000000000,
    eventType: "message",
    processable: true,
    messageId: "mid.1",
    idempotencyKey: "page:page-1:message:mid.1"
  });
  assert.equal(JSON.stringify(result).includes("private customer text"), false);
});

test("normalizes multiple Pages without mixing their Page IDs", () => {
  const result = normalizeMetaMessengerEvents({
    entry: [
      { id: "page-1", messaging: [message()] },
      { id: "page-2", messaging: [message({ recipient: { id: "page-2" } })] }
    ]
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.events.map(event => event.pageId), ["page-1", "page-2"]);
  assert.notEqual(result.events[0].idempotencyKey, result.events[1].idempotencyKey);
});

test("returns an empty list for valid entries with no messaging events", () => {
  assert.deepEqual(
    normalizeMetaMessengerEvents({ entry: [{ id: "page-1" }] }),
    { ok: true, events: [] }
  );
});

test("classifies postback, delivery, read and unsupported events", () => {
  const base = { sender: { id: "user-1" }, recipient: { id: "page-1" }, timestamp: 1 };
  const result = normalizeMetaMessengerEvents({
    entry: [{ id: "page-1", messaging: [
      { ...base, postback: { payload: "START" } },
      { ...base, delivery: { mids: ["mid.1"] } },
      { ...base, read: { watermark: 1 } },
      { ...base, account_linking: { status: "linked" } }
    ] }]
  });
  assert.deepEqual(result.events.map(event => [event.eventType, event.processable]), [
    ["postback", true], ["delivery", true], ["read", true], ["unsupported", false]
  ]);
  assert.equal(result.events[0].idempotencyKey, null);
});

test("rejects non-object payloads and missing entry arrays", () => {
  assert.equal(normalizeMetaMessengerEvents(null).reason, "invalid_payload");
  assert.equal(normalizeMetaMessengerEvents([]).reason, "invalid_payload");
  assert.equal(normalizeMetaMessengerEvents({}).reason, "invalid_entries");
});

test("rejects malformed Page entries", () => {
  assert.equal(normalizeMetaMessengerEvents({ entry: [null] }).reason, "invalid_page_entry");
  assert.equal(normalizeMetaMessengerEvents({ entry: [{ id: " " }] }).reason, "invalid_page_entry");
});

test("rejects a non-array messaging collection", () => {
  assert.equal(
    normalizeMetaMessengerEvents({ entry: [{ id: "page-1", messaging: {} }] }).reason,
    "invalid_messaging_events"
  );
});

test("rejects malformed event objects", () => {
  assert.equal(
    normalizeMetaMessengerEvents({ entry: [{ id: "page-1", messaging: [null] }] }).reason,
    "invalid_messaging_event"
  );
});

test("rejects missing sender or recipient IDs", () => {
  assert.equal(
    normalizeMetaMessengerEvents({ entry: [{ id: "page-1", messaging: [message({ sender: {} })] }] }).reason,
    "invalid_participant_ids"
  );
  assert.equal(
    normalizeMetaMessengerEvents({ entry: [{ id: "page-1", messaging: [message({ recipient: {} })] }] }).reason,
    "invalid_participant_ids"
  );
});

test("rejects a recipient Page ID that differs from the entry Page ID", () => {
  assert.equal(
    normalizeMetaMessengerEvents({
      entry: [{ id: "page-1", messaging: [message({ recipient: { id: "page-2" } })] }]
    }).reason,
    "page_recipient_mismatch"
  );
});

test("rejects invalid timestamps", () => {
  for (const timestamp of [-1, 1.5, "1700000000000", Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(
      normalizeMetaMessengerEvents({
        entry: [{ id: "page-1", messaging: [message({ timestamp })] }]
      }).reason,
      "invalid_event_timestamp"
    );
  }
});

test("message events without a stable Meta message ID do not get a fabricated key", () => {
  const result = normalizeMetaMessengerEvents({
    entry: [{ id: "page-1", messaging: [message({ message: { text: "hello" } })] }]
  });
  assert.equal(result.ok, true);
  assert.equal(result.events[0].messageId, null);
  assert.equal(result.events[0].idempotencyKey, null);
});


test("does not expose attachment URLs, payloads, or arbitrary provider fields", () => {
  const result = normalizeMetaMessengerEvents({
    entry: [{
      id: "page-1",
      messaging: [message({
        message: {
          mid: "mid.private",
          text: "customer text",
          attachments: [{ type: "image", payload: { url: "https://private.example/photo.jpg" } }]
        },
        private_provider_field: "must-not-leak"
      })]
    }]
  });
  assert.equal(result.ok, true);
  const serialized = JSON.stringify(result);
  for (const secret of ["customer text", "private.example", "must-not-leak"]) {
    assert.equal(serialized.includes(secret), false);
  }
});

test("rejects the entire batch when a later entry has a mismatched recipient", () => {
  const result = normalizeMetaMessengerEvents({
    entry: [
      { id: "page-1", messaging: [message()] },
      { id: "page-2", messaging: [message({ recipient: { id: "page-spoofed" } })] }
    ]
  });
  assert.deepEqual(result, { ok: false, reason: "page_recipient_mismatch" });
});

test("keeps multiple events from one Page scoped to that Page", () => {
  const result = normalizeMetaMessengerEvents({
    entry: [{
      id: "page-1",
      messaging: [
        message({ message: { mid: "mid.first" } }),
        message({ message: { mid: "mid.second" } })
      ]
    }]
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.events.map(event => event.idempotencyKey), [
    "page:page-1:message:mid.first",
    "page:page-1:message:mid.second"
  ]);
});
