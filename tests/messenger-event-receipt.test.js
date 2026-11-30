import test from "node:test";
import assert from "node:assert/strict";
import { decideMessengerEventReceipt } from "../lib/messenger-event-receipt.js";

const connection = {
  companyId: "company-a",
  connectionId: "page-connection-a",
  pageId: "page-a",
  status: "active",
  companyStatus: "active"
};
const event = {
  pageId: "page-a",
  recipientId: "page-a",
  idempotencyKey: "page:page-a:message:mid.123"
};

test("allows a new event only under its trusted active company Page connection", () => {
  const result = decideMessengerEventReceipt({ event, pageConnection: connection, eventReceipts: [] });
  assert.deepEqual(result, {
    ok: true,
    shouldProcess: true,
    reason: "new_event",
    companyId: "company-a",
    connectionId: "page-connection-a",
    pageId: "page-a",
    providerEventKey: event.idempotencyKey
  });
});

test("recognizes an already received event in the same company and Page connection", () => {
  const result = decideMessengerEventReceipt({
    event,
    pageConnection: connection,
    eventReceipts: [{
      id: "receipt-1",
      company_id: "company-a",
      page_connection_id: "page-connection-a",
      provider_event_key: event.idempotencyKey
    }]
  });
  assert.equal(result.shouldProcess, false);
  assert.equal(result.reason, "already_received");
  assert.equal(result.receiptId, "receipt-1");
});

test("does not treat another company's receipt as a duplicate", () => {
  const result = decideMessengerEventReceipt({
    event,
    pageConnection: connection,
    eventReceipts: [{
      id: "receipt-other",
      company_id: "company-b",
      page_connection_id: "page-connection-b",
      provider_event_key: event.idempotencyKey
    }]
  });
  assert.equal(result.shouldProcess, true);
});

test("does not treat another Page connection receipt as a duplicate", () => {
  const result = decideMessengerEventReceipt({
    event,
    pageConnection: connection,
    eventReceipts: [{
      id: "receipt-other",
      company_id: "company-a",
      page_connection_id: "page-connection-other",
      provider_event_key: event.idempotencyKey
    }]
  });
  assert.equal(result.shouldProcess, true);
});

test("rejects an event whose Page ID or recipient differs from trusted connection", () => {
  assert.equal(
    decideMessengerEventReceipt({
      event: { ...event, pageId: "page-b" },
      pageConnection: connection,
      eventReceipts: []
    }).reason,
    "event_page_mismatch"
  );
  assert.equal(
    decideMessengerEventReceipt({
      event: { ...event, recipientId: "page-b" },
      pageConnection: connection,
      eventReceipts: []
    }).reason,
    "event_page_mismatch"
  );
});

test("rejects inactive Page connection or company", () => {
  assert.equal(
    decideMessengerEventReceipt({
      event,
      pageConnection: { ...connection, status: "inactive" },
      eventReceipts: []
    }).reason,
    "page_connection_or_company_inactive"
  );
  assert.equal(
    decideMessengerEventReceipt({
      event,
      pageConnection: { ...connection, companyStatus: "suspended" },
      eventReceipts: []
    }).reason,
    "page_connection_or_company_inactive"
  );
});

test("requires a stable provider event key before business processing", () => {
  assert.equal(
    decideMessengerEventReceipt({
      event: { ...event, idempotencyKey: null },
      pageConnection: connection,
      eventReceipts: []
    }).reason,
    "stable_event_key_required"
  );
});

test("fails closed when receipt records are ambiguous", () => {
  const receipt = {
    company_id: "company-a",
    page_connection_id: "page-connection-a",
    provider_event_key: event.idempotencyKey
  };
  assert.equal(
    decideMessengerEventReceipt({
      event,
      pageConnection: connection,
      eventReceipts: [receipt, receipt]
    }).reason,
    "duplicate_receipt_records"
  );
});

test("rejects malformed arguments and incomplete trusted connections", () => {
  assert.equal(decideMessengerEventReceipt({ event, pageConnection: connection, eventReceipts: null }).reason, "invalid_input");
  assert.equal(
    decideMessengerEventReceipt({
      event,
      pageConnection: { ...connection, companyId: "" },
      eventReceipts: []
    }).reason,
    "invalid_page_connection"
  );
});
