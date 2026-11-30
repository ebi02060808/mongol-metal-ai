import test from "node:test";
import assert from "node:assert/strict";
import { validateCompanyDataGraph } from "../lib/company-data-graph.js";

const companies = [
  { id: "company-a", name: "Synthetic A" },
  { id: "company-b", name: "Synthetic B" }
];
const memberships = [
  { id: "member-a", user_id: "user-a", company_id: "company-a", status: "active" },
  { id: "member-b", user_id: "user-b", company_id: "company-b", status: "active" },
  { id: "staff-a", user_id: "staff-user-a", company_id: "company-a", status: "active" },
  { id: "staff-b", user_id: "staff-user-b", company_id: "company-b", status: "active" }
];
const orders = [
  { id: "order-a", company_id: "company-a", created_by_membership_id: "staff-a" },
  { id: "order-b", company_id: "company-b", created_by_membership_id: "staff-b" }
];

test("accepts two isolated company → staff → order graphs", () => {
  const result = validateCompanyDataGraph({ companies, memberships, orders });
  assert.equal(result.ok, true);
  assert.deepEqual(result.counts, { companies: 2, memberships: 4, orders: 2 });
});

test("rejects an order that points to another company's staff membership", () => {
  const result = validateCompanyDataGraph({
    companies, memberships,
    orders: [{ ...orders[0], created_by_membership_id: "staff-b" }]
  });
  assert.deepEqual(result, { ok: false, reason: "cross_company_order_creator" });
});

test("rejects a membership that references an unknown company", () => {
  const result = validateCompanyDataGraph({
    companies,
    memberships: [{ ...memberships[0], company_id: "company-missing" }],
    orders: []
  });
  assert.deepEqual(result, { ok: false, reason: "membership_company_missing" });
});

test("rejects an order that references an unknown company", () => {
  const result = validateCompanyDataGraph({
    companies, memberships,
    orders: [{ ...orders[0], company_id: "company-missing" }]
  });
  assert.deepEqual(result, { ok: false, reason: "order_company_missing" });
});

test("rejects an order with a missing creator membership", () => {
  const result = validateCompanyDataGraph({
    companies, memberships,
    orders: [{ ...orders[0], created_by_membership_id: "member-missing" }]
  });
  assert.deepEqual(result, { ok: false, reason: "order_creator_membership_missing" });
});

test("rejects orders created through suspended staff membership", () => {
  const suspended = memberships.map((m) =>
    m.id === "staff-a" ? { ...m, status: "suspended" } : m
  );
  const result = validateCompanyDataGraph({ companies, memberships: suspended, orders: [orders[0]] });
  assert.deepEqual(result, { ok: false, reason: "order_creator_membership_inactive" });
});

test("rejects duplicate company, membership, or order IDs", () => {
  const duplicate = validateCompanyDataGraph({
    companies: [...companies, companies[0]], memberships, orders
  });
  assert.deepEqual(duplicate, { ok: false, reason: "company_duplicate_id" });
});

test("rejects missing identity fields and invalid graph input", () => {
  assert.deepEqual(
    validateCompanyDataGraph({ companies: null, memberships, orders }),
    { ok: false, reason: "invalid_graph_input" }
  );
  assert.deepEqual(
    validateCompanyDataGraph({
      companies, memberships: [{ id: "m", company_id: "company-a", status: "active" }], orders: []
    }),
    { ok: false, reason: "membership_user_missing" }
  );
});
