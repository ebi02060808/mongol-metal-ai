import { resolveCompanyAccess } from "./company-access.js";

function getBearerToken(req) {
  const value = req?.headers?.authorization ?? req?.headers?.Authorization;
  if (typeof value !== "string") return null;
  const match = value.match(/^Bearer\s+([^\s]+)$/i);
  return match?.[1] || null;
}

function getRequestedCompanyId(req) {
  const values = [
    req?.headers?.["x-company-id"],
    req?.body?.company_id,
    req?.query?.company_id
  ].filter((value) => value !== undefined && value !== null && value !== "");
  if (values.some((value) => typeof value !== "string" || !value.trim())) {
    return { error: "invalid_company_selection" };
  }
  const unique = [...new Set(values)];
  if (unique.length > 1) return { error: "conflicting_company_selection" };
  return { value: unique[0] || null };
}

/**
 * Server-only company authorization context.
 *
 * IMPORTANT:
 * - Call only from server API handlers with a server-side Supabase client.
 * - The company_members and companies tables are proposed schema objects and
 *   are not present in production yet. This helper is intentionally dormant
 *   until the schema is separately approved and deployed in an isolated test DB.
 * - Never pass client-supplied membership, role, or permission data here.
 */
export async function createCompanyAccessContext({
  req,
  supabase,
  requiredRoles = [],
  requiredCapabilities = []
}) {
  if (!supabase?.auth?.getUser || !supabase?.from) {
    return { ok: false, status: 500, reason: "server_configuration_error" };
  }

  const token = getBearerToken(req);
  if (!token) return { ok: false, status: 401, reason: "missing_or_invalid_bearer_token" };

  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user?.id) {
    return { ok: false, status: 401, reason: "invalid_or_expired_session" };
  }

  const requested = getRequestedCompanyId(req);
  if (requested.error) return { ok: false, status: 400, reason: requested.error };

  const { data: membershipRows, error: membershipError } = await supabase
    .from("company_members")
    .select("company_id,user_id,role,status,permissions")
    .eq("user_id", user.id);

  if (membershipError || !Array.isArray(membershipRows)) {
    return { ok: false, status: 503, reason: "membership_lookup_failed" };
  }

  const activeRows = membershipRows.filter((row) =>
    row?.user_id === user.id &&
    row?.status === "active" &&
    typeof row?.company_id === "string" &&
    row.company_id.length > 0
  );

  const companyIds = [...new Set(activeRows.map((row) => row.company_id))];
  if (companyIds.length === 0) {
    return { ok: false, status: 403, reason: "no_active_membership" };
  }

  const { data: companyRows, error: companyError } = await supabase
    .from("companies")
    .select("id,status")
    .in("id", companyIds);

  if (companyError || !Array.isArray(companyRows)) {
    return { ok: false, status: 503, reason: "company_status_lookup_failed" };
  }

  const activeCompanyIds = new Set(
    companyRows.filter((company) => company?.status === "active").map((company) => company.id)
  );
  const memberships = activeRows
    .filter((row) => activeCompanyIds.has(row.company_id))
    .map((row) => ({
      user_id: row.user_id,
      company_id: row.company_id,
      role: row.role,
      status: row.status,
      capabilities: row.permissions
    }));

  const decision = resolveCompanyAccess({
    userId: user.id,
    memberships,
    requestedCompanyId: requested.value,
    requiredRoles,
    requiredCapabilities
  });

  if (!decision.ok) {
    const statusByReason = {
      no_active_membership: 403,
      company_access_denied: 403,
      company_selection_required: 400,
      duplicate_membership: 409,
      invalid_company_selection: 400,
      role_forbidden: 403,
      capability_forbidden: 403
    };
    return {
      ok: false,
      status: statusByReason[decision.reason] || 403,
      reason: decision.reason
    };
  }

  return {
    ok: true,
    userId: user.id,
    companyId: decision.companyId,
    role: decision.role
  };
}
