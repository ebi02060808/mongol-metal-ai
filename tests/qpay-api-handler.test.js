import test from "node:test";
import assert from "node:assert/strict";
import { createQPayInvoiceHandler } from "../lib/qpay-api-handler.js";

const USER = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";
const REQUEST = "33333333-3333-4333-8333-333333333333";

function harness(overrides = {}) {
  const calls = { qpay: 0, create: 0, save: 0, review: [], orderArgs: null };
  const membership = {
    user_id: USER,
    owner_user_id: OWNER,
    role: "admin",
    can_receive_payments: false
  };
  const order = {
    id: "42",
    ownerUserId: OWNER,
    status: "Баталгаажсан",
    assignedTo: null,
    outstandingAmountMnt: 900000
  };
  let savedIntent = null;
  const intentStore = {
    async createOrGet(intent) {
      calls.create++;
      if (savedIntent) {
        return { ok: true, created: false, intent: structuredClone(savedIntent) };
      }
      savedIntent = { ...intent, status: "creating", qpayInvoiceId: null };
      return { ok: true, created: true, intent: structuredClone(savedIntent) };
    },
    async saveInvoice(requestId, invoice) {
      calls.save++;
      savedIntent = {
        ...savedIntent,
        status: "pending",
        qpayInvoiceId: invoice.invoiceId,
        qrText: invoice.qrText,
        qrImage: invoice.qrImage,
        shortUrl: invoice.shortUrl,
        urls: invoice.urls
      };
      return { ok: true, intent: structuredClone(savedIntent) };
    },
    async markReviewRequired(requestId, reasonCode) {
      calls.review.push({ requestId, reasonCode });
      if (savedIntent) savedIntent = { ...savedIntent, status: "review_required" };
      return { ok: true };
    }
  };

  const deps = {
    supabase: {
      auth: {
        async getUser(token) {
          if (overrides.authError) return { data: { user: null }, error: new Error("invalid") };
          return { data: { user: { id: USER } }, error: null };
        }
      }
    },
    async loadMembership(userId) {
      assert.equal(userId, USER);
      return overrides.membership === undefined ? membership : overrides.membership;
    },
    async loadOrderForPayment(args) {
      calls.orderArgs = args;
      return overrides.order === undefined ? order : overrides.order;
    },
    intentStore,
    async buildProviderInvoicePayload({ intent }) {
      return { sender_invoice_no: intent.senderInvoiceNo, amount: intent.amountMnt };
    },
    qpayClient: {
      async createInvoice(payload) {
        calls.qpay++;
        if (overrides.providerResult) return overrides.providerResult;
        return {
          ok: true,
          invoice: {
            invoiceId: "QP-INV-42",
            qrText: "qr-data",
            qrImage: "qr-image-data",
            shortUrl: "https://qpay.mn/i/42",
            urls: [{ name: "Bank", link: "https://bank.example/pay" }]
          }
        };
      }
    }
  };
  const handler = createQPayInvoiceHandler({ ...deps, ...overrides.deps });
  const req = {
    method: "POST",
    headers: { authorization: "Bearer valid.jwt.token" },
    body: {
      requestId: REQUEST,
      orderId: "42",
      amountMnt: 300000,
      ownerUserId: "attacker-owner",
      actorUserId: "attacker-actor"
    }
  };
  const res = {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  return { handler, req, res, calls, membership, order, intentStore };
}

test("rejects non-POST requests", async () => {
  const h = harness();
  h.req.method = "GET";
  await h.handler(h.req, h.res);
  assert.equal(h.res.statusCode, 405);
  assert.equal(h.calls.qpay, 0);
});

test("requires a valid Bearer token and Supabase Auth user", async () => {
  const h = harness({ authError: true });
  await h.handler(h.req, h.res);
  assert.equal(h.res.statusCode, 401);
  assert.equal(h.calls.qpay, 0);
});

test("does not allow browser-supplied owner or actor IDs to override server identity", async () => {
  const h = harness();
  await h.handler(h.req, h.res);
  assert.equal(h.res.statusCode, 201);
  assert.deepEqual(h.calls.orderArgs, { orderId: "42", ownerUserId: OWNER });
});

test("rejects employees without payment permission", async () => {
  const h = harness({
    membership: {
      user_id: USER, owner_user_id: OWNER, role: "employee",
      can_receive_payments: false
    }
  });
  await h.handler(h.req, h.res);
  assert.equal(h.res.statusCode, 403);
  assert.equal(h.calls.qpay, 0);
});

test("employee can create invoice only for an assigned order", async () => {
  const h = harness({
    membership: {
      user_id: USER, owner_user_id: OWNER, role: "employee",
      can_receive_payments: true
    },
    order: {
      id: "42", ownerUserId: OWNER, status: "Баталгаажсан",
      assignedTo: "another-user", outstandingAmountMnt: 900000
    }
  });
  await h.handler(h.req, h.res);
  assert.equal(h.res.statusCode, 403);
  assert.equal(h.calls.qpay, 0);
});

test("rejects an invoice amount above server-calculated outstanding balance", async () => {
  const h = harness({
    order: {
      id: "42", ownerUserId: OWNER, status: "Баталгаажсан",
      assignedTo: null, outstandingAmountMnt: 200000
    }
  });
  await h.handler(h.req, h.res);
  assert.equal(h.res.statusCode, 409);
  assert.equal(h.calls.create, 0);
  assert.equal(h.calls.qpay, 0);
});

test("persists intent before creating invoice and returns only safe invoice fields", async () => {
  const h = harness();
  await h.handler(h.req, h.res);
  assert.equal(h.res.statusCode, 201);
  assert.equal(h.calls.create, 1);
  assert.equal(h.calls.qpay, 1);
  assert.equal(h.calls.save, 1);
  assert.equal(h.res.body.invoice.invoiceId, "QP-INV-42");
  assert.equal("accessToken" in h.res.body.invoice, false);
  assert.equal("clientSecret" in h.res.body.invoice, false);
});

test("returns saved invoice on idempotent replay without another provider call", async () => {
  const h = harness();
  await h.handler(h.req, h.res);
  const firstProviderCalls = h.calls.qpay;
  const replayRes = {
    statusCode: null, body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  await h.handler(h.req, replayRes);
  assert.equal(replayRes.statusCode, 200);
  assert.equal(replayRes.body.replay, true);
  assert.equal(h.calls.qpay, firstProviderCalls);
});

test("marks provider timeout uncertain and never retries invoice creation", async () => {
  const h = harness({
    providerResult: { ok: false, error: { code: "provider_timeout" } }
  });
  await h.handler(h.req, h.res);
  assert.equal(h.res.statusCode, 202);
  assert.equal(h.res.body.reviewRequired, true);
  assert.equal(h.calls.qpay, 1);
  assert.equal(h.calls.review[0].reasonCode, "provider_timeout_uncertain");
});

test("does not create invoice for unconfirmed order status", async () => {
  const h = harness({
    order: {
      id: "42", ownerUserId: OWNER, status: "Шинэ",
      assignedTo: null, outstandingAmountMnt: 900000
    }
  });
  await h.handler(h.req, h.res);
  assert.equal(h.res.statusCode, 409);
  assert.equal(h.calls.qpay, 0);
});


test("admin membership without explicit owner ID is scoped to authenticated admin", async () => {
  const h = harness({ membership: { user_id: USER, owner_user_id: null, role: "admin", can_receive_payments: false }, order: { id: "42", ownerUserId: USER, status: "Баталгаажсан", assignedTo: null, outstandingAmountMnt: 900000 } });
  await h.handler(h.req, h.res);
  assert.equal(h.res.statusCode, 201);
  assert.deepEqual(h.calls.orderArgs, { orderId: "42", ownerUserId: USER });
});

test("provider transport exception is treated as uncertain and never retried", async () => {
  const h = harness({ deps: { qpayClient: { createInvoice: async () => { h.calls.qpay++; throw new Error("transport detail"); } } } });
  await h.handler(h.req, h.res);
  assert.equal(h.res.statusCode, 202);
  assert.equal(h.res.body.reviewRequired, true);
  assert.equal(h.calls.qpay, 1);
  assert.equal(h.calls.review.length, 1);
});


test("two simultaneous identical requests create only one provider invoice", async () => {
  const h = harness();
  const secondRes = {
    statusCode: null, body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  const results = await Promise.all([
    h.handler(h.req, h.res),
    h.handler(h.req, secondRes)
  ]);
  assert.equal(h.calls.create, 2);
  assert.equal(h.calls.qpay, 1);
  assert.equal(h.calls.save, 1);
  assert.deepEqual([h.res.statusCode, secondRes.statusCode].sort(), [201, 409]);
  assert.equal(results.length, 2);
});

test("simultaneous same request never exposes provider transport errors", async () => {
  const h = harness({
    deps: {
      qpayClient: {
        async createInvoice() {
          h.calls.qpay++;
          await new Promise(resolve => setTimeout(resolve, 10));
          throw new Error("private provider transport detail");
        }
      }
    }
  });
  const secondRes = {
    statusCode: null, body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  await Promise.all([h.handler(h.req, h.res), h.handler(h.req, secondRes)]);
  assert.equal(h.calls.qpay, 1);
  assert.equal(h.calls.review.length, 1);
  assert.equal(h.res.statusCode, 202);
  assert.equal(secondRes.statusCode, 409);
  assert.equal(JSON.stringify([h.res.body, secondRes.body]).includes("private provider transport detail"), false);
});
