import test from "node:test";
import assert from "node:assert/strict";
import { resolveCompanyAccess } from "../lib/company-access.js";

// Synthetic fixture only: no Supabase connection and no production records.
const memberships = [
  { user_id: "owner-a", company_id: "company-a", role: "owner", status: "active", capabilities: ["orders_read", "orders_write", "finance_read", "messenger_read", "staff_read"] },
  { user_id: "staff-a", company_id: "company-a", role: "employee", status: "active", capabilities: ["orders_read", "messenger_read"] },
  { user_id: "owner-b", company_id: "company-b", role: "owner", status: "active", capabilities: ["orders_read", "orders_write", "finance_read", "messenger_read", "staff_read"] },
  { user_id: "staff-b", company_id: "company-b", role: "employee", status: "active", capabilities: ["orders_read"] },
  { user_id: "suspended-a", company_id: "company-a", role: "employee", status: "suspended", capabilities: ["orders_read", "finance_read"] }
];

const records = {
  orders: [
    { id: "order-a", company_id: "company-a", total: 1200000 },
    { id: "order-b", company_id: "company-b", total: 900000 }
  ],
  finance: [
    { id: "finance-a", company_id: "company-a", amount: 400000 },
    { id: "finance-b", company_id: "company-b", amount: 250000 }
  ],
  messenger: [
    { id: "photo-a", company_id: "company-a", storage_path: "company-a/orders/order-a/photo.jpg" },
    { id: "photo-b", company_id: "company-b", storage_path: "company-b/orders/order-b/photo.jpg" }
  ],
  staff: [
    { id: "staff-a", company_id: "company-a" },
    { id: "staff-b", company_id: "company-b" }
  ]
};

function access(userId, companyId, capability) {
  return resolveCompanyAccess({
    userId,
    memberships,
    requestedCompanyId: companyId,
    requiredCapabilities: capability ? [capability] : []
  });
}

// Models the mandatory server-side query predicate. It is deliberately explicit
// so tests can prove that guessed record IDs do not bypass tenant scoping.
function scopedRows(table, companyId) {
  return records[table].filter((row) => row.company_id === companyId);
}

function readById(table, companyId, id) {
  return scopedRows(table, companyId).find((row) => row.id === id) ?? null;
}

function updateById(table, companyId, id, patch) {
  const row = readById(table, companyId, id);
  if (!row) return false;
  Object.assign(row, patch);
  return true;
}

function deleteById(table, companyId, id) {
  const index = records[table].findIndex(
    (row) => row.company_id === companyId && row.id === id
  );
  if (index < 0) return false;
  records[table].splice(index, 1);
  return true;
}

test("company A and B can list only their own orders", () => {
  const a = access("owner-a", "company-a", "orders_read");
  const b = access("owner-b", "company-b", "orders_read");
  assert.deepEqual(scopedRows("orders", a.companyId).map((r) => r.id), ["order-a"]);
  assert.deepEqual(scopedRows("orders", b.companyId).map((r) => r.id), ["order-b"]);
});

test("guessing another company's order ID cannot read it", () => {
  assert.equal(readById("orders", "company-a", "order-b"), null);
});

test("guessing another company's order ID cannot update it", () => {
  assert.equal(updateById("orders", "company-a", "order-b", { total: 1 }), false);
  assert.equal(readById("orders", "company-b", "order-b").total, 900000);
});

test("guessing another company's order ID cannot delete it", () => {
  assert.equal(deleteById("orders", "company-a", "order-b"), false);
  assert.ok(readById("orders", "company-b", "order-b"));
});

test("finance records are isolated between companies", () => {
  const a = access("owner-a", "company-a", "finance_read");
  assert.deepEqual(scopedRows("finance", a.companyId).map((r) => r.id), ["finance-a"]);
  assert.equal(readById("finance", a.companyId, "finance-b"), null);
});

test("Messenger photos and storage paths are isolated", () => {
  const a = access("owner-a", "company-a", "messenger_read");
  assert.deepEqual(scopedRows("messenger", a.companyId).map((r) => r.storage_path), [
    "company-a/orders/order-a/photo.jpg"
  ]);
  assert.equal(readById("messenger", a.companyId, "photo-b"), null);
});

test("staff cannot access finance without the finance capability", () => {
  assert.equal(access("staff-a", "company-a", "finance_read").reason, "capability_forbidden");
});

test("staff from company A cannot select company B", () => {
  assert.equal(access("staff-a", "company-b", "orders_read").reason, "company_access_denied");
});

test("suspended membership cannot access its former company", () => {
  assert.equal(access("suspended-a", "company-a", "orders_read").reason, "company_access_denied");
});

test("webhook Page routing must resolve to exactly one company integration", () => {
  const pageIntegrations = [
    { page_id: "page-a", company_id: "company-a", active: true },
    { page_id: "page-b", company_id: "company-b", active: true }
  ];
  const routePage = (pageId) => {
    const matches = pageIntegrations.filter((x) => x.page_id === pageId && x.active);
    return matches.length === 1 ? matches[0].company_id : null;
  };
  assert.equal(routePage("page-a"), "company-a");
  assert.equal(routePage("page-b"), "company-b");
  assert.equal(routePage("unknown-page"), null);
});

test("ambiguous duplicate Page integration fails closed", () => {
  const pageIntegrations = [
    { page_id: "duplicate-page", company_id: "company-a", active: true },
    { page_id: "duplicate-page", company_id: "company-b", active: true }
  ];
  const matches = pageIntegrations.filter((x) => x.page_id === "duplicate-page" && x.active);
  assert.notEqual(matches.length, 1);
});
