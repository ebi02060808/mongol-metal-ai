/**
 * Normalize positive PostgreSQL bigint IDs without lossy JavaScript Number casts.
 * Returns a canonical decimal string, or null for invalid/out-of-range input.
 */
export function normalizePositiveBigintId(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "number" && !Number.isSafeInteger(value)) return null;
  const raw = String(value);
  if (!/^\d{1,19}$/.test(raw)) return null;

  try {
    const parsed = BigInt(raw);
    if (parsed <= 0n || parsed > 9223372036854775807n) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
