import test from "node:test";
import assert from "node:assert/strict";
import {
  getMessengerEventIdempotencyKey,
  resolveActivePageConnection
} from "../lib/messenger-page-routing.js";

const companies = [
  { id: "company-a", status: "active" },
  { id: "company-b", status: "active" },
  { id: "company-paused", status: "suspended" }
];
const pageConnections = [
  { id: "connection-a", company_id: "company-a", page_id: "page-100", status: "active" },
  { id: "connection-b", company_id: "company-b", page_id: "page-200", status: "active" },
  { id: "connection-paused", company_id: "company-paused", page_id: "page-300", status: "active" }
];

test("routes a Page ID to exactly its active company connection", () => {
  assert.deepEqual(
    resolveActivePageConnection({ pageId: "page-200", pageConnections, companies }),
    { ok: true, connectionId: "connection-b", companyId: "company-b", pageId: "page-200" }
  );
});

test("unknown Page ID fails closed", () => {
  assert.equal(
    resolveActivePageConnection({ pageId: "page-404", pageConnections, companies }).reason,
    "page_not_connected"
  );
});

test("duplicate active Page connections fail closed", () => {
  const duplicated = [...pageConnections, {
    id: "connection-b-duplicate", company_id: "company-a", page_id: "page-200", status: "active"
  }];
  assert.equal(
    resolveActivePageConnection({ pageId: "page-200", pageConnections: duplicated, companies }).reason,
    "ambiguous_page_connection"
  );
});

test("inactive Page connection is not selected", () => {
  const inactive = pageConnections.map(row =>
    row.page_id === "page-200" ? { ...row, status: "inactive" } : row
  );
  assert.equal(
    resolveActivePageConnection({ pageId: "page-200", pageConnections: inactive, companies }).reason,
    "page_not_connected"
  );
});

test("active connection to suspended company fails closed", () => {
  assert.equal(
    resolveActivePageConnection({ pageId: "page-300", pageConnections, companies }).reason,
    "company_inactive"
  );
});

test("missing company mapping fails closed", () => {
  assert.equal(
    resolveActivePageConnection({
      pageId: "page-100",
      pageConnections,
      companies: companies.filter(company => company.id !== "company-a")
    }).reason,
    "company_missing_or_ambiguous"
  );
});

test("ambiguous company IDs fail closed", () => {
  assert.equal(
    resolveActivePageConnection({
      pageId: "page-100",
      pageConnections,
      companies: [...companies, { id: "company-a", status: "active" }]
    }).reason,
    "company_missing_or_ambiguous"
  );
});

test("invalid arguments fail closed", () => {
  assert.equal(resolveActivePageConnection({ pageId: "", pageConnections, companies }).reason, "invalid_page_id");
  assert.equal(resolveActivePageConnection({ pageId: "page-100", pageConnections: null, companies }).reason, "invalid_input");
});

test("stable Meta message ID produces a page-scoped idempotency key", () => {
  assert.equal(
    getMessengerEventIdempotencyKey({ pageId: "page-100", event: { message: { mid: "mid.abc" } } }),
    "page:page-100:message:mid.abc"
  );
});

test("same message ID on different Pages remains isolated", () => {
  const event = { message: { mid: "mid.shared" } };
  assert.notEqual(
    getMessengerEventIdempotencyKey({ pageId: "page-100", event }),
    getMessengerEventIdempotencyKey({ pageId: "page-200", event })
  );
});

test("events without a provider message ID have no fabricated key", () => {
  assert.equal(getMessengerEventIdempotencyKey({ pageId: "page-100", event: { timestamp: 123 } }), null);
  assert.equal(getMessengerEventIdempotencyKey({ pageId: "page-100", event: null }), null);
});

test("shared Messenger sender IDs never substitute for Page-scoped company routing", () => {
  const senderId = "psid-shared-across-pages";
  const event = { sender: { id: senderId }, message: { mid: "mid.shared" } };

  const companyA = resolveActivePageConnection({ pageId: "page-100", pageConnections, companies });
  const companyB = resolveActivePageConnection({ pageId: "page-200", pageConnections, companies });
  const unknownPage = resolveActivePageConnection({ pageId: "page-404", pageConnections, companies });

  assert.equal(event.sender.id, senderId);
  assert.equal(companyA.companyId, "company-a");
  assert.equal(companyB.companyId, "company-b");
  assert.notEqual(companyA.companyId, companyB.companyId);
  assert.equal(unknownPage.ok, false);
  assert.equal(unknownPage.reason, "page_not_connected");
});

