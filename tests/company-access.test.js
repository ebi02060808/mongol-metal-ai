import test from "node:test";
import assert from "node:assert/strict";
import { resolveCompanyAccess } from "../lib/company-access.js";

const active = (overrides = {}) => ({
  user_id: "user-a",
  company_id: "company-a",
  role: "owner",
  status: "active",
  capabilities: { orders_read: true, finance_read: false },
  ...overrides
});

test("rejects missing user identity", () => {
  assert.deepEqual(resolveCompanyAccess({ userId: "", memberships: [active()] }), {
    ok: false, reason: "unauthenticated"
  });
});

test("rejects missing or malformed membership results", () => {
  assert.equal(resolveCompanyAccess({ userId: "user-a" }).reason, "membership_lookup_invalid");
});

test("allows an active membership belonging to the authenticated user", () => {
  assert.deepEqual(
    resolveCompanyAccess({ userId: "user-a", memberships: [active()] }),
    { ok: true, companyId: "company-a", userId: "user-a", role: "owner" }
  );
});

test("does not trust a membership row belonging to another user", () => {
  assert.equal(
    resolveCompanyAccess({
      userId: "user-a",
      memberships: [active({ user_id: "user-b" })]
    }).reason,
    "no_active_membership"
  );
});

test("requires explicit company selection when user belongs to multiple companies", () => {
  assert.equal(
    resolveCompanyAccess({
      userId: "user-a",
      memberships: [active(), active({ company_id: "company-b", role: "employee" })]
    }).reason,
    "company_selection_required"
  );
});

test("denies a company ID that is not in the user's active memberships", () => {
  assert.equal(
    resolveCompanyAccess({
      userId: "user-a",
      memberships: [active()],
      requestedCompanyId: "company-b"
    }).reason,
    "company_access_denied"
  );
});

test("rejects inactive memberships", () => {
  assert.equal(
    resolveCompanyAccess({
      userId: "user-a",
      memberships: [active({ status: "suspended" })],
      requestedCompanyId: "company-a"
    }).reason,
    "company_access_denied"
  );
});

test("enforces required roles", () => {
  assert.equal(
    resolveCompanyAccess({
      userId: "user-a",
      memberships: [active()],
      requiredRoles: ["accountant"]
    }).reason,
    "role_forbidden"
  );
});

test("enforces each required capability", () => {
  assert.equal(
    resolveCompanyAccess({
      userId: "user-a",
      memberships: [active()],
      requiredCapabilities: ["orders_read", "finance_read"]
    }).reason,
    "capability_forbidden"
  );
});

test("supports an explicit capability list", () => {
  assert.equal(
    resolveCompanyAccess({
      userId: "user-a",
      memberships: [active({ capabilities: ["orders_read"] })],
      requiredCapabilities: ["orders_read"]
    }).ok,
    true
  );
});

test("allows explicit selection of one company when the user belongs to several", () => {
  const result = resolveCompanyAccess({
    userId: "user-a",
    memberships: [
      active(),
      active({ company_id: "company-b", role: "employee", capabilities: ["orders_read"] })
    ],
    requestedCompanyId: "company-b",
    requiredRoles: ["employee"],
    requiredCapabilities: ["orders_read"]
  });
  assert.deepEqual(result, {
    ok: true, companyId: "company-b", userId: "user-a", role: "employee"
  });
});

test("rejects duplicate active memberships for the selected company", () => {
  assert.equal(
    resolveCompanyAccess({
      userId: "user-a",
      memberships: [active(), active({ role: "employee" })],
      requestedCompanyId: "company-a"
    }).reason,
    "duplicate_membership"
  );
});

test("ignores another user's duplicate-looking membership when resolving access", () => {
  const result = resolveCompanyAccess({
    userId: "user-a",
    memberships: [
      active(),
      active({ user_id: "user-b", role: "owner" })
    ],
    requestedCompanyId: "company-a"
  });
  assert.equal(result.ok, true);
  assert.equal(result.userId, "user-a");
});


test("does not inherit permissions from a capability object's prototype", () => {
  const inheritedPermissions = Object.create({ "finance.read": true });
  inheritedPermissions["orders.read"] = true;
  const result = resolveCompanyAccess({
    userId: "user-a",
    memberships: [active({ capabilities: inheritedPermissions })],
    requiredCapabilities: ["finance.read"]
  });
  assert.equal(result.reason, "capability_forbidden");
});

test("requires an explicitly true own permission property", () => {
  const result = resolveCompanyAccess({
    userId: "user-a",
    memberships: [active({ capabilities: { "finance.read": "true" } })],
    requiredCapabilities: ["finance.read"]
  });
  assert.equal(result.reason, "capability_forbidden");
});


test("rejects platform_admin and unknown roles as company membership roles", () => {
  for (const role of ["platform_admin", "admin", "superuser", ""]) {
    const result = resolveCompanyAccess({
      userId: "user-a",
      memberships: [active({ role })],
      requestedCompanyId: "company-a"
    });
    assert.equal(result.reason, "invalid_company_role", role || "(empty)");
  }
});

test("accepts canonical dotted capabilities and rejects legacy underscore aliases", () => {
  const canonical = resolveCompanyAccess({
    userId: "user-a",
    memberships: [active({ capabilities: { "orders.read": true } })],
    requiredCapabilities: ["orders.read"]
  });
  const legacyAlias = resolveCompanyAccess({
    userId: "user-a",
    memberships: [active({ capabilities: { orders_read: true } })],
    requiredCapabilities: ["orders.read"]
  });
  assert.equal(canonical.ok, true);
  assert.equal(legacyAlias.reason, "capability_forbidden");
});
