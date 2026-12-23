import test from "node:test";
import assert from "node:assert/strict";
import { createUpdateOrderStatusHandler, isValidCalendarDate } from "../api/update-order-status.js";

function createResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

function createFixture({
  user = { id: "admin-auth-id" },
  authError = null,
  member = { role: "admin", owner_user_id: "company-owner-id" },
  memberError = null,
  order = { id: "42", user_id: "company-owner-id", status: "Дууссан", price: 5000 },
  orderError = null,
  rpcResult = { amount: 1250, already_paid: false, income_recorded: true },
  rpcError = null
} = {}) {
  const calls = [];
  const client = {
    auth: {
      async getUser(token) {
        calls.push({ type: "auth", token });
        return { data: { user }, error: authError };
      }
    },
    from(table) {
      return {
        select(columns) {
          calls.push({ type: "select", table, columns });
          const filters = [];
          const query = {
            eq(column, value) {
              filters.push({ column, value });
              calls.push({ type: "eq", table, column, value });
              return query;
            },
            async maybeSingle() {
              calls.push({ type: "maybeSingle", table });
              if (table === "admin_users") return { data: member, error: memberError };
              if (table === "orders") return { data: order, error: orderError };
              throw new Error("Unexpected table read: " + table);
            }
          };
          return query;
        }
      };
    },
    async rpc(name, args) {
      calls.push({ type: "rpc", name, args });
      return { data: rpcResult, error: rpcError };
    }
  };
  return { client, calls };
}

const request = (body = {}) => ({
  method: "POST",
  headers: { authorization: "Bearer test-token" },
  body: {
    orderId: "42",
    newStatus: "Дууссан",
    markUnpaidBalancePaid: true,
    entryDate: "2026-12-23",
    ...body
  }
});

const quietLogger = { error() {} };

test("calendar date validator rejects impossible dates and malformed values", () => {
  assert.equal(isValidCalendarDate("2026-12-23"), true);
  assert.equal(isValidCalendarDate("2024-02-29"), true);
  assert.equal(isValidCalendarDate("2026-02-30"), false);
  assert.equal(isValidCalendarDate("2026-13-01"), false);
  assert.equal(isValidCalendarDate("2026-2-03"), false);
  assert.equal(isValidCalendarDate(""), false);
  assert.equal(isValidCalendarDate(null), false);
});

test("handler requires an injected Supabase client", () => {
  assert.throws(() => createUpdateOrderStatusHandler(), /supabaseClient is required/);
});

test("non-POST request is rejected before authentication or database access", async () => {
  const fixture = createFixture();
  const handler = createUpdateOrderStatusHandler({ supabaseClient: fixture.client, logger: quietLogger });
  const res = createResponse();
  await handler({ method: "GET", headers: {}, body: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(fixture.calls.length, 0);
});

test("missing bearer token is rejected before database access", async () => {
  const fixture = createFixture();
  const handler = createUpdateOrderStatusHandler({ supabaseClient: fixture.client, logger: quietLogger });
  const res = createResponse();
  await handler({ ...request(), headers: {} }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(fixture.calls.length, 0);
});

test("invalid authentication is rejected before member and order lookups", async () => {
  const fixture = createFixture({ user: null, authError: new Error("invalid token") });
  const handler = createUpdateOrderStatusHandler({ supabaseClient: fixture.client, logger: quietLogger });
  const res = createResponse();
  await handler(request(), res);
  assert.equal(res.statusCode, 401);
  assert.equal(fixture.calls.some(call => call.type === "select"), false);
});

test("employee cannot mark a completed order balance paid", async () => {
  const fixture = createFixture({
    user: { id: "employee-id" },
    member: { role: "employee", owner_user_id: "company-owner-id" },
    order: { id: "42", user_id: "company-owner-id", status: "Дууссан", assigned_to: "someone-else" }
  });
  const handler = createUpdateOrderStatusHandler({ supabaseClient: fixture.client, logger: quietLogger });
  const res = createResponse();
  await handler(request(), res);
  assert.equal(res.statusCode, 403);
  assert.equal(fixture.calls.some(call => call.type === "rpc"), false);
});

test("admin RPC receives resolved owner and authenticated actor, not request-supplied identity", async () => {
  const fixture = createFixture();
  const handler = createUpdateOrderStatusHandler({ supabaseClient: fixture.client, logger: quietLogger });
  const res = createResponse();
  await handler(request({ actorUserId: "attacker-id", ownerUserId: "attacker-owner" }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.amount, 1250);
  const rpc = fixture.calls.find(call => call.type === "rpc");
  assert.equal(rpc.name, "mark_order_unpaid_balance_paid");
  assert.deepEqual(rpc.args, {
    p_order_id: "42",
    p_owner_user_id: "company-owner-id",
    p_actor_user_id: "admin-auth-id",
    p_entry_date: "2026-12-23"
  });
});

test("RPC failure returns a generic server error without exposing database details", async () => {
  const fixture = createFixture({ rpcError: new Error("private SQL diagnostic") });
  const errors = [];
  const handler = createUpdateOrderStatusHandler({
    supabaseClient: fixture.client,
    logger: { error: (...args) => errors.push(args) }
  });
  const res = createResponse();
  await handler(request(), res);
  assert.equal(res.statusCode, 500);
  assert.doesNotMatch(res.body.error, /private SQL diagnostic/);
  assert.equal(errors.length, 0);
});
