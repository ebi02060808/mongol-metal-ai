const allowedStatuses = new Set(["Шинэ", "Холбогдсон", "Үнийн санал", "Баталгаажсан", "Дууссан"]);

export function authorizeLegacyAssignedPayment({ userId, employee } = {}) {
  if (typeof userId !== "string" || !userId.trim()) {
    return { ok: false, status: 401, reason: "missing_authenticated_user" };
  }
  if (!employee || employee.role !== "employee" || employee.can_receive_payments !== true) {
    return { ok: false, status: 403, reason: "payment_capability_required" };
  }
  return { ok: true, actorUserId: userId };
}

export function authorizeLegacyOrderStatusChange({
  userId,
  admin,
  order,
  newStatus,
  updateUnpaidBalanceOnly = false,
  markUnpaidBalancePaid = false,
  unpaidBalance,
  entryDate
} = {}) {
  if (typeof userId !== "string" || !userId.trim()) {
    return { ok: false, status: 401, reason: "missing_authenticated_user" };
  }
  if (!admin || !["admin", "employee"].includes(admin.role)) {
    return { ok: false, status: 403, reason: "staff_role_required" };
  }
  if (!order) return { ok: false, status: 404, reason: "order_not_found" };

  const ownerUserId = admin.owner_user_id || userId;
  if (order.user_id !== ownerUserId) {
    return { ok: false, status: 404, reason: "order_owner_mismatch" };
  }
  if (!allowedStatuses.has(newStatus)) {
    return { ok: false, status: 400, reason: "invalid_status" };
  }

  const isAdmin = admin.role === "admin";
  const currentStatus = String(order.status || "Шинэ").startsWith("Шинэ захиалга")
    ? "Шинэ"
    : String(order.status || "Шинэ");
  const pending = "Хүлээгдэж байна";
  const production = order.production_status || pending;
  const installation = order.installation_status || pending;

  if (newStatus === "Дууссан" && currentStatus !== "Дууссан" &&
      [production, installation].some(value => value !== "Дууссан")) {
    return { ok: false, status: 409, reason: "work_stages_incomplete" };
  }
  if (["Шинэ", "Холбогдсон", "Үнийн санал"].includes(newStatus) &&
      [production, installation].some(value => value !== pending && value !== "Эхлээгүй" && value !== "Төлөвлөсөн")) {
    return { ok: false, status: 409, reason: "work_already_started" };
  }

  if (!isAdmin) {
    if (order.assigned_to !== userId) {
      return { ok: false, status: 403, reason: "not_assigned_employee" };
    }
    if (currentStatus === "Дууссан") {
      return { ok: false, status: 403, reason: "completed_order_locked" };
    }
    if (currentStatus === "Баталгаажсан" && newStatus !== "Дууссан") {
      return { ok: false, status: 403, reason: "confirmed_order_cannot_roll_back" };
    }
    if (newStatus === "Баталгаажсан" &&
        (admin.can_confirm_orders !== true || admin.can_receive_payments !== true)) {
      return { ok: false, status: 403, reason: "confirmation_capabilities_required" };
    }
    if (newStatus === "Дууссан" &&
        (admin.can_close_orders !== true || admin.can_receive_payments !== true)) {
      return { ok: false, status: 403, reason: "completion_capabilities_required" };
    }
    if (!["Баталгаажсан", "Дууссан"].includes(newStatus) && admin.can_confirm_orders !== true) {
      return { ok: false, status: 403, reason: "status_change_capability_required" };
    }
  }

  if (updateUnpaidBalanceOnly) {
    if (!isAdmin) return { ok: false, status: 403, reason: "admin_required_for_balance_edit" };
    const amount = Number(unpaidBalance);
    if (newStatus !== "Дууссан" || currentStatus !== "Дууссан" ||
        !Number.isFinite(amount) || amount < 0 || amount > 100000000000) {
      return { ok: false, status: 400, reason: "invalid_balance_edit" };
    }
  }
  if (markUnpaidBalancePaid) {
    if (!isAdmin) return { ok: false, status: 403, reason: "admin_required_for_balance_payment" };
    if (newStatus !== "Дууссан" || currentStatus !== "Дууссан") {
      return { ok: false, status: 400, reason: "balance_payment_requires_completed_order" };
    }
    if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(String(entryDate || "").trim())) {
      return { ok: false, status: 400, reason: "invalid_balance_payment_date" };
    }
  }
  if (!updateUnpaidBalanceOnly && !markUnpaidBalancePaid && currentStatus === newStatus) {
    return { ok: false, status: 409, reason: "status_unchanged" };
  }
  return { ok: true, ownerUserId, isAdmin, currentStatus, actorUserId: userId };
}
