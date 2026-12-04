/**
 * Resolve a legacy Messenger workflow to exactly one stable draft and one
 * confirmed order. Inputs must be normalized from trusted, read-only joins.
 *
 * This is a pure reconciliation guard, not proof of tenant ownership and not
 * a substitute for database constraints, RLS, or server authorization.
 */
export function resolveLegacyMessengerDraftOrderLink({ legacyRecord, drafts, orders }) {
  if (!legacyRecord || !Array.isArray(drafts) || !Array.isArray(orders)) {
    return { ok: false, reason: "invalid_reconciliation_input" };
  }

  const required = [
    "company_id",
    "page_connection_id",
    "sender_id",
    "legacy_workflow_uuid",
    "legacy_order_number"
  ];
  for (const key of required) {
    if (typeof legacyRecord[key] !== "string" || !legacyRecord[key].trim()) {
      return { ok: false, reason: "required_legacy_evidence_missing" };
    }
  }

  const same = (row, keys) => keys.every((key) =>
    typeof row?.[key] === "string" &&
    row[key].trim() === legacyRecord[key].trim()
  );

  const draftCandidates = drafts.filter((draft) => same(draft, [
    "company_id",
    "page_connection_id",
    "sender_id",
    "legacy_workflow_uuid",
    "legacy_order_number"
  ]));

  if (draftCandidates.length === 0) {
    return { ok: false, reason: "stable_draft_not_found" };
  }
  if (draftCandidates.length > 1) {
    return { ok: false, reason: "ambiguous_stable_draft" };
  }

  const orderCandidates = orders.filter((order) => same(order, [
    "company_id",
    "page_connection_id",
    "sender_id",
    "legacy_order_number"
  ]));

  if (orderCandidates.length === 0) {
    return { ok: false, reason: "confirmed_order_not_found" };
  }
  if (orderCandidates.length > 1) {
    return { ok: false, reason: "ambiguous_confirmed_order" };
  }

  const draft = draftCandidates[0];
  const order = orderCandidates[0];
  if (draft.draft_status !== "confirmed") {
    return { ok: false, reason: "draft_not_confirmed" };
  }
  if ((typeof draft.id !== "string" || !draft.id.trim()) ||
      (typeof order.id !== "number" && typeof order.id !== "string") ||
      !String(order.id).trim()) {
    return { ok: false, reason: "resolved_identifier_invalid" };
  }

  return {
    ok: true,
    link: {
      company_id: legacyRecord.company_id,
      draft_id: draft.id,
      order_id: order.id
    }
  };
}
