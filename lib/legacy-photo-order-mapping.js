/**
 * Pure resolver for the legacy Messenger photo association.
 *
 * The current schema has no company_id on orders, sessions, or photos.
 * Callers must pass only orders already authorized and scoped to one legacy
 * owner. This helper prevents ambiguous order-number joins; it is not tenant
 * isolation and must not replace database-side company scoping.
 */
export function resolveLegacyPhotoOrderMapping({ visibleOrders, sessions, photoSessionIds }) {
  if (![visibleOrders, sessions, photoSessionIds].every(Array.isArray)) {
    return { ok: false, reason: "invalid_photo_mapping_input" };
  }

  const ordersByNumber = new Map();
  for (const order of visibleOrders) {
    if (!order || (typeof order.id !== "number" && typeof order.id !== "string") ||
        !String(order.id).trim()) {
      return { ok: false, reason: "visible_order_id_invalid" };
    }
    const orderNumber = String(order.messenger_order_number || "").trim();
    if (!orderNumber) continue;
    if (ordersByNumber.has(orderNumber)) {
      return { ok: false, reason: "duplicate_visible_order_number" };
    }
    ordersByNumber.set(orderNumber, order.id);
  }

  const sessionByNumber = new Map();
  const sessionIds = new Set();
  for (const session of sessions) {
    if (!session || (typeof session.order_id !== "number" && typeof session.order_id !== "string") ||
        !String(session.order_id).trim()) {
      return { ok: false, reason: "session_id_invalid" };
    }
    const sessionId = String(session.order_id);
    if (sessionIds.has(sessionId)) return { ok: false, reason: "duplicate_session_id" };
    sessionIds.add(sessionId);

    const orderNumber = String(session.order_number || "").trim();
    if (!orderNumber || !ordersByNumber.has(orderNumber)) continue;
    if (sessionByNumber.has(orderNumber)) {
      return { ok: false, reason: "ambiguous_order_number_session" };
    }
    sessionByNumber.set(orderNumber, sessionId);
  }

  const orderIdBySessionId = new Map();
  for (const [orderNumber, sessionId] of sessionByNumber) {
    orderIdBySessionId.set(sessionId, ordersByNumber.get(orderNumber));
  }

  const photoOrderIds = new Set();
  for (const rawSessionId of photoSessionIds) {
    if (rawSessionId == null) continue;
    const orderId = orderIdBySessionId.get(String(rawSessionId));
    if (orderId != null) photoOrderIds.add(orderId);
  }

  return { ok: true, photoOrderIds: [...photoOrderIds] };
}
