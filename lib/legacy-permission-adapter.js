/**
 * Read-only compatibility adapter for legacy admin_users rows.
 *
 * This function performs no database access and must only receive a row
 * fetched by the server after Supabase Auth has identified the caller.
 * companyId must come from a trusted migration/lookup mapping, never request input.
 */

const LEGACY_PERMISSION_MAP = Object.freeze({
  can_view_all_orders: "orders.read_all",
  can_create_orders: "orders.create",
  can_edit_orders: "orders.update",
  can_confirm_orders: "orders.confirm",
  can_receive_payments: "finance.receive_payment",
  can_close_orders: "orders.close",
  can_update_production_status: "production.update",
  can_update_installation_status: "assembly.update",
  can_update_site_installation_status: "installation.update"
});

export function mapLegacyAdminUserToCompanyMembership({
  authenticatedUserId,
  legacyAdminUser,
  companyId
}) {
  if (typeof authenticatedUserId !== "string" || !authenticatedUserId.trim()) {
    return { ok: false, reason: "unauthenticated" };
  }
  if (!legacyAdminUser || legacyAdminUser.user_id !== authenticatedUserId) {
    return { ok: false, reason: "legacy_member_not_owned_by_authenticated_user" };
  }
  if (typeof companyId !== "string" || !companyId.trim()) {
    return { ok: false, reason: "trusted_company_mapping_required" };
  }

  const legacyRole = legacyAdminUser.role;
  if (legacyRole !== "admin" && legacyRole !== "employee") {
    return { ok: false, reason: "unsupported_legacy_role" };
  }

  const capabilities = Object.entries(LEGACY_PERMISSION_MAP)
    .filter(([legacyField]) => legacyAdminUser[legacyField] === true)
    .map(([, capability]) => capability);

  return {
    ok: true,
    membership: {
      user_id: authenticatedUserId,
      company_id: companyId,
      role: legacyRole === "admin" ? "company_admin" : "employee",
      status: "active",
      capabilities,
      legacy_source: "admin_users"
    }
  };
}

export const LEGACY_PERMISSION_CAPABILITY_MAP = LEGACY_PERMISSION_MAP;
