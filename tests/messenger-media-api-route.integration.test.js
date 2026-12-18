import test from "node:test";
import assert from "node:assert/strict";
import { createGetOrderPhotosHandler } from "../api/get-order-photos.js";
import { createGetOrderPhotoStatusesHandler } from "../api/get-order-photo-statuses.js";

function responseRecorder() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function createMockSupabase({ user, tables, signedUrls = {} }) {
  const queries = [];
  const client = {
    auth: {
      async getUser(token) {
        assert.equal(token, "valid-token");
        return user
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { message: "invalid token" } };
      }
    },
    from(table) {
      const query = { table, filters: [], selected: null, operation: "select" };
      queries.push(query);
      const builder = {
        select(columns) { query.selected = columns; return builder; },
        eq(column, value) { query.filters.push(["eq", column, value]); return builder; },
        in(column, values) { query.filters.push(["in", column, values]); return builder; },
        order() { return builder; },
        maybeSingle() { return Promise.resolve(tables[table] ?? { data: null, error: null }); },
        then(resolve, reject) {
          return Promise.resolve(tables[table] ?? { data: [], error: null }).then(resolve, reject);
        }
      };
      return builder;
    },
    storage: {
      from(bucket) {
        return {
          async createSignedUrl(path, expiresIn) {
            assert.equal(bucket, "messenger-photos");
            assert.equal(expiresIn, 300);
            return { data: { signedUrl: signedUrls[path] || "signed:" + path }, error: null };
          }
        };
      }
    }
  };
  return { client, queries };
}

const admin = {
  user_id: "owner-1",
  role: "admin",
  owner_user_id: null,
  can_view_all_orders: false
};

test("photo route rejects missing bearer token before creating a Supabase client", async () => {
  let clientCreated = false;
  const handler = createGetOrderPhotosHandler({
    createClient() { clientCreated = true; throw new Error("must not be called"); }
  });
  const res = responseRecorder();
  await handler({ method: "GET", headers: {}, query: { orderId: "101" } }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(clientCreated, false);
});

test("photo route enforces employee assignment before reading Messenger sessions or signing", async () => {
  const { client, queries } = createMockSupabase({
    user: { id: "employee-1" },
    tables: {
      admin_users: { data: { ...admin, user_id: "employee-1", role: "employee", owner_user_id: "owner-1" }, error: null },
      orders: { data: { id: "101", messenger_order_number: "MP-101", assigned_to: "employee-2" }, error: null }
    }
  });
  let signed = 0;
  client.storage.from = () => ({ createSignedUrl: async () => { signed++; return { data: { signedUrl: "x" }, error: null }; } });
  const handler = createGetOrderPhotosHandler({ createClient: () => client });
  const res = responseRecorder();
  await handler({ method: "GET", headers: { authorization: "Bearer valid-token" }, query: { orderId: "101" } }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(signed, 0);
  assert.deepEqual(queries.map(q => q.table), ["admin_users", "orders"]);
  assert.ok(queries[1].filters.some(([op, col, value]) => op === "eq" && col === "user_id" && value === "owner-1"));
});

test("photo route applies owner/order filters and signs only the uniquely mapped returned photo", async () => {
  const { client, queries } = createMockSupabase({
    user: { id: "owner-1" },
    tables: {
      admin_users: { data: admin, error: null },
      orders: { data: { id: "101", messenger_order_number: "MP-101", messenger_sender_id: "sender-101", assigned_to: null }, error: null },
      messenger_sessions: { data: [{ sender_id: "sender-101", order_id: "session-101", order_number: "MP-101" }], error: null },
      messenger_order_photos: { data: [
        { id: 1, sender_id: "sender-101", order_id: "session-101", file_path: "private/photo.jpg", created_at: "2026-12-01" },
        { id: 2, sender_id: "sender-101", order_id: "other-session", file_path: "private/other.jpg", created_at: "2026-12-01" }
      ], error: null }
    }
  });
  const handler = createGetOrderPhotosHandler({ createClient: () => client });
  const res = responseRecorder();
  await handler({ method: "GET", headers: { authorization: "Bearer valid-token" }, query: { orderId: "101" } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.photos.map(photo => photo.id), [1]);
  const orderQuery = queries.find(q => q.table === "orders");
  assert.ok(orderQuery.filters.some(([op, col, value]) => op === "eq" && col === "id" && value === "101"));
  assert.ok(orderQuery.filters.some(([op, col, value]) => op === "eq" && col === "user_id" && value === "owner-1"));
  const sessionQuery = queries.find(q => q.table === "messenger_sessions");
  assert.ok(sessionQuery.filters.some(([op, col, value]) => op === "eq" && col === "order_number" && value === "MP-101"));
  const photoQuery = queries.find(q => q.table === "messenger_order_photos");
  assert.ok(photoQuery.filters.some(([op, col, values]) => op === "in" && col === "order_id" && values.includes("session-101")));
});

test("photo status route filters owner orders and returns only assigned visible-order photo IDs", async () => {
  const { client, queries } = createMockSupabase({
    user: { id: "employee-1" },
    tables: {
      admin_users: { data: { ...admin, user_id: "employee-1", role: "employee", owner_user_id: "owner-1" }, error: null },
      orders: { data: [
        { id: "101", messenger_order_number: "MP-101", messenger_sender_id: "sender-101", assigned_to: "employee-1" },
        { id: "102", messenger_order_number: "MP-102", messenger_sender_id: "sender-102", assigned_to: "employee-2" }
      ], error: null },
      messenger_sessions: { data: [
        { sender_id: "sender-101", order_id: "session-101", order_number: "MP-101" },
        { sender_id: "sender-102", order_id: "session-102", order_number: "MP-102" }
      ], error: null },
      messenger_order_photos: { data: [{ sender_id: "sender-101", order_id: "session-101" }, { sender_id: "sender-102", order_id: "session-102" }], error: null }
    }
  });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: () => client });
  const res = responseRecorder();
  await handler({
    method: "POST",
    headers: { authorization: "Bearer valid-token" },
    body: { orderIds: ["101", "102"] }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.photoOrderIds, ["101"]);
  const orderQuery = queries.find(q => q.table === "orders");
  assert.ok(orderQuery.filters.some(([op, col, value]) => op === "eq" && col === "user_id" && value === "owner-1"));
  assert.ok(orderQuery.filters.some(([op, col, values]) => op === "in" && col === "id" && values.includes("101")));
  const sessionQuery = queries.find(q => q.table === "messenger_sessions");
  assert.deepEqual(sessionQuery.filters.find(([op, col]) => op === "in" && col === "order_number")?.[2], ["MP-101"]);
});

test("photo status route rejects invalid oversized batches before authentication or database access", async () => {
  let clientCreated = false;
  const handler = createGetOrderPhotoStatusesHandler({
    createClient() { clientCreated = true; throw new Error("must not be called"); }
  });
  const res = responseRecorder();
  await handler({
    method: "POST",
    headers: { authorization: "Bearer valid-token" },
    body: { orderIds: Array.from({ length: 201 }, (_, i) => String(i + 1)) }
  }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(clientCreated, false);
});
