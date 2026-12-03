import test from "node:test";
import assert from "node:assert/strict";
import { resolveLegacyPhotoOrderMapping } from "../lib/legacy-photo-order-mapping.js";

const visibleOrders = [
  { id: 101, messenger_order_number: "MP-101" },
  { id: 102, messenger_order_number: "MP-102" }
];
const sessions = [
  { order_id: "session-a", order_number: "MP-101" },
  { order_id: "session-b", order_number: "MP-102" }
];

test("maps photo session IDs only to the matching authorized visible order", () => {
  const result = resolveLegacyPhotoOrderMapping({
    visibleOrders, sessions, photoSessionIds: ["session-a"]
  });
  assert.deepEqual(result, { ok: true, photoOrderIds: [101] });
});

test("does not attribute photos from unknown or invisible order numbers", () => {
  const result = resolveLegacyPhotoOrderMapping({
    visibleOrders: [visibleOrders[0]],
    sessions: [...sessions, { order_id: "session-secret", order_number: "MP-999" }],
    photoSessionIds: ["session-a", "session-b", "session-secret"]
  });
  assert.deepEqual(result, { ok: true, photoOrderIds: [101] });
});

test("fails closed when visible orders have duplicate order numbers", () => {
  const result = resolveLegacyPhotoOrderMapping({
    visibleOrders: [visibleOrders[0], { id: 103, messenger_order_number: " MP-101 " }],
    sessions, photoSessionIds: ["session-a"]
  });
  assert.equal(result.reason, "duplicate_visible_order_number");
});

test("fails closed when one order number matches multiple Messenger sessions", () => {
  const result = resolveLegacyPhotoOrderMapping({
    visibleOrders: [visibleOrders[0]],
    sessions: [sessions[0], { order_id: "session-a2", order_number: "MP-101" }],
    photoSessionIds: ["session-a"]
  });
  assert.equal(result.reason, "ambiguous_order_number_session");
});

test("rejects malformed input and malformed session identifiers", () => {
  assert.equal(resolveLegacyPhotoOrderMapping({ visibleOrders: null, sessions, photoSessionIds: [] }).reason,
    "invalid_photo_mapping_input");
  assert.equal(resolveLegacyPhotoOrderMapping({
    visibleOrders, sessions: [{ order_id: "", order_number: "MP-101" }], photoSessionIds: []
  }).reason, "session_id_invalid");
});

test("ignores photos that have no matching authorized session", () => {
  const result = resolveLegacyPhotoOrderMapping({
    visibleOrders, sessions, photoSessionIds: ["unrelated-session"]
  });
  assert.deepEqual(result, { ok: true, photoOrderIds: [] });
});

test("deduplicates repeated photo session IDs", () => {
  const result = resolveLegacyPhotoOrderMapping({
    visibleOrders: [visibleOrders[0]],
    sessions: [sessions[0]],
    photoSessionIds: ["session-a", "session-a"]
  });
  assert.deepEqual(result, { ok: true, photoOrderIds: [101] });
});
