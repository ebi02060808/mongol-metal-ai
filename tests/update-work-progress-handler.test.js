import test from "node:test";
import assert from "node:assert/strict";
import { createUpdateWorkProgressHandler } from "../api/update-work-progress.js";

function createResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

function createSupabaseFixture({
  member = {
    role: "employee",
    owner_user_id: "owner-1",
    can_update_production_status: true,
    can_update_installation_status: true,
    can_update_site_installation_status: true
  },
  order = {
    id: "42",
    user_id: "owner-1",
    assigned_to: "employee-1",
    status: "Баталгаажсан",
    production_status: "Явагдаж байна",
    installation_status: "Хүлээгдэж байна",
    site_installation_status: "Хүлээгдэж байна"
  },
  historyError = null
} = {}) {
  const calls = [];
  const client = {
    auth: {
      async getUser(token) {
        calls.push({ type: "auth", token });
        return { data: { user: { id: "employee-1" } }, error: null };
      }
    },
    from(table) {
      const query = { table, operation: "select", values: null, filters: [] };
      const chain = {
        select(columns) { query.columns = columns; return chain; },
        eq(column, value) { query.filters.push([column, value]); return chain; },
        update(values) { query.operation = "update"; query.values = values; return chain; },
        insert(values) {
          query.operation = "insert";
          query.values = values;
          calls.push(query);
          return Promise.resolve({ data: null, error: historyError });
        },
        async maybeSingle() {
          calls.push(query);
          if (table === "admin_users") return { data: member, error: null };
          if (table === "orders" && query.operation === "select") return { data: order, error: null };
          if (table === "orders" && query.operation === "update") return { data: { id: order.id }, error: null };
          return { data: null, error: null };
        }
      };
      return chain;
    }
  };
  return { client, calls };
}

test("work progress handler is dependency-injected and requires a client", () => {
  assert.throws(() => createUpdateWorkProgressHandler(), /supabaseClient is required/);
});

test("work progress handler scopes employee order lookup and records the authenticated actor", async () => {
  const fixture = createSupabaseFixture();
  const errors = [];
  const handler = createUpdateWorkProgressHandler({
    supabaseClient: fixture.client,
    logger: { error: (...args) => errors.push(args) }
  });
  const res = createResponse();

  await handler({
    method: "POST",
    headers: { authorization: "Bearer test-token" },
    body: { orderId: "42", workType: "production", status: "Дууссан" }
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  const orderRead = fixture.calls.find(call => call.table === "orders" && call.operation === "select");
  assert.deepEqual(orderRead.filters, [["id", "42"], ["user_id", "owner-1"]]);
  const orderUpdate = fixture.calls.find(call => call.table === "orders" && call.operation === "update");
  assert.deepEqual(orderUpdate.values, { production_status: "Дууссан" });
  assert.deepEqual(orderUpdate.filters, [["id", "42"], ["user_id", "owner-1"]]);
  const history = fixture.calls.find(call => call.table === "order_history");
  assert.equal(history.values.actor_user_id, "employee-1");
  assert.equal(history.values.user_id, "owner-1");
  assert.equal(history.values.event_type, "production_status_changed");
  assert.deepEqual(errors, []);
});

test("history insert failure is logged but currently does not fail the successful stage update", async () => {
  const historyError = new Error("simulated history write failure");
  const fixture = createSupabaseFixture({ historyError });
  const errors = [];
  const handler = createUpdateWorkProgressHandler({
    supabaseClient: fixture.client,
    logger: { error: (...args) => errors.push(args) }
  });
  const res = createResponse();

  await handler({
    method: "POST",
    headers: { authorization: "Bearer test-token" },
    body: { orderId: "42", workType: "production", status: "Дууссан" }
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(errors.length, 1);
  assert.match(errors[0][0], /Work progress history insert failed/);
});

test("employee cannot update an order assigned to another user", async () => {
  const fixture = createSupabaseFixture({
    order: {
      id: "42",
      user_id: "owner-1",
      assigned_to: "someone-else",
      status: "Баталгаажсан",
      production_status: "Явагдаж байна",
      installation_status: "Хүлээгдэж байна",
      site_installation_status: "Хүлээгдэж байна"
    }
  });
  const handler = createUpdateWorkProgressHandler({
    supabaseClient: fixture.client,
    logger: { error() {} }
  });
  const res = createResponse();

  await handler({
    method: "POST",
    headers: { authorization: "Bearer test-token" },
    body: { orderId: "42", workType: "production", status: "Дууссан" }
  }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(fixture.calls.some(call => call.table === "orders" && call.operation === "update"), false);
  assert.equal(fixture.calls.some(call => call.table === "order_history"), false);
});

test("assembly cannot start before production is complete", async () => {
  const fixture = createSupabaseFixture();
  const handler = createUpdateWorkProgressHandler({
    supabaseClient: fixture.client,
    logger: { error() {} }
  });
  const res = createResponse();

  await handler({
    method: "POST",
    headers: { authorization: "Bearer test-token" },
    body: { orderId: "42", workType: "assembly", status: "Явагдаж байна" }
  }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(fixture.calls.some(call => call.table === "orders" && call.operation === "update"), false);
});
test("overlapping stage requests can both pass the same stale read (route-level race evidence)", async () => {
  const fixture = createSupabaseFixture();
  const handler = createUpdateWorkProgressHandler({
    supabaseClient: fixture.client,
    logger: { error() {} }
  });
  const makeRequest = status => ({
    method: "POST",
    headers: { authorization: "Bearer test-token" },
    body: { orderId: "42", workType: "production", status }
  });
  const first = createResponse();
  const second = createResponse();

  await Promise.all([
    handler(makeRequest("Дууссан"), first),
    handler(makeRequest("Эхлээгүй"), second)
  ]);

  const reads = fixture.calls.filter(call => call.table === "orders" && call.operation === "select");
  const updates = fixture.calls.filter(call => call.table === "orders" && call.operation === "update");
  assert.equal(reads.length, 2);
  assert.equal(updates.length, 2);
  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  assert.deepEqual(updates.map(call => call.values.production_status).sort(), ["Дууссан", "Эхлээгүй"]);
  // The fixture intentionally returns the same initial order snapshot for both reads.
  // This documents the handler's read-then-write gap; it is not a database concurrency proof.
});

test("non-POST requests are rejected before authentication or database access", async () => {
  const fixture = createSupabaseFixture();
  const handler = createUpdateWorkProgressHandler({
    supabaseClient: fixture.client,
    logger: { error() {} }
  });
  const res = createResponse();

  await handler({ method: "GET", headers: {}, body: {} }, res);

  assert.equal(res.statusCode, 405);
  assert.equal(fixture.calls.length, 0);
});

test("a repeated request for the current stage status is a no-op without history", async () => {
  const fixture = createSupabaseFixture({
    order: {
      id: "42",
      user_id: "owner-1",
      assigned_to: "employee-1",
      status: "Баталгаажсан",
      production_status: "Дууссан",
      installation_status: "Хүлээгдэж байна",
      site_installation_status: "Хүлээгдэж байна"
    }
  });
  const handler = createUpdateWorkProgressHandler({
    supabaseClient: fixture.client,
    logger: { error() {} }
  });
  const res = createResponse();

  await handler({
    method: "POST",
    headers: { authorization: "Bearer test-token" },
    body: { orderId: "42", workType: "production", status: "Дууссан" }
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(fixture.calls.some(call => call.table === "orders" && call.operation === "update"), false);
  assert.equal(fixture.calls.some(call => call.table === "order_history"), false);
});

test("completed orders reject further work-stage changes", async () => {
  const fixture = createSupabaseFixture({
    order: {
      id: "42",
      user_id: "owner-1",
      assigned_to: "employee-1",
      status: "Дууссан",
      production_status: "Дууссан",
      installation_status: "Дууссан",
      site_installation_status: "Дууссан"
    }
  });
  const handler = createUpdateWorkProgressHandler({
    supabaseClient: fixture.client,
    logger: { error() {} }
  });
  const res = createResponse();

  await handler({
    method: "POST",
    headers: { authorization: "Bearer test-token" },
    body: { orderId: "42", workType: "production", status: "Явагдаж байна" }
  }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(fixture.calls.some(call => call.table === "orders" && call.operation === "update"), false);
  assert.equal(fixture.calls.some(call => call.table === "order_history"), false);
});
