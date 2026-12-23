import test from "node:test";
import assert from "node:assert/strict";
import { createReceiveOrderPaymentHandler } from "../api/receive-order-payment.js";

function createResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

function createFixture({
  user = { id: "employee-auth-id" },
  authError = null,
  employee = { role: "employee", owner_user_id: "owner-1", can_receive_payments: true },
  employeeError = null,
  rpcResult = { message: "ok", balance: 900 },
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
          return {
            eq(column, value) {
              calls.push({ type: "eq", table, column, value });
              return {
                async maybeSingle() {
                  calls.push({ type: "maybeSingle", table });
                  return { data: employee, error: employeeError };
                }
              };
            }
          };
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

const validRequest = () => ({
  method: "POST",
  headers: { authorization: "Bearer valid-token" },
  body: { orderId: "42", amount: "1250.50", entryDate: "2026-12-23", description: "advance" }
});

test("handler requires an injected Supabase client", () => {
  assert.throws(() => createReceiveOrderPaymentHandler(), /supabaseClient is required/);
});

test("non-POST request is rejected before auth or database access", async () => {
  const fixture = createFixture();
  const handler = createReceiveOrderPaymentHandler({ supabaseClient: fixture.client, logger: { error() {} } });
  const res = createResponse();
  await handler({ method: "GET", headers: {}, body: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(fixture.calls.length, 0);
});

test("missing or invalid bearer token is rejected before employee lookup and RPC", async () => {
  const fixture = createFixture({ authError: new Error("invalid token"), user: null });
  const handler = createReceiveOrderPaymentHandler({ supabaseClient: fixture.client, logger: { error() {} } });
  const missing = createResponse();
  await handler({ ...validRequest(), headers: {} }, missing);
  assert.equal(missing.statusCode, 401);
  assert.equal(fixture.calls.length, 0);

  const invalid = createResponse();
  await handler(validRequest(), invalid);
  assert.equal(invalid.statusCode, 401);
  assert.equal(fixture.calls.some(call => call.type === "rpc"), false);
});

test("employee without payment capability is denied before RPC", async () => {
  const fixture = createFixture({ employee: { role: "employee", owner_user_id: "owner-1", can_receive_payments: false } });
  const handler = createReceiveOrderPaymentHandler({ supabaseClient: fixture.client, logger: { error() {} } });
  const res = createResponse();
  await handler(validRequest(), res);
  assert.equal(res.statusCode, 403);
  assert.equal(fixture.calls.some(call => call.type === "rpc"), false);
});

test("RPC actor is derived from authenticated user, not request body", async () => {
  const fixture = createFixture();
  const handler = createReceiveOrderPaymentHandler({ supabaseClient: fixture.client, logger: { error() {} } });
  const req = validRequest();
  req.body.actorUserId = "attacker-controlled-id";
  const res = createResponse();
  await handler(req, res);
  assert.equal(res.statusCode, 200);
  const rpc = fixture.calls.find(call => call.type === "rpc");
  assert.equal(rpc.name, "receive_assigned_order_payment");
  assert.equal(rpc.args.p_actor_user_id, "employee-auth-id");
  assert.equal(rpc.args.p_order_id, "42");
  assert.equal(rpc.args.p_amount, 1250.5);
});

test("invalid order IDs, excess money precision, and invalid calendar dates stop before RPC", async t => {
  const cases = [
    { orderId: "0", amount: "10.00", entryDate: "2026-12-23" },
    { orderId: "42", amount: "10.001", entryDate: "2026-12-23" },
    { orderId: "42", amount: "1.005", entryDate: "2026-12-23" },
    { orderId: "42", amount: "-10.00", entryDate: "2026-12-23" },
    { orderId: "42", amount: "10.00", entryDate: "2026-02-30" },
    { orderId: "42", amount: "10.00", entryDate: "2026-2-03" }
  ];
  for (const body of cases) {
    await t.test(JSON.stringify(body), async () => {
      const fixture = createFixture();
      const handler = createReceiveOrderPaymentHandler({ supabaseClient: fixture.client, logger: { error() {} } });
      const res = createResponse();
      await handler({ ...validRequest(), body }, res);
      assert.equal(res.statusCode, 400);
      assert.equal(fixture.calls.some(call => call.type === "rpc"), false);
    });
  }
});

test("RPC errors return a generic public message and do not expose database text", async () => {
  const fixture = createFixture({ rpcError: new Error("sensitive SQL detail") });
  const errors = [];
  const handler = createReceiveOrderPaymentHandler({
    supabaseClient: fixture.client,
    logger: { error: (...args) => errors.push(args) }
  });
  const res = createResponse();
  await handler(validRequest(), res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
  assert.doesNotMatch(res.body.error, /sensitive SQL detail/);
  assert.equal(errors.length, 1);
});

test("valid payment returns success and passes normalized description", async () => {
  const fixture = createFixture({ rpcResult: { message: "Төлбөр бүртгэгдлээ", remaining: 700 } });
  const handler = createReceiveOrderPaymentHandler({ supabaseClient: fixture.client, logger: { error() {} } });
  const res = createResponse();
  await handler(validRequest(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.remaining, 700);
  const rpc = fixture.calls.find(call => call.type === "rpc");
  assert.equal(rpc.args.p_description, "advance");
});

test("forged company owner identity in request body is not forwarded to privileged RPC", async () => {
  const fixture = createFixture({
    user: { id: "employee-auth-id" },
    employee: { role: "employee", owner_user_id: "canonical-owner-id", can_receive_payments: true }
  });
  const handler = createReceiveOrderPaymentHandler({ supabaseClient: fixture.client, logger: { error() {} } });
  const req = validRequest();
  req.body.ownerUserId = "attacker-selected-owner-id";
  req.body.companyId = "attacker-selected-company-id";
  const res = createResponse();
  await handler(req, res);

  assert.equal(res.statusCode, 200);
  const membershipLookup = fixture.calls.find(call =>
    call.type === "eq" && call.table === "admin_users" && call.column === "user_id"
  );
  assert.equal(membershipLookup.value, "employee-auth-id");

  const rpc = fixture.calls.find(call => call.type === "rpc");
  assert.deepEqual(rpc.args, {
    p_order_id: "42",
    p_actor_user_id: "employee-auth-id",
    p_amount: 1250.5,
    p_entry_date: "2026-12-23",
    p_description: "advance"
  });
  assert.equal(Object.hasOwn(rpc.args, "p_owner_user_id"), false);
});
