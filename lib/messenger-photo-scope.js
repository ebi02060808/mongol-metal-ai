/**
 * Contract helper for the post-migration photo API.
 *
 * This deliberately requires tenant and Page identity on both sessions and
 * photo rows. The current production schema does not provide those columns;
 * do not wire this helper into the live endpoint until the reviewed migration
 * adds and backfills the canonical identity fields.
 */
export function selectTenantScopedPhotoRows({
  ownerUserId,
  pageId,
  sessionIds,
  photoRows
}) {
  if (typeof ownerUserId !== "string" || !ownerUserId.trim()) {
    throw new Error("MISSING_OWNER_USER_ID");
  }
  if (typeof pageId !== "string" || !pageId.trim()) {
    throw new Error("MISSING_PAGE_ID");
  }
  if (!Array.isArray(sessionIds) || sessionIds.length === 0 ||
      sessionIds.some(id => typeof id !== "string" || !id.trim())) {
    throw new Error("INVALID_SESSION_IDS");
  }

  const allowedSessionIds = new Set(sessionIds);
  return (Array.isArray(photoRows) ? photoRows : []).filter(row =>
    row &&
    row.owner_user_id === ownerUserId &&
    row.page_id === pageId &&
    typeof row.session_id === "string" &&
    allowedSessionIds.has(row.session_id)
  );
}

/**
 * Resolve only sessions belonging to the requested company and Facebook Page.
 * Session identity is the canonical session_id, never sender_id or order_number.
 */
export function selectTenantScopedSessions({
  ownerUserId,
  pageId,
  requestedSessionIds,
  sessionRows
}) {
  if (typeof ownerUserId !== "string" || !ownerUserId.trim()) {
    throw new Error("MISSING_OWNER_USER_ID");
  }
  if (typeof pageId !== "string" || !pageId.trim()) {
    throw new Error("MISSING_PAGE_ID");
  }
  if (!Array.isArray(requestedSessionIds) || requestedSessionIds.length === 0 ||
      requestedSessionIds.some(id => typeof id !== "string" || !id.trim())) {
    throw new Error("INVALID_SESSION_IDS");
  }

  const requested = new Set(requestedSessionIds);
  return (Array.isArray(sessionRows) ? sessionRows : []).filter(row =>
    row &&
    row.owner_user_id === ownerUserId &&
    row.page_id === pageId &&
    typeof row.session_id === "string" &&
    requested.has(row.session_id)
  );
}

/**
 * Build photo-status results only from orders, sessions, and photos that all
 * carry the same tenant and Page identity. Order numbers are intentionally
 * not accepted as join keys.
 */
export function buildTenantScopedPhotoStatuses({
  ownerUserId,
  pageId,
  orders,
  sessionRows,
  photoRows
}) {
  if (typeof ownerUserId !== "string" || !ownerUserId.trim()) {
    throw new Error("MISSING_OWNER_USER_ID");
  }
  if (typeof pageId !== "string" || !pageId.trim()) {
    throw new Error("MISSING_PAGE_ID");
  }
  if (!Array.isArray(orders)) throw new Error("INVALID_ORDERS");

  const scopedOrders = orders.filter(order =>
    order &&
    order.owner_user_id === ownerUserId &&
    order.page_id === pageId &&
    (typeof order.id === "string" || (typeof order.id === "number" && Number.isSafeInteger(order.id))) &&
    typeof order.session_id === "string" &&
    order.session_id.trim()
  );

  const sessionIds = [...new Set(scopedOrders.map(order => order.session_id))];
  const scopedSessions = selectTenantScopedSessions({
    ownerUserId,
    pageId,
    requestedSessionIds: sessionIds,
    sessionRows
  });
  const validSessionIds = new Set(scopedSessions.map(session => session.session_id));
  const scopedPhotos = sessionIds.length
    ? selectTenantScopedPhotoRows({ ownerUserId, pageId, sessionIds: [...validSessionIds], photoRows })
    : [];
  const photoCounts = new Map();
  for (const photo of scopedPhotos) {
    photoCounts.set(photo.session_id, (photoCounts.get(photo.session_id) || 0) + 1);
  }

  return scopedOrders
    .filter(order => validSessionIds.has(order.session_id))
    .map(order => ({
      order_id: order.id,
      has_photos: (photoCounts.get(order.session_id) || 0) > 0,
      photo_count: photoCounts.get(order.session_id) || 0
    }));
}
