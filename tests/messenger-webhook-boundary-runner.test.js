import test from "node:test";
import assert from "node:assert/strict";
import { runVerifiedMessengerWebhookBoundary } from "../lib/messenger-webhook-boundary-runner.js";

const companies = [{ id: "company-a", status: "active" }, { id: "company-b", status: "active" }];
const connections = [
  { id: "conn-a", company_id: "company-a", page_id: "page-a", status: "active", credential_secret_ref: "secret://a" },
  { id: "conn-b", company_id: "company-b", page_id: "page-b", status: "active", credential_secret_ref: "secret://b" }
];
const msg = (page, sender, mid) => ({
  sender: { id: sender }, recipient: { id: page }, timestamp: 1700000000000,
  message: { mid, text: "private content" }
});
const validPayload = { object: "page", entry: [
  { id: "page-a", messaging: [msg("page-a", "same-sender", "m-a")] },
  { id: "page-b", messaging: [msg("page-b", "same-sender", "m-b")] }
] };
function harness(overrides = {}) {
  const calls = [];
  const dependencies = {
    request: { raw: true },
    verifyRequest: async request => { calls.push(["verify", request]); return { ok: true, payload: validPayload }; },
    loadTrustedRoutingData: async () => { calls.push(["load-routing"]); return { pageConnections: connections, companies }; },
    resolvePageCredential: async reference => {
      calls.push(["resolve-secret", reference]);
      return reference === "secret://a" ? "server-token-a" : "server-token-b";
    },
    dispatchEvent: async ({ event, pageAccessToken }) => {
      calls.push(["dispatch", event.pageId, event.companyId, event.pageConnectionId, pageAccessToken]);
    },
    ...overrides
  };
  return { calls, dependencies };
}
test("valid batch verifies first and selects credentials per Page", async () => {
  const { calls, dependencies } = harness();
  const result = await runVerifiedMessengerWebhookBoundary(dependencies);
  assert.deepEqual(result, { ok: true, status: 200, dispatched: 2 });
  assert.deepEqual(calls.map(call => call[0]), ["verify", "load-routing", "resolve-secret", "resolve-secret", "dispatch", "dispatch"]);
  assert.deepEqual(calls.filter(call => call[0] === "dispatch"), [
    ["dispatch", "page-a", "company-a", "conn-a", "server-token-a"],
    ["dispatch", "page-b", "company-b", "conn-b", "server-token-b"]
  ]);
});
test("signature failure prevents routing reads, secret access, and dispatch", async () => {
  const { calls, dependencies } = harness({ verifyRequest: async () => {
    calls.push(["verify"]); return { ok: false, status: 401, reason: "invalid_signature" };
  }});
  assert.deepEqual(await runVerifiedMessengerWebhookBoundary(dependencies),
    { ok: false, status: 401, reason: "invalid_signature", dispatched: 0 });
  assert.deepEqual(calls.map(call => call[0]), ["verify"]);
});
test("unknown Page rejects whole mixed batch before secret access or dispatch", async () => {
  const { calls, dependencies } = harness({ loadTrustedRoutingData: async () => {
    calls.push(["load-routing"]);
    return { pageConnections: connections.filter(row => row.page_id === "page-a"), companies };
  }});
  assert.deepEqual(await runVerifiedMessengerWebhookBoundary(dependencies),
    { ok: false, status: 403, reason: "page_not_connected", dispatched: 0 });
  assert.deepEqual(calls.map(call => call[0]), ["verify", "load-routing"]);
});
test("ambiguous Page mapping blocks all event dispatch", async () => {
  const { calls, dependencies } = harness({ loadTrustedRoutingData: async () => ({
    pageConnections: [...connections, { id: "dup", company_id: "company-a", page_id: "page-b", status: "active", credential_secret_ref: "secret://dup" }], companies
  }) });
  const result = await runVerifiedMessengerWebhookBoundary(dependencies);
  assert.equal(result.reason, "ambiguous_page_connection");
  assert.equal(result.dispatched, 0);
  assert.equal(calls.some(call => call[0] === "resolve-secret" || call[0] === "dispatch"), false);
});
test("credential-store failure prevents every dispatch", async () => {
  const { calls, dependencies } = harness({ resolvePageCredential: async reference => {
    calls.push(["resolve-secret", reference]);
    if (reference === "secret://b") throw new Error("unavailable");
    return "server-token-a";
  }});
  assert.deepEqual(await runVerifiedMessengerWebhookBoundary(dependencies),
    { ok: false, status: 503, reason: "page_credential_unavailable", dispatched: 0 });
  assert.equal(calls.some(call => call[0] === "dispatch"), false);
});
test("routing-store failure fails closed before credentials or dispatch", async () => {
  const { calls, dependencies } = harness({ loadTrustedRoutingData: async () => {
    calls.push(["load-routing"]); throw new Error("unavailable");
  }});
  const result = await runVerifiedMessengerWebhookBoundary(dependencies);
  assert.equal(result.reason, "routing_data_unavailable");
  assert.equal(result.dispatched, 0);
  assert.deepEqual(calls.map(call => call[0]), ["verify", "load-routing"]);
});
test("unsupported event types are not dispatched", async () => {
  const payload = { object: "page", entry: [{ id: "page-a", messaging: [{
    sender: { id: "s" }, recipient: { id: "page-a" }, timestamp: 1700000000000, reaction: { action: "react" }
  }] }] };
  const { calls, dependencies } = harness({ verifyRequest: async () => ({ ok: true, payload }) });
  assert.deepEqual(await runVerifiedMessengerWebhookBoundary(dependencies),
    { ok: true, status: 200, dispatched: 0 });
  assert.equal(calls.some(call => call[0] === "dispatch"), false);
});
test("dispatch failure reports completed dispatch count", async () => {
  let count = 0;
  const { dependencies } = harness({ dispatchEvent: async () => {
    count += 1; if (count === 2) throw new Error("provider unavailable");
  }});
  assert.deepEqual(await runVerifiedMessengerWebhookBoundary(dependencies),
    { ok: false, status: 502, reason: "event_dispatch_failed", dispatched: 1 });
});