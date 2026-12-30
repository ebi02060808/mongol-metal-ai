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
