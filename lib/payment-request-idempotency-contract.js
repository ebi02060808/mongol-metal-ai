import { normalizePositiveBigintId } from "./positive-bigint-id.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_CENTS = 10000000000000n;

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function money(value) {
  if (typeof value !== "string" || !/^\d{1,12}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const cents = BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
  if (cents <= 0n || cents > MAX_CENTS) return null;
  return (cents / 100n).toString() + "." + (cents % 100n).toString().padStart(2, "0");
}

/** Pure contract only. A database UNIQUE(actor_user_id, request_id) is still required. */
export function createPaymentRequestIdentity(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, reason: "invalid_input" };
  const actorUserId = typeof input.actorUserId === "string" ? input.actorUserId.trim().toLowerCase() : "";
  const requestId = typeof input.requestId === "string" ? input.requestId.trim().toLowerCase() : "";
  const orderId = normalizePositiveBigintId(input.orderId);
  const amount = money(input.amount);
  const entryDate = input.entryDate;
  const description = typeof input.description === "string" ? input.description.trim().slice(0, 500) : "";
  if (!UUID.test(actorUserId)) return { ok: false, reason: "invalid_actor_id" };
  if (!UUID.test(requestId)) return { ok: false, reason: "invalid_request_id" };
  if (!orderId) return { ok: false, reason: "invalid_order_id" };
  if (!amount) return { ok: false, reason: "invalid_amount" };
  if (!validDate(entryDate)) return { ok: false, reason: "invalid_entry_date" };
  const payload = { orderId, amount, entryDate, description };
  return {
    ok: true,
    identity: {
      actorUserId, requestId,
      idempotencyKey: actorUserId + ":" + requestId,
      payload,
      fingerprint: JSON.stringify([orderId, amount, entryDate, description])
    }
  };
}

/** Same key+payload replays stored result; same key+different payload is a conflict. */
export function comparePaymentRequestReplay(existing, incoming) {
  if (!existing || !incoming || typeof existing !== "object" || typeof incoming !== "object") {
    return { ok: false, reason: "invalid_replay_comparison" };
  }
  if (existing.actorUserId !== incoming.actorUserId || existing.requestId !== incoming.requestId) {
    return { ok: false, reason: "idempotency_key_mismatch" };
  }
  if (existing.fingerprint !== incoming.fingerprint) {
    return { ok: false, reason: "idempotency_payload_conflict" };
  }
  if (!existing.result || typeof existing.result !== "object" || Array.isArray(existing.result)) {
    return { ok: false, reason: "stored_result_missing" };
  }
  return { ok: true, replay: true, result: structuredClone(existing.result) };
}
