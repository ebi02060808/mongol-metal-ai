/**
 * Pure validation for the synthetic company → membership/staff → order/finance graph.
 * Contract-test helper only: no database access, writes, or runtime authorization.
 */
export function validateCompanyDataGraph({ companies, memberships, orders, financeEntries = [] }) {
  if (![companies, memberships, orders, financeEntries].every(Array.isArray)) {
    return { ok: false, reason: "invalid_graph_input" };
  }
  const uniqueIds = (rows, label) => {
    const ids = rows.map((row) => row?.id);
    if (ids.some((id) => typeof id !== "string" || !id.trim())) return { ok: false, reason: `${label}_missing_id` };
    if (new Set(ids).size !== ids.length) return { ok: false, reason: `${label}_duplicate_id` };
    return { ok: true };
  };
  for (const [rows, label] of [[companies,"company"],[memberships,"membership"],[orders,"order"],[financeEntries,"finance_entry"]]) {
    const check = uniqueIds(rows,label);
    if (!check.ok) return check;
  }
  const companyIds = new Set(companies.map(x=>x.id));
  const memberById = new Map(memberships.map(x=>[x.id,x]));
  const orderById = new Map(orders.map(x=>[x.id,x]));
  const membershipPairs = new Set();
  for (const m of memberships) {
    if (!companyIds.has(m.company_id)) return {ok:false,reason:"membership_company_missing"};
    if (typeof m.user_id !== "string" || !m.user_id.trim()) return {ok:false,reason:"membership_user_missing"};
    const membershipPair = JSON.stringify([m.company_id,m.user_id.trim()]);
    if (membershipPairs.has(membershipPair)) return {ok:false,reason:"duplicate_company_membership"};
    membershipPairs.add(membershipPair);
    if (!["active","suspended","invited"].includes(m.status)) return {ok:false,reason:"membership_status_invalid"};
  }
  for (const o of orders) {
    if (!companyIds.has(o.company_id)) return {ok:false,reason:"order_company_missing"};
    const creator=memberById.get(o.created_by_membership_id);
    if (!creator) return {ok:false,reason:"order_creator_membership_missing"};
    if (creator.company_id!==o.company_id) return {ok:false,reason:"cross_company_order_creator"};
    if (creator.status!=="active") return {ok:false,reason:"order_creator_membership_inactive"};
  }
  for (const entry of financeEntries) {
    if (!companyIds.has(entry.company_id)) return {ok:false,reason:"finance_company_missing"};
    const actor=memberById.get(entry.actor_membership_id);
    if (!actor) return {ok:false,reason:"finance_actor_membership_missing"};
    if (actor.company_id!==entry.company_id) return {ok:false,reason:"cross_company_finance_actor"};
    if (actor.status!=="active") return {ok:false,reason:"finance_actor_membership_inactive"};
    if (entry.order_id!=null) {
      const parent=orderById.get(entry.order_id);
      if (!parent) return {ok:false,reason:"finance_parent_order_missing"};
      if (parent.company_id!==entry.company_id) return {ok:false,reason:"cross_company_finance_parent_order"};
    }
    if (!["finance.create","finance.receive_payment"].includes(entry.required_capability)) return {ok:false,reason:"finance_capability_invalid"};
    if (!Array.isArray(actor.capabilities) || !actor.capabilities.includes(entry.required_capability)) return {ok:false,reason:"finance_capability_forbidden"};
    if (typeof entry.amount!=="number" || !Number.isFinite(entry.amount) || entry.amount<=0) return {ok:false,reason:"finance_amount_invalid"};
    if (!["income","expense"].includes(entry.entry_type)) return {ok:false,reason:"finance_entry_type_invalid"};
  }
  return {ok:true,counts:{companies:companies.length,memberships:memberships.length,orders:orders.length,financeEntries:financeEntries.length}};
}
