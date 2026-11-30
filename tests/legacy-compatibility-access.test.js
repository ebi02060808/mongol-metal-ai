import test from "node:test";
import assert from "node:assert/strict";
import { resolveCompanyAccess } from "../lib/company-access.js";
import { mapLegacyAdminUserToCompanyMembership } from "../lib/legacy-permission-adapter.js";
import { resolveLegacyOwnerCompanyMappings } from "../lib/legacy-owner-company-mapping.js";

const legacyRows = [
  { user_id: "owner-a", owner_user_id: "owner-a", role: "admin" },
  {
    user_id: "staff-a",
    owner_user_id: "owner-a",
    role: "employee",
    can_view_all_orders: true,
    can_create_orders: true,
    can_edit_orders: false,
    can_confirm_orders: false,
    can_receive_payments: false,
    can_close_orders: false,
    can_update_production_status: false,
    can_update_installation_status: false,
    can_update_site_installation_status: false
  },
  { user_id: "owner-b", owner_user_id: "owner-b", role: "admin" },
  { user_id: "staff-b", owner_user_id: "owner-b", role: "employee", can_create_orders: false }
];

const mappings = [
  { legacy_owner_user_id: "owner-a", company_id: "company-a" },
  { legacy_owner_user_id: "owner-b", company_id: "company-b" }
];

function membershipFor(userId) {
  const mapping = resolveLegacyOwnerCompanyMappings({
    legacyAdminUsers: legacyRows,
    ownerCompanyMappings: mappings
  });
  assert.equal(mapping.ok, true);
  const legacyRow = legacyRows.find((row) => row.user_id === userId);
  return mapLegacyAdminUserToCompanyMembership({
    authenticatedUserId: userId,
    legacyAdminUser: legacyRow,
    companyId: mapping.ownerCompanyByLegacyOwner[legacyRow.owner_user_id]
  });
}

test("legacy employee can access only the mapped company with explicitly granted capability", () => {
  const mapped = membershipFor("staff-a");
  assert.equal(mapped.ok, true);
  const allowed = resolveCompanyAccess({
    userId: "staff-a",
    memberships: [mapped.membership],
    requestedCompanyId: "company-a",
    requiredCapabilities: ["orders.create"]
  });
  assert.equal(allowed.ok, true);
  assert.equal(allowed.companyId, "company-a");
});

test("legacy employee cannot cross into another company's data", () => {
  const mapped = membershipFor("staff-a");
  const denied = resolveCompanyAccess({
    userId: "staff-a",
    memberships: [mapped.membership],
    requestedCompanyId: "company-b",
    requiredCapabilities: ["orders.create"]
  });
  assert.deepEqual(denied, { ok: false, reason: "company_access_denied" });
});

test("legacy employee cannot gain a capability that was not explicitly granted", () => {
  const mapped = membershipFor("staff-a");
  const denied = resolveCompanyAccess({
    userId: "staff-a",
    memberships: [mapped.membership],
    requestedCompanyId: "company-a",
    requiredCapabilities: ["finance.receive_payment"]
  });
  assert.deepEqual(denied, { ok: false, reason: "capability_forbidden" });
});

test("legacy admin maps to company_admin but is not promoted to platform admin", () => {
  const mapped = membershipFor("owner-a");
  assert.equal(mapped.ok, true);
  assert.equal(mapped.membership.role, "company_admin");
  assert.equal(mapped.membership.capabilities.length, 0);
  const allowed = resolveCompanyAccess({
    userId: "owner-a",
    memberships: [mapped.membership],
    requestedCompanyId: "company-a",
    requiredRoles: ["company_admin"]
  });
  assert.equal(allowed.ok, true);
  const denied = resolveCompanyAccess({
    userId: "owner-a",
    memberships: [mapped.membership],
    requestedCompanyId: "company-a",
    requiredRoles: ["platform_admin"]
  });
  assert.deepEqual(denied, { ok: false, reason: "role_forbidden" });
});

test("missing trusted owner-to-company mapping fails closed before authorization", () => {
  const result = resolveLegacyOwnerCompanyMappings({
    legacyAdminUsers: legacyRows,
    ownerCompanyMappings: mappings.filter((row) => row.legacy_owner_user_id !== "owner-a")
  });
  assert.deepEqual(result, { ok: false, reason: "company_mapping_missing" });
});
