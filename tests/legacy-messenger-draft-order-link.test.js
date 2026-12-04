import test from "node:test";
import assert from "node:assert/strict";
import { resolveLegacyMessengerDraftOrderLink } from "../lib/legacy-messenger-draft-order-link.js";

const legacyRecord = {
  company_id: "company-a",
  page_connection_id: "page-a",
  sender_id: "sender-1",
  legacy_workflow_uuid: "workflow-uuid-1",
  legacy_order_number: "MP-1001"
};
const drafts = [{
  id: "draft-1",
  company_id: "company-a",
  page_connection_id: "page-a",
  sender_id: "sender-1",
  legacy_workflow_uuid: "workflow-uuid-1",
  legacy_order_number: "MP-1001",
  draft_status: "confirmed"
}];
const orders = [{
  id: 501,
  company_id: "company-a",
  page_connection_id: "page-a",
  sender_id: "sender-1",
  legacy_order_number: "MP-1001"
}];

test("links only one exact company/Page/sender/workflow draft to one confirmed order", () => {
  assert.deepEqual(
    resolveLegacyMessengerDraftOrderLink({ legacyRecord, drafts, orders }),
    { ok: true, link: { company_id: "company-a", draft_id: "draft-1", order_id: 501 } }
  );
});

test("fails closed when Page identity is missing", () => {
  const { page_connection_id, ...incomplete } = legacyRecord;
  assert.equal(
    resolveLegacyMessengerDraftOrderLink({ legacyRecord: incomplete, drafts, orders }).reason,
    "required_legacy_evidence_missing"
  );
});

test("does not match an order from another sender", () => {
  const result = resolveLegacyMessengerDraftOrderLink({
    legacyRecord, drafts, orders: [{ ...orders[0], sender_id: "different-sender" }]
  });
  assert.equal(result.reason, "confirmed_order_not_found");
});

test("does not match an order from another Page or company", () => {
  for (const changed of [
    { page_connection_id: "page-b" },
    { company_id: "company-b" }
  ]) {
    const result = resolveLegacyMessengerDraftOrderLink({
      legacyRecord, drafts, orders: [{ ...orders[0], ...changed }]
    });
    assert.equal(result.reason, "confirmed_order_not_found");
  }
});

test("fails closed for duplicate draft candidates", () => {
  const result = resolveLegacyMessengerDraftOrderLink({
    legacyRecord, drafts: [drafts[0], { ...drafts[0], id: "draft-duplicate" }], orders
  });
  assert.equal(result.reason, "ambiguous_stable_draft");
});

test("fails closed for duplicate order candidates, even if order numbers match", () => {
  const result = resolveLegacyMessengerDraftOrderLink({
    legacyRecord, drafts, orders: [orders[0], { ...orders[0], id: 502 }]
  });
  assert.equal(result.reason, "ambiguous_confirmed_order");
});

test("does not guess when there is no confirmed order", () => {
  const result = resolveLegacyMessengerDraftOrderLink({
    legacyRecord, drafts, orders: []
  });
  assert.equal(result.reason, "confirmed_order_not_found");
});

test("rejects malformed inputs and invalid resolved IDs", () => {
  assert.equal(
    resolveLegacyMessengerDraftOrderLink({ legacyRecord, drafts: null, orders }).reason,
    "invalid_reconciliation_input"
  );
  assert.equal(
    resolveLegacyMessengerDraftOrderLink({
      legacyRecord, drafts: [{ ...drafts[0], id: "" }], orders
    }).reason,
    "resolved_identifier_invalid"
  );
});

test("does not link an open, cancelled, or abandoned draft to a confirmed order", () => {
  for (const draft_status of ["open", "cancelled", "abandoned", "unknown"]) {
    const result = resolveLegacyMessengerDraftOrderLink({
      legacyRecord,
      drafts: [{ ...drafts[0], draft_status }],
      orders
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "draft_not_confirmed");
  }
});

test("requires an explicitly confirmed draft state", () => {
  const { draft_status, ...missingStatus } = drafts[0];
  const result = resolveLegacyMessengerDraftOrderLink({
    legacyRecord,
    drafts: [missingStatus],
    orders
  });
  assert.equal(result.reason, "draft_not_confirmed");
});
