import test from "node:test";
import assert from "node:assert/strict";
import { resolveMessengerTenantRecords } from "../lib/messenger-tenant-record-resolver.js";

const connectionA = { id: "pc-a", company_id: "co-a", page_id: "page-a", status: "active" };
const orders = [
  { id: "order-a", company_id: "co-a", order_number: "MP-100" },
  { id: "order-b", company_id: "co-b", order_number: "MP-100" }
];
const sessions = [
  { id: "session-a", company_id: "co-a", page_connection_id: "pc-a", page_id: "page-a", sender_id: "same-sender", phone: "same-phone", order_id: "order-a" },
  { id: "session-b", company_id: "co-b", page_connection_id: "pc-b", page_id: "page-b", sender_id: "same-sender", phone: "same-phone", order_id: "order-b" },
  { id: "legacy", sender_id: "same-sender", phone: "same-phone", order_id: "order-a" }
];
const photos = [
  { id: "photo-a", company_id: "co-a", session_id: "session-a", order_id: "order-a", storage_path: "co-a/orders/order-a/a.jpg" },
  { id: "photo-b", company_id: "co-b", session_id: "session-b", order_id: "order-b", storage_path: "co-b/orders/order-b/b.jpg" },
  { id: "photo-legacy", session_id: "legacy", order_id: "order-a", storage_path: "legacy.jpg" }
];

test("same order number, sender and phone remain isolated to the verified Page tenant", () => {
  const result = resolveMessengerTenantRecords({
    verifiedConnection: connectionA, orders, sessions, photos
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.orders.map(row => row.id), ["order-a"]);
  assert.deepEqual(result.sessions.map(row => row.id), ["session-a"]);
  assert.deepEqual(result.photos.map(row => row.id), ["photo-a"]);
});

test("legacy rows without explicit tenant ownership are excluded", () => {
  const result = resolveMessengerTenantRecords({
    verifiedConnection: connectionA,
    orders,
    sessions,
    photos
  });
  assert.equal(result.sessions.some(row => row.id === "legacy"), false);
  assert.equal(result.photos.some(row => row.id === "photo-legacy"), false);
});

test("session linked to an order outside the verified company is excluded", () => {
  const result = resolveMessengerTenantRecords({
    verifiedConnection: connectionA,
    orders,
    sessions: [...sessions, {
      id: "cross-session", company_id: "co-a", page_connection_id: "pc-a", page_id: "page-a",
      sender_id: "other", order_id: "order-b"
    }],
    photos
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.sessions.map(row => row.id), ["session-a"]);
});

test("session Page ID must match the verified Page connection", () => {
  const result = resolveMessengerTenantRecords({
    verifiedConnection: connectionA,
    orders,
    sessions: [...sessions, {
      id: "spoofed-page-session", company_id: "co-a", page_connection_id: "pc-a",
      page_id: "page-b", sender_id: "spoofed", order_id: "order-a"
    }],
    photos
  });
  assert.deepEqual(result.sessions.map(row => row.id), ["session-a"]);
});

test("photo must match the tenant session and its exact order", () => {
  const result = resolveMessengerTenantRecords({
    verifiedConnection: connectionA,
    orders,
    sessions,
    photos: [...photos, {
      id: "cross-photo", company_id: "co-a", session_id: "session-a",
      order_id: "order-b", storage_path: "co-a/orders/order-b/x.jpg"
    }]
  });
  assert.deepEqual(result.photos.map(row => row.id), ["photo-a"]);
});

test("photo object path must stay within its company and order prefix", () => {
  const result = resolveMessengerTenantRecords({
    verifiedConnection: connectionA,
    orders,
    sessions,
    photos: [...photos,
      { id: "path-traversal", company_id: "co-a", session_id: "session-a", order_id: "order-a", storage_path: "co-a/orders/order-a/../secret.jpg" },
      { id: "wrong-prefix", company_id: "co-a", session_id: "session-a", order_id: "order-a", storage_path: "co-b/orders/order-a/photo.jpg" }
    ]
  });
  assert.deepEqual(result.photos.map(row => row.id), ["photo-a"]);
});

test("inactive or incomplete verified connection fails closed", () => {
  for (const verifiedConnection of [
    { ...connectionA, status: "inactive" },
    { id: "pc-a", status: "active", company_id: "co-a" },
    null
  ]) {
    const result = resolveMessengerTenantRecords({
      verifiedConnection, orders, sessions, photos
    });
    assert.equal(result.ok, false);
    assert.deepEqual(result.orders, []);
    assert.deepEqual(result.sessions, []);
    assert.deepEqual(result.photos, []);
  }
});

test("duplicate order IDs within the verified tenant fail closed", () => {
  const result = resolveMessengerTenantRecords({
    verifiedConnection: connectionA,
    orders: [...orders, { id: "order-a", company_id: "co-a" }],
    sessions,
    photos
  });
  assert.deepEqual(result, {
    ok: false,
    reason: "duplicate_tenant_order_id",
    orders: [],
    sessions: [],
    photos: []
  });
});
