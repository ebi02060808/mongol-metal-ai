import { resolveLegacyPhotoOrderMapping } from "./legacy-photo-order-mapping.js";

/**
 * Signs only database-returned photo rows that resolve to the requested,
 * already-authorized legacy order. The caller must perform auth, owner scope,
 * and employee visibility checks before calling this function.
 */
export async function signAuthorizedLegacyOrderPhotos({
  order,
  sessions,
  photoRows,
  createSignedUrl
} = {}) {
  if (typeof createSignedUrl !== "function") {
    return { ok: false, reason: "signed_url_callback_required", photos: [] };
  }

  const expectedSenderId = typeof order?.messenger_sender_id === "string"
    ? order.messenger_sender_id.trim()
    : "";
  if (!expectedSenderId) {
    return { ok: false, reason: "legacy_photo_sender_identity_missing", photos: [] };
  }

  const rows = (Array.isArray(photoRows) ? photoRows : []).filter(photo =>
    photo && photo.sender_id === expectedSenderId
  );
  const senderScopedSessions = (Array.isArray(sessions) ? sessions : []).filter(session =>
    session && session.sender_id === expectedSenderId
  );
  const mapping = resolveLegacyPhotoOrderMapping({
    visibleOrders: [order],
    sessions: senderScopedSessions,
    photoSessionIds: rows.map(photo => photo?.order_id)
  });
  if (!mapping.ok) return { ...mapping, photos: [] };

  const mappedOrderIds = new Set(mapping.photoOrderIds.map(String));
  const matchingSessionIds = new Set(
    senderScopedSessions
      .filter(session =>
        String(session.order_number || "").trim() ===
        String(order.messenger_order_number || "").trim()
      )
      .map(session => String(session.order_id))
  );
  const authorizedRows = mappedOrderIds.has(String(order.id))
    ? rows.filter(photo =>
        photo &&
        photo.id != null &&
        typeof photo.file_path === "string" &&
        photo.file_path.trim().length > 0 &&
        matchingSessionIds.has(String(photo.order_id))
      )
    : [];

  const photos = [];
  for (const photo of authorizedRows) {
    const { data, error } = await createSignedUrl(photo.file_path);
    if (!error && data?.signedUrl) {
      photos.push({
        id: photo.id,
        url: data.signedUrl,
        created_at: photo.created_at
      });
    }
  }

  return { ok: true, photos };
}

/** Resolve batch photo indicators for already-authorized visible orders only. */
export function resolveAuthorizedLegacyPhotoStatuses({ visibleOrders, sessions, photos } = {}) {
  if (!Array.isArray(visibleOrders) || !Array.isArray(sessions) || !Array.isArray(photos)) {
    return resolveLegacyPhotoOrderMapping({ visibleOrders, sessions, photoSessionIds: [] });
  }

  const senderScopedSessions = sessions.filter(session =>
    session && visibleOrders.some(order =>
      order &&
      typeof order.messenger_sender_id === "string" &&
      order.messenger_sender_id.trim() &&
      String(order.messenger_order_number || "").trim() === String(session.order_number || "").trim() &&
      session.sender_id === order.messenger_sender_id
    )
  );
  const senderBySessionId = new Map(senderScopedSessions.map(session => [
    String(session.order_id),
    session.sender_id
  ]));
  const senderScopedPhotoIds = photos
    .filter(photo => photo && senderBySessionId.get(String(photo.order_id)) === photo.sender_id)
    .map(photo => photo.order_id);

  return resolveLegacyPhotoOrderMapping({
    visibleOrders,
    sessions: senderScopedSessions,
    photoSessionIds: senderScopedPhotoIds
  });
}

/**
 * Resolve the authenticated legacy member's owner scope.
 * The route must still fetch the member with user_id = authenticated user ID.
 */
export function resolveLegacyPhotoMemberAccess({ userId, member } = {}) {
  if (typeof userId !== "string" || !userId.trim() || !member ||
      member.user_id !== userId ||
      !["admin", "employee"].includes(member.role)) {
    return { ok: false, reason: "legacy_photo_member_not_authorized" };
  }

  return {
    ok: true,
    ownerUserId: member.owner_user_id || userId,
    role: member.role,
    canViewAllOrders: member.can_view_all_orders === true
  };
}

/** Enforce the legacy employee assignment rule after owner-scoped order lookup. */
export function resolveLegacyPhotoOrderAccess({ userId, memberAccess, order } = {}) {
  if (typeof userId !== "string" || !userId.trim() || memberAccess?.ok !== true ||
      !order || order.id == null) {
    return { ok: false, reason: "legacy_photo_order_not_authorized" };
  }

  if (memberAccess.role === "employee" &&
      memberAccess.canViewAllOrders !== true &&
      order.assigned_to !== userId) {
    return { ok: false, reason: "legacy_photo_order_not_assigned" };
  }

  return { ok: true };
}
