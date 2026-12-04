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

  const rows = Array.isArray(photoRows) ? photoRows : [];
  const mapping = resolveLegacyPhotoOrderMapping({
    visibleOrders: [order],
    sessions,
    photoSessionIds: rows.map(photo => photo?.order_id)
  });
  if (!mapping.ok) return { ...mapping, photos: [] };

  const mappedOrderIds = new Set(mapping.photoOrderIds.map(String));
  const matchingSessionIds = new Set(
    (sessions || [])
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
  return resolveLegacyPhotoOrderMapping({
    visibleOrders,
    sessions,
    photoSessionIds: (Array.isArray(photos) ? photos : []).map(photo => photo?.order_id)
  });
}
