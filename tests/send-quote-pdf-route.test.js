import test from "node:test";
import assert from "node:assert/strict";
import { createSendQuotePdfHandler } from "../api/send-quote-pdf.js";

function responseRecorder() {
  return {
    statusCode: 200, body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function makeSupabase({ user = { id: "user-a" }, member = { role: "admin", owner_user_id: "owner-a", can_create_orders: true }, authError = null } = {}) {
  const calls = [];
  const client = {
    auth: { getUser: async token => { calls.push(["getUser", token]); return { data: { user }, error: authError }; } },
    from(table) {
      calls.push(["from", table]);
      const query = {
        select(columns) { calls.push(["select", columns]); return query; },
        eq(column, value) { calls.push(["eq", column, value]); return query; },
        maybeSingle: async () => ({ data: member, error: null })
      };
      return query;
    }
  };
  return { client, calls };
}

function makeHandler(options = {}) {
  const { client, calls } = makeSupabase(options);
  const fetchCalls = [];
  const handler = createSendQuotePdfHandler({
    supabaseClient: client,
    env: { PAGE_ACCESS_TOKEN: "synthetic-page-token" },
    fetchImpl: async (...args) => { fetchCalls.push(args); throw new Error("unexpected provider call"); },
    logger: { error() {}, info() {}, warn() {} },
    now: () => new Date("2026-12-06T00:00:00.000Z")
  });
  return { handler, calls, fetchCalls };
}

test("PDF route factory rejects non-POST without auth or database access", async () => {
  const { handler, calls, fetchCalls } = makeHandler();
  const res = responseRecorder();
  await handler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.deepEqual(calls, []);
  assert.deepEqual(fetchCalls, []);
});

test("PDF route factory rejects missing bearer token before Supabase access", async () => {
  const { handler, calls, fetchCalls } = makeHandler();
  const res = responseRecorder();
  await handler({ method: "POST", headers: {}, body: {} }, res);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(calls, []);
  assert.deepEqual(fetchCalls, []);
});

test("PDF route factory rejects invalid authentication before membership or Meta access", async () => {
  const { handler, calls, fetchCalls } = makeHandler({ user: null, authError: new Error("invalid") });
  const res = responseRecorder();
  await handler({ method: "POST", headers: { authorization: "Bearer bad-token" }, body: {} }, res);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(calls, [["getUser", "bad-token"]]);
  assert.deepEqual(fetchCalls, []);
});

test("PDF route factory blocks employee without create permission before Meta access", async () => {
  const { handler, calls, fetchCalls } = makeHandler({
    member: { role: "employee", owner_user_id: "owner-a", can_create_orders: false }
  });
  const res = responseRecorder();
  await handler({ method: "POST", headers: { authorization: "Bearer good-token" }, body: {} }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(calls.filter(call => call[0] === "from").length, 1);
  assert.deepEqual(fetchCalls, []);
});

test("PDF route factory rejects malformed request and invalid PDF bytes before order lookup or Meta access", async () => {
  const { handler, calls, fetchCalls } = makeHandler();
  const res = responseRecorder();
  await handler({
    method: "POST",
    headers: { authorization: "Bearer good-token" },
    body: {
      requestId: "123e4567-e89b-42d3-a456-426614174000",
      customerName: "Test Customer", phone: "99112233",
      items: [{ product: "Металл цонх", width: 1, height: 1, quantity: 1, unitPrice: 420000 }],
      pdfBase64: "not-a-valid-base64-pdf"
    }
  }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(calls.filter(call => call[0] === "from").length, 1);
  assert.deepEqual(fetchCalls, []);
});

test("PDF route factory accepts injected clock and does not construct Supabase at module import", () => {
  const { client } = makeSupabase();
  assert.doesNotThrow(() => createSendQuotePdfHandler({
    supabaseClient: client, env: {}, fetchImpl: async () => ({}),
    logger: { error() {}, info() {}, warn() {} },
    now: () => new Date("2026-12-06T00:00:00.000Z")
  }));
});
