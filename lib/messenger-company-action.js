import { resolveCompanyAccess } from "./company-access.js";

/**
 * Pure contract for company-scoped Messenger actions.
 * Caller must authenticate the user and load memberships/Page connection
 * from trusted server-side storage before calling this helper.
 */
const ACTION_CAPABILITIES = Object.freeze({
  read_conversation: "messenger_read",
  create_order: "orders_create",
  attach_order_photo: "orders_update"
});

export function authorizeMessengerCompanyAction({
  userId,
  memberships,
  companyId,
  pageConnection,
  action
}) {
  const capability = ACTION_CAPABILITIES[action];
  if (!capability) return { ok: false, reason: "unsupported_action" };
  if (!pageConnection || typeof pageConnection !== "object") {
    return { ok: false, reason: "page_connection_missing" };
  }
  if (pageConnection.company_id !== companyId) {
    return { ok: false, reason: "page_connection_company_mismatch" };
  }
  if (pageConnection.status !== "active") {
    return { ok: false, reason: "page_connection_inactive" };
  }

  const access = resolveCompanyAccess({
    userId,
    memberships,
    requestedCompanyId: companyId,
    requiredCapabilities: [capability]
  });
  if (!access.ok) return access;

  return {
    ok: true,
    companyId: access.companyId,
    userId: access.userId,
    role: access.role,
    pageConnectionId: pageConnection.id,
    action
  };
}
