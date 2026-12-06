import test from "node:test";
import assert from "node:assert/strict";
import { selectProcessableMetaWebhookEvents } from "../lib/meta-webhook-event-selection.js";

test("selects message and payload-postback events while preserving order", () => {
  const messageEvent = { sender: { id: "synthetic-sender-1" }, message: { text: "hello" } };
  const postbackEvent = { sender: { id: "synthetic-sender-2" }, postback: { payload: "GET_QUOTE_PDF:12" } };
  const selected = selectProcessableMetaWebhookEvents([
    { messaging: [messageEvent, null, { sender: { id: "x" } }, postbackEvent] }
  ]);
  assert.deepEqual(selected, [messageEvent, postbackEvent]);
});

test("returns no events for malformed or unsupported envelopes", () => {
  assert.deepEqual(selectProcessableMetaWebhookEvents(null), []);
  assert.deepEqual(selectProcessableMetaWebhookEvents([null, "bad", [], { messaging: {} }]), []);
  assert.deepEqual(
    selectProcessableMetaWebhookEvents([{ messaging: [null, "bad", [], { sender: { id: "x" } }] }]),
    []
  );
});

test("does not select events without a sender or a supported message path", () => {
  const selected = selectProcessableMetaWebhookEvents([{
    messaging: [
      { message: { text: "no sender" } },
      { sender: { id: "synthetic-sender" } },
      { sender: { id: "synthetic-sender" }, delivery: { mids: ["m1"] } },
      { sender: { id: "synthetic-sender" }, postback: {} }
    ]
  }]);
  assert.deepEqual(selected, []);
});

test("a downstream Supabase/Meta adapter is not called when no processable events exist", async () => {
  let supabaseCalls = 0;
  let metaCalls = 0;
  const processEvent = async () => {
    supabaseCalls++;
    metaCalls++;
  };

  for (const event of selectProcessableMetaWebhookEvents([
    { messaging: [null, { sender: null, message: { text: "bad" } }, { sender: { id: "x" } }] }
  ])) {
    await processEvent(event);
  }

  assert.equal(supabaseCalls, 0);
  assert.equal(metaCalls, 0);
});
