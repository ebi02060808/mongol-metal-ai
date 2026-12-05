import { createQPayInvoiceIntent } from "./qpay-invoice-contract.js";

/**
 * Build a QPay invoice request using only a server-verified Supabase Auth user.
 * Never accept actorUserId or ownerUserId from browser JSON.
 */
export function buildAuthenticatedQPayCreateRequest({ authenticatedUserId, body, membership }) {
  if (typeof authenticatedUserId !== "string" || !authenticatedUserId.trim()) {
    return { ok: false, reason: "unauthenticated" };
  }
  if (!membership || membership.user_id !== authenticatedUserId) {
    return { ok: false, reason: "membership_not_found" };
  }
  if (typeof membership.owner_user_id !== "string" || !membership.owner_user_id.trim()) {
    return { ok: false, reason: "invalid_company_membership" };
  }

  const isAdmin = membership.role === "admin";
  const isPaymentEmployee =
    membership.role === "employee" && membership.can_receive_payments === true;

  if (!isAdmin && !isPaymentEmployee) {
    return { ok: false, reason: "payment_permission_denied" };
  }

  const request = createQPayInvoiceIntent({
    requestId: body?.requestId,
    orderId: body?.orderId,
    amountMnt: body?.amountMnt,
    actorUserId: authenticatedUserId
  });

  if (!request.ok) return request;

  return {
    ok: true,
    ownerUserId: membership.owner_user_id,
    actorUserId: authenticatedUserId,
    role: membership.role,
    intent: request.intent
  };
}

/**
 * The only trusted bearer-token parser for the QPay API boundary.
 * Rejects multiple/malformed authorization values rather than guessing.
 */
export function readBearerToken(header) {
  if (typeof header !== "string") return null;
  const match = header.match(/^Bearer ([A-Za-z0-9._~+/-]+=*)$/i);
  return match?.[1] || null;
}
