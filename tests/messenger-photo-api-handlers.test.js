import test from "node:test";
import assert from "node:assert/strict";
import { createGetOrderPhotosHandler } from "../api/get-order-photos.js";
import { createGetOrderPhotoStatusesHandler } from "../api/get-order-photo-statuses.js";

function responseRecorder() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function createSupabaseMock({
  user = { id: "user-1" },
  member = { user_id: "user-1", role: "admin", owner_user_id: "owner-1" },
  order = { id: 11, messenger_order_number: "MP-11", messenger_sender_id: "sender-1", assigned_to: "worker-1" },
  orders,
  sessions = [{ sender_id: "sender-1", order_id: "sess-11", order_number: "MP-11" }],
  photos = [{ id: 21, sender_id: "sender-1", order_id: "sess-11", file_path: "private/photo.jpg", created_at: "2026-12-04" }],
  authError = null,
  memberError = null,
  orderError = null,
  sessionsError = null,
  photosError = null
} = {}) {
  const calls = [];
  const signed = [];
  const tableData = { admin_users: member, orders: orders ?? order, messenger_sessions: sessions, messenger_order_photos: photos };
  const errors = { admin_users: memberError, orders: orderError, messenger_sessions: sessionsError, messenger_order_photos: photosError };
  const client = {
    auth: { getUser: async token => {
      calls.push({ kind: "auth", token });
      return { data: { user }, error: authError };
    } },
    from(table) {
      const query = { table, filters: [], operations: [] };
      calls.push({ kind: "from", table, query });
      const builder = {
        select(value) { query.operations.push(["select", value]); return builder; },
        eq(key, value) { query.filters.push(["eq", key, value]); return builder; },
        in(key, value) { query.filters.push(["in", key, value]); return builder; },
        order(key, value) { query.operations.push(["order", key, value]); return builder; },
        maybeSingle() { return Promise.resolve({ data: tableData[table], error: errors[table] }); },
        then(resolve, reject) { return Promise.resolve({ data: tableData[table], error: errors[table] }).then(resolve, reject); }
      };
      return builder;
    },
    storage: { from(bucket) {
      return { createSignedUrl: async (path, expires) => {
        calls.push({ kind: "sign", bucket, path, expires });
        signed.push(path);
        return { data: { signedUrl: "https://signed.test/photo" }, error: null };
      } };
    } }
  };
  return {
    calls,
    signed,
    createClient: () => client
  };
}

function request(method, { token = "valid-token", query = {}, body = {} } = {}) {
  return { method, headers: token ? { authorization: `Bearer ${token}` } : {}, query, body };
}

test("single photo handler rejects unauthenticated requests before database access", async () => {
  const mock = createSupabaseMock();
  const handler = createGetOrderPhotosHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("GET", { token: null, query: { orderId: "11" } }), res);
  assert.equal(res.statusCode, 401);
  assert.equal(mock.calls.length, 0);
});

test("single photo handler scopes order by owner and blocks unassigned employee before Messenger lookup", async () => {
  const mock = createSupabaseMock({
    member: { user_id: "user-1", role: "employee", owner_user_id: "owner-1", can_view_all_orders: false },
    order: { id: 11, messenger_order_number: "MP-11", messenger_sender_id: "sender-1", assigned_to: "another-worker" }
  });
  const handler = createGetOrderPhotosHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("GET", { query: { orderId: "11" } }), res);

  assert.equal(res.statusCode, 403);
  const orderQuery = mock.calls.find(call => call.kind === "from" && call.table === "orders").query;
  assert.deepEqual(orderQuery.filters, [["eq", "id", "11"], ["eq", "user_id", "owner-1"]]);
  assert.equal(mock.calls.some(call => call.kind === "from" && call.table === "messenger_sessions"), false);
  assert.deepEqual(mock.signed, []);
});

test("single photo handler signs only after owner, assignment, session and photo queries succeed", async () => {
  const mock = createSupabaseMock({
    member: { user_id: "user-1", role: "employee", owner_user_id: "owner-1", can_view_all_orders: false },
    order: { id: 11, messenger_order_number: "MP-11", messenger_sender_id: "sender-1", assigned_to: "user-1" }
  });
  const handler = createGetOrderPhotosHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("GET", { query: { orderId: "11" } }), res);

  assert.equal(res.statusCode, 200);
  assert.equal(mock.signed.length, 1);
  const kinds = mock.calls.map(call => call.kind === "from" ? call.table : call.kind);
  assert.ok(kinds.indexOf("messenger_order_photos") < kinds.indexOf("sign"));
  assert.deepEqual(res.body.photos.map(photo => photo.id), [21]);
});

test("single photo handler fails closed on ambiguous sessions without signing", async () => {
  const mock = createSupabaseMock({
    sessions: [
      { sender_id: "sender-1", order_id: "sess-11", order_number: "MP-11" },
      { sender_id: "sender-1", order_id: "sess-11b", order_number: "MP-11" }
    ]
  });
  const handler = createGetOrderPhotosHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("GET", { query: { orderId: "11" } }), res);
  assert.equal(res.statusCode, 409);
  assert.deepEqual(mock.signed, []);
});

test("batch photo handler rejects unauthenticated requests before database access", async () => {
  const mock = createSupabaseMock();
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { token: null, body: { orderIds: [11] } }), res);
  assert.equal(res.statusCode, 401);
  assert.equal(mock.calls.length, 0);
});

test("batch photo handler scopes orders to owner and excludes unassigned employee orders", async () => {
  const mock = createSupabaseMock({
    member: { user_id: "user-1", role: "employee", owner_user_id: "owner-1", can_view_all_orders: false },
    orders: [
      { id: 11, messenger_order_number: "MP-11", messenger_sender_id: "sender-1", assigned_to: "other" },
      { id: 12, messenger_order_number: "MP-12", messenger_sender_id: "sender-1", assigned_to: "user-1" }
    ],
    sessions: [{ sender_id: "sender-1", order_id: "sess-12", order_number: "MP-12" }],
    photos: [{ sender_id: "sender-1", order_id: "sess-12" }]
  });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { body: { orderIds: [11, 12] } }), res);

  assert.equal(res.statusCode, 200);
  const orderQuery = mock.calls.find(call => call.kind === "from" && call.table === "orders").query;
  assert.ok(orderQuery.filters.some(([op, key, value]) => op === "eq" && key === "user_id" && value === "owner-1"));
  assert.deepEqual(res.body.photoOrderIds, [12]);
  const sessionQuery = mock.calls.find(call => call.kind === "from" && call.table === "messenger_sessions").query;
  assert.deepEqual(sessionQuery.filters.find(([, key]) => key === "order_number")[2], ["MP-12"]);
});

test("batch photo handler fails closed for duplicate visible order numbers", async () => {
  const mock = createSupabaseMock({
    orders: [
      { id: 11, messenger_order_number: "MP-11", messenger_sender_id: "sender-1", assigned_to: "user-1" },
      { id: 12, messenger_order_number: "MP-11", messenger_sender_id: "sender-1", assigned_to: "user-1" }
    ]
  });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { body: { orderIds: [11, 12] } }), res);
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body.photoOrderIds, undefined);
});


test("single photo handler rejects wrong method without creating a Supabase client", async () => {
  const mock = createSupabaseMock();
  const handler = createGetOrderPhotosHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { query: { orderId: "11" } }), res);
  assert.equal(res.statusCode, 405);
  assert.equal(mock.calls.length, 0);
});

test("single photo handler rejects malformed order ID before querying orders", async () => {
  const mock = createSupabaseMock();
  const handler = createGetOrderPhotosHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("GET", { query: { orderId: "11abc" } }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(mock.calls.some(call => call.kind === "from" && call.table === "orders"), false);
});

test("single photo handler returns 401 when Supabase Auth rejects the token", async () => {
  const mock = createSupabaseMock({ authError: new Error("invalid token") });
  const handler = createGetOrderPhotosHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("GET", { query: { orderId: "11" } }), res);
  assert.equal(res.statusCode, 401);
  assert.equal(mock.calls.some(call => call.kind === "from"), false);
});

test("single photo handler allows an admin to read an owner-scoped order regardless of assignment", async () => {
  const mock = createSupabaseMock({
    member: { user_id: "user-1", role: "admin", owner_user_id: "owner-1" },
    order: { id: 11, messenger_order_number: "MP-11", messenger_sender_id: "sender-1", assigned_to: "different-worker" }
  });
  const handler = createGetOrderPhotosHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("GET", { query: { orderId: "11" } }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(mock.signed.length, 1);
});

test("batch photo handler rejects wrong method without creating a Supabase client", async () => {
  const mock = createSupabaseMock();
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("GET", { body: { orderIds: [11] } }), res);
  assert.equal(res.statusCode, 405);
  assert.equal(mock.calls.length, 0);
});

test("batch photo handler rejects malformed or oversized order ID lists before database access", async () => {
  const mock = createSupabaseMock();
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  for (const orderIds of [[], ["bad"], ["0"], ["9223372036854775808"], ["999999999999999999999999999999"], Array.from({ length: 201 }, (_, i) => i + 1)]) {
    const res = responseRecorder();
    await handler(request("POST", { body: { orderIds } }), res);
    assert.equal(res.statusCode, 400);
  }
  assert.equal(mock.calls.length, 0);
});

test("batch photo handler permits employee read-all only when the database flag is boolean true", async () => {
  const mock = createSupabaseMock({
    member: { user_id: "user-1", role: "employee", owner_user_id: "owner-1", can_view_all_orders: true },
    orders: [{ id: 11, messenger_order_number: "MP-11", messenger_sender_id: "sender-1", assigned_to: "other-worker" }],
    sessions: [{ sender_id: "sender-1", order_id: "sess-11", order_number: "MP-11" }],
    photos: [{ sender_id: "sender-1", order_id: "sess-11" }]
  });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { body: { orderIds: [11] } }), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.photoOrderIds, [11]);
});


test("single photo handler rejects zero order ID", async () => {
  const mock = createSupabaseMock();
  const handler = createGetOrderPhotosHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  for (const orderId of ["0", "9223372036854775808", "999999999999999999999999999999"]) {
    const invalidRes = responseRecorder();
    await handler(request("GET", { query: { orderId } }), invalidRes);
    assert.equal(invalidRes.statusCode, 400);
  }
  assert.equal(res.statusCode, null);
  assert.equal(mock.calls.some(call => call.kind === "from" && call.table === "orders"), false);
});

test("batch photo handler preserves bigint IDs without JavaScript Number rounding", async () => {
  const largeId = "9007199254740993";
  const mock = createSupabaseMock({
    orders: [{ id: largeId, messenger_order_number: "MP-LARGE", messenger_sender_id: "sender-1", assigned_to: "user-1" }],
    sessions: [{ sender_id: "sender-1", order_id: "sess-large", order_number: "MP-LARGE" }],
    photos: [{ sender_id: "sender-1", order_id: "sess-large" }]
  });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { body: { orderIds: [largeId] } }), res);
  assert.equal(res.statusCode, 200);
  const orderQuery = mock.calls.find(call => call.kind === "from" && call.table === "orders").query;
  assert.deepEqual(orderQuery.filters.find(([, key]) => key === "id")[2], [largeId]);
});


test("batch photo handler rejects canonical company roles until an explicit migration adapter exists", async () => {
  const mock = createSupabaseMock({
    member: { user_id: "user-1", role: "company_admin", owner_user_id: "owner-1" }
  });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { body: { orderIds: [11] } }), res);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.body, {
    success: false,
    message: "Ажилтны эсвэл админы эрх шаардлагатай."
  });
  assert.equal(mock.calls.some(call => call.kind === "from" && call.table === "orders"), false);
});

test("batch photo handler rejects a membership row belonging to another user", async () => {
  const mock = createSupabaseMock({
    member: { user_id: "different-user", role: "admin", owner_user_id: "owner-1" }
  });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { body: { orderIds: [11] } }), res);
  assert.equal(res.statusCode, 403);
  assert.equal(mock.calls.some(call => call.kind === "from" && call.table === "orders"), false);
});

test("batch photo handler fails closed when the legacy membership lookup errors", async () => {
  const mock = createSupabaseMock({ memberError: new Error("membership lookup failed") });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { body: { orderIds: [11] } }), res);
  assert.equal(res.statusCode, 403);
  assert.equal(mock.calls.some(call => call.kind === "from" && call.table === "orders"), false);
});

test("batch photo handler does not query Messenger sessions when no requested order is visible", async () => {
  const mock = createSupabaseMock({
    member: { user_id: "user-1", role: "employee", owner_user_id: "owner-1", can_view_all_orders: false },
    orders: [{ id: 11, messenger_order_number: "MP-11", assigned_to: "another-employee" }]
  });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { body: { orderIds: [11] } }), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.photoOrderIds, []);
  assert.equal(mock.calls.some(call => call.kind === "from" && call.table === "messenger_sessions"), false);
});


test("batch photo handler fails closed when the owner-scoped order query errors", async () => {
  const mock = createSupabaseMock({ orderError: new Error("private database detail") });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { body: { orderIds: [11] } }), res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    success: false,
    message: "Зурагтай захиалгын мэдээлэл авах үед алдаа гарлаа."
  });
  assert.equal(mock.calls.some(call => call.kind === "from" && call.table === "messenger_sessions"), false);
  assert.equal(mock.calls.some(call => call.kind === "from" && call.table === "messenger_order_photos"), false);
});

test("batch photo handler fails closed when the Messenger session lookup errors", async () => {
  const mock = createSupabaseMock({ sessionsError: new Error("private session detail") });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { body: { orderIds: [11] } }), res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    success: false,
    message: "Зурагтай захиалгын мэдээлэл авах үед алдаа гарлаа."
  });
  assert.equal(mock.calls.some(call => call.kind === "from" && call.table === "messenger_order_photos"), false);
});

test("batch photo handler fails closed when the photo lookup errors without exposing database details", async () => {
  const mock = createSupabaseMock({ photosError: new Error("private photo detail") });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { body: { orderIds: [11] } }), res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    success: false,
    message: "Зурагтай захиалгын мэдээлэл авах үед алдаа гарлаа."
  });
  assert.equal(JSON.stringify(res.body).includes("private photo detail"), false);
});


test("single photo handler scopes Messenger session and photo lookups to the order sender", async () => {
  const mock = createSupabaseMock();
  const handler = createGetOrderPhotosHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("GET", { query: { orderId: "11" } }), res);
  assert.equal(res.statusCode, 200);

  const sessionQuery = mock.calls.find(call => call.kind === "from" && call.table === "messenger_sessions").query;
  assert.ok(sessionQuery.filters.some(([op, key, value]) => op === "eq" && key === "sender_id" && value === "sender-1"));
  const photoQuery = mock.calls.find(call => call.kind === "from" && call.table === "messenger_order_photos").query;
  assert.ok(photoQuery.filters.some(([op, key, value]) => op === "eq" && key === "sender_id" && value === "sender-1"));
});

test("batch photo handler excludes a colliding order number owned by another sender", async () => {
  const mock = createSupabaseMock({
    orders: [{ id: 11, messenger_order_number: "MP-11", messenger_sender_id: "sender-1", assigned_to: "user-1" }],
    sessions: [{ sender_id: "sender-2", order_id: "foreign-session", order_number: "MP-11" }],
    photos: [{ sender_id: "sender-2", order_id: "foreign-session" }]
  });
  const handler = createGetOrderPhotoStatusesHandler({ createClient: mock.createClient });
  const res = responseRecorder();
  await handler(request("POST", { body: { orderIds: [11] } }), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.photoOrderIds, []);
});
