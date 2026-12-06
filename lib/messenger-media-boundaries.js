import { resolveMessengerTenantRecords } from "./messenger-tenant-record-resolver.js";

function denied(reason) { return { ok: false, reason }; }
function validMember(member, companyId) {
  return member && member.status === "active" && member.company_id === companyId &&
    ["admin", "employee"].includes(member.role);
}
function hasOrderPermission(member, order) {
  return member.role === "admin" || member.can_view_all_orders === true ||
    order.assigned_to === member.user_id;
}
function validConnection(connection) {
  return connection && connection.status === "active" &&
    typeof connection.company_id === "string" && connection.company_id &&
    typeof connection.id === "string" && connection.id &&
    typeof connection.page_id === "string" && connection.page_id;
}

/**
 * Mockable read boundary for private Messenger photos. The repository callback
 * must apply every equality filter supplied in scope before returning rows.
 * This module never queries Supabase or signs a URL itself.
 */
export async function runMessengerPhotoReadBoundary({
  member, connection, orderId, loadRows, createSignedUrl
} = {}) {
  if (!validConnection(connection) || !validMember(member, connection.company_id)) {
    return denied("unauthorized_tenant_or_page");
  }
  if (typeof loadRows !== "function" || typeof createSignedUrl !== "function" || !orderId) {
    return denied("invalid_photo_read_dependencies");
  }
  const scope = {
    company_id: connection.company_id,
    page_connection_id: connection.id,
    page_id: connection.page_id,
    order_id: String(orderId)
  };
  let rows;
  try { rows = await loadRows(scope); }
  catch { return denied("photo_records_unavailable"); }
  if (!rows || !Array.isArray(rows.orders) || !Array.isArray(rows.sessions) || !Array.isArray(rows.photos)) {
    return denied("invalid_photo_records");
  }
  const resolved = resolveMessengerTenantRecords({
    verifiedConnection: connection, orders: rows.orders, sessions: rows.sessions, photos: rows.photos
  });
  if (!resolved.ok) return denied(resolved.reason);
  const order = resolved.orders.find(row => String(row.id) === String(orderId));
  if (!order) return denied("order_not_found_in_tenant");
  if (!hasOrderPermission(member, order)) return denied("order_access_denied");
  const photos = resolved.photos.filter(photo => String(photo.order_id) === String(orderId));
  const signed = [];
  for (const photo of photos) {
    let url;
    try { url = await createSignedUrl(photo.storage_path, photo); }
    catch { return denied("photo_signing_failed"); }
    if (typeof url !== "string" || !url) return denied("photo_signing_failed");
    signed.push({ id: photo.id, url, created_at: photo.created_at ?? null });
  }
  return { ok: true, photos: signed };
}

/**
 * Mockable quote-PDF delivery boundary. It requires a database-returned PDF
 * metadata row and a matching session from the exact active Page connection.
 * No sender ID, phone, order number, storage path, or token is trusted from the
 * caller. All provider/storage operations are injected.
 */
export async function runQuotePdfDeliveryBoundary({
  member, connection, orderId, loadDeliveryRecords, downloadPdf, resolvePageCredential, sendPdf
} = {}) {
  if (!validConnection(connection) || !validMember(member, connection.company_id)) {
    return denied("unauthorized_tenant_or_page");
  }
  if (typeof loadDeliveryRecords !== "function" || typeof downloadPdf !== "function" ||
      typeof resolvePageCredential !== "function" || typeof sendPdf !== "function" || !orderId) {
    return denied("invalid_pdf_delivery_dependencies");
  }
  if (typeof connection.credential_secret_ref !== "string" || !connection.credential_secret_ref.trim()) {
    return denied("page_credential_unavailable");
  }
  const scope = {
    company_id: connection.company_id,
    page_connection_id: connection.id,
    page_id: connection.page_id,
    order_id: String(orderId)
  };
  let records;
  try { records = await loadDeliveryRecords(scope); }
  catch { return denied("pdf_delivery_records_unavailable"); }
  if (!records || !Array.isArray(records.orders) || !Array.isArray(records.sessions) ||
      !Array.isArray(records.photos) || !Array.isArray(records.quotePdfs)) {
    return denied("invalid_pdf_delivery_records");
  }
  const resolved = resolveMessengerTenantRecords({
    verifiedConnection: connection, orders: records.orders,
    sessions: records.sessions, photos: records.photos
  });
  if (!resolved.ok) return denied(resolved.reason);
  const order = resolved.orders.find(row => String(row.id) === String(orderId));
  if (!order) return denied("order_not_found_in_tenant");
  if (!hasOrderPermission(member, order)) return denied("order_access_denied");
  const metadata = records.quotePdfs.filter(row =>
    row && row.company_id === connection.company_id &&
    row.page_connection_id === connection.id &&
    String(row.order_id) === String(orderId)
  );
  if (metadata.length !== 1) return denied("quote_pdf_metadata_missing_or_ambiguous");
  const storagePath = metadata[0].storage_path;
  const expectedPrefix = connection.company_id + "/orders/" + orderId + "/";
  if (typeof storagePath !== "string" || !storagePath.startsWith(expectedPrefix) ||
      storagePath.startsWith("/") ||
      storagePath.split("/").some(segment => !segment || segment === "." || segment === "..")) {
    return denied("quote_pdf_storage_path_invalid");
  }
  const recipients = resolved.sessions.filter(session =>
    String(session.order_id) === String(orderId) &&
    typeof session.sender_id === "string" && session.sender_id
  );
  const senderIds = [...new Set(recipients.map(session => session.sender_id))];
  if (senderIds.length !== 1) return denied("messenger_recipient_missing_or_ambiguous");
  let credential;
  try { credential = await resolvePageCredential(connection.credential_secret_ref); }
  catch { return denied("page_credential_unavailable"); }
  if (typeof credential !== "string" || !credential.trim()) return denied("page_credential_unavailable");
  let pdf;
  try { pdf = await downloadPdf(metadata[0].storage_path, metadata[0]); }
  catch { return denied("quote_pdf_download_failed"); }
  if (!pdf) return denied("quote_pdf_download_failed");
  try {
    await sendPdf({ senderId: senderIds[0], pdf, pageAccessToken: credential,
      companyId: connection.company_id, pageConnectionId: connection.id });
  } catch { return denied("quote_pdf_send_failed"); }
  return { ok: true, sent: true };
}