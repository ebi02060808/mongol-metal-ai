import test from "node:test";
import assert from "node:assert/strict";
import {
  mapLegacyAdminUserToCompanyMembership,
  LEGACY_PERMISSION_CAPABILITY_MAP
} from "../lib/legacy-permission-adapter.js";

const base = {
  user_id: "user-a",
  role: "employee",
  can_view_all_orders: false,
  can_create_orders: false,
  can_edit_orders: false,
  can_confirm_orders: false,
  can_receive_payments: false,
  can_close_orders: false,
  can_update_production_status: false,
  can_update_installation_status: false,
  can_update_site_installation_status: false
};

test("maps only boolean true legacy permissions to canonical capabilities", () => {
  const result = mapLegacyAdminUserToCompanyMembership({
    authenticatedUserId: "user-a",
    legacyAdminUser: {
      ...base,
      can_create_orders: true,
      can_receive_payments: true,
      can_update_production_status: 1
    },
    companyId: "company-a"
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.membership.capabilities, [
    "orders.create",
    "finance.receive_payment"
  ]);
  assert.equal(result.membership.role, "employee");
});

test("maps legacy admin to company_admin, never platform admin", () => {
  const result = mapLegacyAdminUserToCompanyMembership({
    authenticatedUserId: "user-a",
    legacyAdminUser: { ...base, role: "admin" },
    companyId: "company-a"
  });
  assert.equal(result.ok, true);
  assert.equal(result.membership.role, "company_admin");
  assert.equal(result.membership.capabilities.length, 0);
  assert.notEqual(result.membership.role, "platform_admin");
});

test("maps every legacy boolean to its canonical capability", () => {
  const row = { ...base };
  for (const field of Object.keys(LEGACY_PERMISSION_CAPABILITY_MAP)) row[field] = true;
  const result = mapLegacyAdminUserToCompanyMembership({
    authenticatedUserId: "user-a",
    legacyAdminUser: row,
    companyId: "company-a"
  });
  assert.deepEqual(
    new Set(result.membership.capabilities),
    new Set(Object.values(LEGACY_PERMISSION_CAPABILITY_MAP))
  );
});

test("does not trust a legacy row belonging to a different authenticated user", () => {
  const result = mapLegacyAdminUserToCompanyMembership({
    authenticatedUserId: "user-a",
    legacyAdminUser: { ...base, user_id: "user-b" },
    companyId: "company-a"
  });
  assert.deepEqual(result, {
    ok: false,
    reason: "legacy_member_not_owned_by_authenticated_user"
  });
});

test("requires a trusted company mapping; never derives company from request data", () => {
  const result = mapLegacyAdminUserToCompanyMembership({
    authenticatedUserId: "user-a",
    legacyAdminUser: base,
    companyId: null
  });
  assert.deepEqual(result, {
    ok: false,
    reason: "trusted_company_mapping_required"
  });
});

test("rejects unknown legacy roles", () => {
  const result = mapLegacyAdminUserToCompanyMembership({
    authenticatedUserId: "user-a",
    legacyAdminUser: { ...base, role: "platform_admin" },
    companyId: "company-a"
  });
  assert.deepEqual(result, { ok: false, reason: "unsupported_legacy_role" });
});

test("fails closed for missing or malformed permission values", () => {
  const result = mapLegacyAdminUserToCompanyMembership({
    authenticatedUserId: "user-a",
    legacyAdminUser: {
      user_id: "user-a",
      role: "employee",
      can_create_orders: "true",
      can_receive_payments: 1
    },
    companyId: "company-a"
  });
  assert.deepEqual(result.membership.capabilities, []);
});
