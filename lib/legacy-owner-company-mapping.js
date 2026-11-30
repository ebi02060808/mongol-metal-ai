/**
 * Pure resolver for a reviewed legacy owner_user_id → companies.id mapping.
 *
 * Inputs must be server-fetched rows from a controlled reconciliation process.
 * This helper performs no database access and never infers company IDs.
 * Any ambiguous or incomplete owner/company relationship fails closed.
 */

export function resolveLegacyOwnerCompanyMappings({
  legacyAdminUsers,
  ownerCompanyMappings
}) {
  if (!Array.isArray(legacyAdminUsers) || !Array.isArray(ownerCompanyMappings)) {
    return { ok: false, reason: "invalid_reconciliation_input" };
  }

  const ownerIds = [...new Set(
    legacyAdminUsers
      .map((row) => row?.owner_user_id)
      .filter((value) => typeof value === "string" && value.trim())
  )];

  if (legacyAdminUsers.some((row) =>
    !row || typeof row.user_id !== "string" || !row.user_id.trim() ||
    typeof row.owner_user_id !== "string" || !row.owner_user_id.trim()
  )) {
    return { ok: false, reason: "legacy_member_missing_identity_or_owner" };
  }

  const ownerCompanyByLegacyOwner = {};
  const usedCompanyIds = new Set();

  for (const legacyOwnerId of ownerIds) {
    const ownerRows = legacyAdminUsers.filter((row) =>
      row.user_id === legacyOwnerId &&
      row.owner_user_id === legacyOwnerId &&
      row.role === "admin"
    );

    if (ownerRows.length !== 1) {
      return {
        ok: false,
        reason: ownerRows.length === 0
          ? "legacy_owner_admin_missing"
          : "legacy_owner_admin_ambiguous"
      };
    }

    const mappings = ownerCompanyMappings.filter((row) =>
      row?.legacy_owner_user_id === legacyOwnerId
    );

    if (mappings.length !== 1) {
      return {
        ok: false,
        reason: mappings.length === 0
          ? "company_mapping_missing"
          : "company_mapping_ambiguous"
      };
    }

    const companyId = mappings[0]?.company_id;
    if (typeof companyId !== "string" || !companyId.trim()) {
      return { ok: false, reason: "company_mapping_invalid" };
    }
    if (usedCompanyIds.has(companyId)) {
      return { ok: false, reason: "company_mapped_to_multiple_legacy_owners" };
    }

    usedCompanyIds.add(companyId);
    ownerCompanyByLegacyOwner[legacyOwnerId] = companyId;
  }

  return {
    ok: true,
    mappingCount: ownerIds.length,
    ownerCompanyByLegacyOwner
  };
}
