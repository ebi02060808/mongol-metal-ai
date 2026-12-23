export function validateMarkUnpaidBalancePaidRequest({ isAdmin, newStatus, currentStatus, entryDate }) {
  if (!isAdmin) return { ok: false, status: 403, error: "Үлдэгдэл төлөгдсөнөөр тэмдэглэх эрх зөвхөн админд байна." };
  if (newStatus !== "Дууссан" || currentStatus !== "Дууссан") {
    return { ok: false, status: 400, error: "Зөвхөн дууссан захиалгын үлдэгдлийг төлөгдсөнөөр тэмдэглэнэ." };
  }
  const normalizedDate = String(entryDate || "").trim();
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(normalizedDate)) {
    return { ok: false, status: 400, error: "Төлбөрийн огноо буруу байна." };
  }
  const parsedDate = new Date(normalizedDate + "T00:00:00.000Z");
  if (!Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== normalizedDate) {
    return { ok: false, status: 400, error: "Төлбөрийн огноо буруу байна." };
  }
  return { ok: true, entryDate: normalizedDate };
}

export function createMarkUnpaidBalancePaidRpcArgs({ orderId, ownerUserId, actorUserId, entryDate }) {
  return { p_order_id: orderId, p_owner_user_id: ownerUserId, p_actor_user_id: actorUserId, p_entry_date: entryDate };
}

export function normalizeMarkUnpaidBalancePaidResult(paymentResult) {
  return {
    amount: Number(paymentResult?.amount || 0),
    alreadyPaid: Boolean(paymentResult?.already_paid),
    incomeRecorded: Boolean(paymentResult?.income_recorded)
  };
}
