/**
 * Pure validation for the synthetic company → membership/staff → order graph.
 *
 * This is a contract-test helper only. It performs no database access and
 * must not be treated as a substitute for foreign keys, RLS, or API checks.
 */
export function validateCompanyDataGraph({ companies, memberships, orders }) {
  if (![companies, memberships, orders].every(Array.isArray)) {
    return { ok: false, reason: "invalid_graph_input" };
  }

  const uniqueIds = (rows, label) => {
    const ids = rows.map((row) => row?.id);
    if (ids.some((id) => typeof id !== "string" || !id.trim())) {
      return { ok: false, reason: `${label}_missing_id` };
    }
    if (new Set(ids).size !== ids.length) {
      return { ok: false, reason: `${label}_duplicate_id` };
    }
    return { ok: true };
  };

  for (const [rows, label] of [
    [companies, "company"],
    [memberships, "membership"],
    [orders, "order"]
  ]) {
    const check = uniqueIds(rows, label);
    if (!check.ok) return check;
  }

  const companyIds = new Set(companies.map((row) => row.id));
  const membershipById = new Map(memberships.map((row) => [row.id, row]));

  for (const member of memberships) {
    if (!companyIds.has(member.company_id)) {
      return { ok: false, reason: "membership_company_missing" };
    }
    if (typeof member.user_id !== "string" || !member.user_id.trim()) {
      return { ok: false, reason: "membership_user_missing" };
    }
    if (!["active", "suspended", "invited"].includes(member.status)) {
      return { ok: false, reason: "membership_status_invalid" };
    }
  }

  for (const order of orders) {
    if (!companyIds.has(order.company_id)) {
      return { ok: false, reason: "order_company_missing" };
    }
    const creator = membershipById.get(order.created_by_membership_id);
    if (!creator) {
      return { ok: false, reason: "order_creator_membership_missing" };
    }
    if (creator.company_id !== order.company_id) {
      return { ok: false, reason: "cross_company_order_creator" };
    }
    if (creator.status !== "active") {
      return { ok: false, reason: "order_creator_membership_inactive" };
    }
  }

  return {
    ok: true,
    counts: {
      companies: companies.length,
      memberships: memberships.length,
      orders: orders.length
    }
  };
}
