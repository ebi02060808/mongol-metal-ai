/**
 * Pure company-membership authorization resolver.
 *
 * This module deliberately does not authenticate requests or query Supabase.
 * Call it only with membership rows already fetched server-side after
 * supabase.auth.getUser(token) succeeds. Never pass client-supplied memberships.
 */
export function resolveCompanyAccess({
  userId,
  memberships,
  requestedCompanyId = null,
  requiredRoles = [],
  requiredCapabilities = []
}) {
  if (typeof userId !== "string" || !userId.trim()) {
    return { ok: false, reason: "unauthenticated" };
  }
  if (!Array.isArray(memberships)) {
    return { ok: false, reason: "membership_lookup_invalid" };
  }

  const activeMemberships = memberships.filter((membership) =>
    membership &&
    membership.user_id === userId &&
    typeof membership.company_id === "string" &&
    membership.company_id.length > 0 &&
    typeof membership.role === "string" &&
    membership.status === "active"
  );

  if (requestedCompanyId != null) {
    if (typeof requestedCompanyId !== "string" || !requestedCompanyId.trim()) {
      return { ok: false, reason: "invalid_company_selection" };
    }
    const selected = activeMemberships.filter(
      (membership) => membership.company_id === requestedCompanyId
    );
    if (selected.length === 0) {
      return { ok: false, reason: "company_access_denied" };
    }
    if (selected.length > 1) {
      return { ok: false, reason: "duplicate_membership" };
    }
    return authorizeMembership(selected[0], requiredRoles, requiredCapabilities);
  }

  if (activeMemberships.length === 0) {
    return { ok: false, reason: "no_active_membership" };
  }
  if (activeMemberships.length > 1) {
    return { ok: false, reason: "company_selection_required" };
  }
  return authorizeMembership(activeMemberships[0], requiredRoles, requiredCapabilities);
}

const COMPANY_ROLES = new Set([
  "owner",
  "company_admin",
  "manager",
  "accountant",
  "employee",
  "viewer"
]);

function authorizeMembership(membership, requiredRoles, requiredCapabilities) {
  if (!COMPANY_ROLES.has(membership.role)) {
    return { ok: false, reason: "invalid_company_role" };
  }
  if (!Array.isArray(requiredRoles) || !Array.isArray(requiredCapabilities)) {
    return { ok: false, reason: "invalid_authorization_requirements" };
  }
  if (requiredRoles.length && !requiredRoles.includes(membership.role)) {
    return { ok: false, reason: "role_forbidden" };
  }

  const capabilities = membership.capabilities;
  const hasCapability = (name) => Array.isArray(capabilities)
    ? capabilities.includes(name)
    : Boolean(
        capabilities &&
        typeof capabilities === "object" &&
        Object.hasOwn(capabilities, name) &&
        capabilities[name] === true
      );

  if (!requiredCapabilities.every(hasCapability)) {
    return { ok: false, reason: "capability_forbidden" };
  }

  return {
    ok: true,
    companyId: membership.company_id,
    userId: membership.user_id,
    role: membership.role
  };
}
