/**
 * Pure decision helper for tenant-scoped Messenger event receipt handling.
 * The caller must supply a Page connection resolved from trusted server data.
 * This helper does not read/write a database and is not a concurrency lock.
 */

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

export function decideMessengerEventReceipt({ event, pageConnection, eventReceipts }) {
  if (!event || typeof event !== "object" || !pageConnection || typeof pageConnection !== "object" ||
      !Array.isArray(eventReceipts)) {
    return { ok: false, reason: "invalid_input" };
  }

  const { companyId, connectionId, pageId, status, companyStatus } = pageConnection;
  if (!nonEmpty(companyId) || !nonEmpty(connectionId) || !nonEmpty(pageId)) {
    return { ok: false, reason: "invalid_page_connection" };
  }
  if (status !== "active" || companyStatus !== "active") {
    return { ok: false, reason: "page_connection_or_company_inactive" };
  }
  if (event.pageId !== pageId || event.recipientId !== pageId) {
    return { ok: false, reason: "event_page_mismatch" };
  }
  if (!nonEmpty(event.idempotencyKey)) {
    return { ok: false, reason: "stable_event_key_required" };
  }

  const matches = eventReceipts.filter(receipt =>
    receipt &&
    receipt.company_id === companyId &&
    receipt.page_connection_id === connectionId &&
    receipt.provider_event_key === event.idempotencyKey
  );

  if (matches.length > 1) {
    return { ok: false, reason: "duplicate_receipt_records" };
  }
  if (matches.length === 1) {
    return {
      ok: true,
      shouldProcess: false,
      reason: "already_received",
      receiptId: nonEmpty(matches[0].id) ? matches[0].id : null
    };
  }

  return {
    ok: true,
    shouldProcess: true,
    reason: "new_event",
    companyId,
    connectionId,
    pageId,
    providerEventKey: event.idempotencyKey
  };
}
