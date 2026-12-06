/**
 * Pure read-side tenant filter for future Messenger order/photo/PDF handlers.
 *
 * verifiedConnection must come from a trusted server-side lookup after Meta
 * webhook signature verification (or authenticated admin context). This
 * function does not authenticate, query the database, or authorize callers.
 * Legacy rows without explicit company_id/page_connection_id are excluded.
 */
export function resolveMessengerTenantRecords({
  verifiedConnection,
  orders,
  sessions,
  photos
} = {}) {
  if (!verifiedConnection ||
      typeof verifiedConnection.company_id !== "string" ||
      !verifiedConnection.company_id.trim() ||
      typeof verifiedConnection.id !== "string" ||
      !verifiedConnection.id.trim() ||
      typeof verifiedConnection.page_id !== "string" ||
      !verifiedConnection.page_id.trim() ||
      verifiedConnection.status !== "active" ||
      !Array.isArray(orders) ||
      !Array.isArray(sessions) ||
      !Array.isArray(photos)) {
    return { ok: false, reason: "invalid_verified_tenant_input", orders: [], sessions: [], photos: [] };
  }

  const companyId = verifiedConnection.company_id;
  const connectionId = verifiedConnection.id;
  const tenantOrders = orders.filter(row =>
    row && row.company_id === companyId && row.id != null
  );
  const orderIds = new Set(tenantOrders.map(row => String(row.id)));
  if (orderIds.size !== tenantOrders.length) {
    return { ok: false, reason: "duplicate_tenant_order_id", orders: [], sessions: [], photos: [] };
  }

  const tenantSessions = sessions.filter(row =>
    row &&
    row.company_id === companyId &&
    row.page_connection_id === connectionId &&
    row.page_id === verifiedConnection.page_id &&
    row.id != null &&
    (row.order_id == null || orderIds.has(String(row.order_id)))
  );
  const sessionIds = new Set(tenantSessions.map(row => String(row.id)));
  if (sessionIds.size !== tenantSessions.length) {
    return { ok: false, reason: "duplicate_tenant_session_id", orders: [], sessions: [], photos: [] };
  }

  const tenantPhotos = photos.filter(row =>
    row &&
    row.company_id === companyId &&
    row.session_id != null &&
    sessionIds.has(String(row.session_id)) &&
    row.order_id != null &&
    orderIds.has(String(row.order_id))
  ).filter(row => {
    const session = tenantSessions.find(item => String(item.id) === String(row.session_id));
    const prefix = `${companyId}/orders/${row.order_id}/`;
    const path = row.storage_path;
    if (typeof path !== "string" || !path.startsWith(prefix) || path.startsWith("/")) return false;
    const relative = path.slice(prefix.length);
    const segments = relative.split("/");
    if (!relative || segments.some(segment => !segment || segment === "." || segment === "..")) return false;
    return session && session.order_id != null &&
      String(session.order_id) === String(row.order_id);
  });

  return {
    ok: true,
    companyId,
    pageConnectionId: connectionId,
    orders: tenantOrders,
    sessions: tenantSessions,
    photos: tenantPhotos
  };
}
