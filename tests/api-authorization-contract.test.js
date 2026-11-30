import test from "node:test";
import assert from "node:assert/strict";

// Synthetic API authorization contract tests.
// These helpers model the expected server-side decisions only.
// They do NOT call real API routes, Supabase, PostgreSQL RLS, or Meta.

const memberships = [
  { user_id: "user-a", company_id: "company-a", status: "active", role: "owner", capabilities: ["orders.read", "orders.update", "payments.receive"] },
  { user_id: "staff-a", company_id: "company-a", status: "active", role: "employee", capabilities: ["orders.read"] },
  { user_id: "user-b", company_id: "company-b", status: "active", role: "owner", capabilities: ["orders.read", "orders.update", "payments.receive"] },
  { user_id: "suspended-a", company_id: "company-a", status: "suspended", role: "employee", capabilities: ["orders.read", "payments.receive"] },
  { user_id: "multi-user", company_id: "company-a", status: "active", role: "employee", capabilities: ["orders.read"] },
  { user_id: "multi-user", company_id: "company-b", status: "active", role: "employee", capabilities: ["orders.read"] }
];

const orders = [
  { id: "order-a", company_id: "company-a", total: 1200000 },
  { id: "order-b", company_id: "company-b", total: 900000 }
];

function authorize({ authenticatedUserId, requestedCompanyId, requiredCapability }) {
  if (!authenticatedUserId) return { ok: false, status: 401, reason: "unauthenticated" };

  const active = memberships.filter(
    (m) => m.user_id === authenticatedUserId && m.status === "active"
  );

  if (requestedCompanyId) {
    const membership = active.find((m) => m.company_id === requestedCompanyId);
    if (!membership) return { ok: false, status: 403, reason: "company_access_denied" };
    if (requiredCapability && !membership.capabilities.includes(requiredCapability)) {
      return { ok: false, status: 403, reason: "capability_forbidden" };
    }
    return { ok: true, status: 200, userId: authenticatedUserId, companyId: membership.company_id };
  }

  if (active.length === 0) return { ok: false, status: 403, reason: "no_active_membership" };
  if (active.length > 1) return { ok: false, status: 400, reason: "company_selection_required" };

  const membership = active[0];
  if (requiredCapability && !membership.capabilities.includes(requiredCapability)) {
    return { ok: false, status: 403, reason: "capability_forbidden" };
  }
  return { ok: true, status: 200, userId: authenticatedUserId, companyId: membership.company_id };
}

function findOrderForCompany(orderId, companyId) {
  return orders.find((order) => order.id === orderId && order.company_id === companyId) ?? null;
}

function routePage(pageId, integrations) {
  const matches = integrations.filter((item) => item.page_id === pageId && item.active);
  return matches.length === 1 ? matches[0].company_id : null;
}

test("returns 401 when the request has no authenticated user", () => {
  assert.equal(authorize({}).status, 401);
});

test("returns 403 when user has no active company membership", () => {
  assert.equal(authorize({ authenticatedUserId: "unknown-user", requestedCompanyId: "company-a" }).status, 403);
});

test("rejects suspended membership", () => {
  assert.equal(authorize({ authenticatedUserId: "suspended-a", requestedCompanyId: "company-a" }).reason, "company_access_denied");
});

test("requires explicit company selection for a multi-company user", () => {
  assert.equal(authorize({ authenticatedUserId: "multi-user" }).reason, "company_selection_required");
});

test("rejects a company ID outside the authenticated user's memberships", () => {
  assert.equal(authorize({ authenticatedUserId: "staff-a", requestedCompanyId: "company-b" }).status, 403);
});

test("rejects a capability the employee does not hold", () => {
  assert.equal(authorize({
    authenticatedUserId: "staff-a",
    requestedCompanyId: "company-a",
    requiredCapability: "payments.receive"
  }).reason, "capability_forbidden");
});

test("allows an active member with the required capability", () => {
  assert.equal(authorize({
    authenticatedUserId: "user-a",
    requestedCompanyId: "company-a",
    requiredCapability: "payments.receive"
  }).ok, true);
});

test("does not use a client-supplied actor ID as the authenticated identity", () => {
  const decision = authorize({
    authenticatedUserId: "staff-a",
    requestedCompanyId: "company-a",
    requiredCapability: "orders.read",
    body: { user_id: "user-a", role: "owner" }
  });
  assert.equal(decision.userId, "staff-a");
});

test("parent order lookup is scoped to the authorized company", () => {
  assert.equal(findOrderForCompany("order-b", "company-a"), null);
  assert.equal(findOrderForCompany("order-a", "company-a").total, 1200000);
});

test("a payment route cannot attach a payment to another company's order", () => {
  const auth = authorize({
    authenticatedUserId: "user-a",
    requestedCompanyId: "company-a",
    requiredCapability: "payments.receive"
  });
  assert.equal(auth.ok, true);
  assert.equal(findOrderForCompany("order-b", auth.companyId), null);
});

test("Page ID routes only to one active company integration", () => {
  const integrations = [
    { page_id: "page-a", company_id: "company-a", active: true },
    { page_id: "page-b", company_id: "company-b", active: true }
  ];
  assert.equal(routePage("page-a", integrations), "company-a");
  assert.equal(routePage("unknown-page", integrations), null);
});

test("ambiguous duplicate Page ID fails closed", () => {
  const integrations = [
    { page_id: "same-page", company_id: "company-a", active: true },
    { page_id: "same-page", company_id: "company-b", active: true }
  ];
  assert.equal(routePage("same-page", integrations), null);
});

test("inactive Page integration is not selected", () => {
  const integrations = [
    { page_id: "page-a", company_id: "company-a", active: false }
  ];
  assert.equal(routePage("page-a", integrations), null);
});
