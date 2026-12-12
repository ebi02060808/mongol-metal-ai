/**
 * Builds the immutable, tenant- and Page-scoped identity for a future
 * Messenger order reservation. This is a contract helper only: it does not
 * reserve a row, enforce uniqueness, or make the legacy webhook idempotent.
 */
export function buildMessengerOrderReservationKey({
  companyId,
  pageConnectionId,
  draftId
} = {}) {
  const parts = { companyId, pageConnectionId, draftId };
  for (const [name, value] of Object.entries(parts)) {
    if (typeof value !== "string" || value.length === 0 || value.trim() !== value) {
      throw new TypeError(name + " must be a non-empty, trimmed string");
    }
    if (/[\\u0000-\\u001f\\u007f]/.test(value)) {
      throw new TypeError(name + " must not contain control characters");
    }
  }

  // JSON tuple encoding avoids delimiter-collision ambiguity between IDs.
  return JSON.stringify([companyId, pageConnectionId, draftId]);
}
