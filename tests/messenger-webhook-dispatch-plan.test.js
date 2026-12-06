import test from "node:test";
import assert from "node:assert/strict";
import { buildMessengerWebhookDispatchPlan } from "../lib/messenger-webhook-dispatch-plan.js";

const companies = [
  { id: "company-a", status: "active" },
  { id: "company-b", status: "active" }
];
const pageConnections = [
  { id: "connection-a", company_id: "company-a", page_id: "page-a", status: "active" },
  { id: "connection-b", company_id: "company-b", page_id: "page-b", status: "active" }
];
const event = (pageId, senderId, mid) => ({
  sender: { id: senderId },
  recipient: { id: pageId },
  timestamp: 1700000000000,
  message: { mid, text: "private text must not be copied" }
});
const payload = {
  object: "page",
  entry: [
    { id: "page-a", messaging: [event("page-a", "sender-a", "mid-a")] },
    { id: "page-b", messaging: [event("page-b", "sender-b", "mid-b")] }
  ]
};

test("builds a tenant-scoped plan for every event before dispatch", () => {
  const result = buildMessengerWebhookDispatchPlan({ payload, pageConnections, companies });
  assert.equal(result.ok, true);
  assert.deepEqual(result.events.map(item => [
    item.pageId, item.companyId, item.pageConnectionId, item.senderId
  ]), [
    ["page-a", "company-a", "connection-a", "sender-a"],
    ["page-b", "company-b", "connection-b", "sender-b"]
  ]);
  assert.equal(JSON.stringify(result).includes("private text"), false);
});

test("fails the whole plan when any Page is unknown", () => {
  const result = buildMessengerWebhookDispatchPlan({
    payload,
    pageConnections: pageConnections.filter(item => item.page_id !== "page-b"),
    companies
  });
  assert.deepEqual(result, { ok: false, reason: "page_not_connected", pageId: "page-b" });
});

test("fails closed when any Page mapping is ambiguous", () => {
  const result = buildMessengerWebhookDispatchPlan({
    payload,
    pageConnections: [
      ...pageConnections,
      { id: "connection-b2", company_id: "company-a", page_id: "page-b", status: "active" }
    ],
    companies
  });
  assert.deepEqual(result, { ok: false, reason: "ambiguous_page_connection", pageId: "page-b" });
});

test("does not return a partial plan when the payload is malformed", () => {
  const result = buildMessengerWebhookDispatchPlan({
    payload: {
      entry: [
        { id: "page-a", messaging: [event("page-a", "sender-a", "mid-a")] },
        { id: "page-b", messaging: [event("page-a", "sender-b", "mid-b")] }
      ]
    },
    pageConnections,
    companies
  });
  assert.deepEqual(result, { ok: false, reason: "page_recipient_mismatch" });
});

test("valid empty event batches do not require Page connection lookups", () => {
  const result = buildMessengerWebhookDispatchPlan({
    payload: { entry: [{ id: "page-empty" }] },
    pageConnections: [],
    companies: []
  });
  assert.deepEqual(result, { ok: true, events: [] });
});
