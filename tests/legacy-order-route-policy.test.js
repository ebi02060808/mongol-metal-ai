import test from "node:test";
import assert from "node:assert/strict";
import {
  authorizeLegacyAssignedPayment,
  authorizeLegacyOrderStatusChange
} from "../lib/legacy-order-route-policy.js";

test("assigned payment binds RPC actor to authenticated user", () => {
  assert.deepEqual(
    authorizeLegacyAssignedPayment({
      userId: "auth-user-1",
      employee: { role: "employee", can_receive_payments: true }
    }),
    { ok: true, actorUserId: "auth-user-1" }
  );
});

test("assigned payment fails closed without authenticated user or payment permission", () => {
  assert.equal(authorizeLegacyAssignedPayment({ employee: { role: "employee", can_receive_payments: true } }).reason,
    "missing_authenticated_user");
  assert.equal(authorizeLegacyAssignedPayment({
    userId: "auth-user-1",
    employee: { role: "employee", can_receive_payments: false }
  }).reason, "payment_capability_required");
  assert.equal(authorizeLegacyAssignedPayment({
    userId: "auth-user-1",
    employee: { role: "admin", can_receive_payments: true }
  }).ok, false);
});

const admin = { role: "admin", owner_user_id: "owner-1" };
const employee = {
  role: "employee",
  owner_user_id: "owner-1",
  can_confirm_orders: true,
  can_receive_payments: true,
  can_close_orders: true
};
const assignedOrder = {
  id: 22, user_id: "owner-1", assigned_to: "staff-1",
  status: "Шинэ", production_status: "Хүлээгдэж байна",
  installation_status: "Хүлээгдэж байна"
};

test("status policy rejects cross-owner order and invalid status", () => {
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "admin-1", admin, order: { ...assignedOrder, user_id: "other-owner" }, newStatus: "Баталгаажсан"
  }).reason, "order_owner_mismatch");
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "admin-1", admin, order: assignedOrder, newStatus: "random"
  }).reason, "invalid_status");
});

test("employee can only change an assigned order with required capability", () => {
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "staff-1", admin: employee, order: assignedOrder, newStatus: "Баталгаажсан"
  }).ok, true);
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "staff-2", admin: employee, order: assignedOrder, newStatus: "Баталгаажсан"
  }).reason, "not_assigned_employee");
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "staff-1", admin: { ...employee, can_receive_payments: false },
    order: assignedOrder, newStatus: "Баталгаажсан"
  }).reason, "confirmation_capabilities_required");
});

test("employee cannot roll back confirmed orders or complete without both work stages", () => {
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "staff-1", admin: employee,
    order: { ...assignedOrder, status: "Баталгаажсан" }, newStatus: "Шинэ"
  }).reason, "confirmed_order_cannot_roll_back");
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "staff-1", admin: employee, order: assignedOrder, newStatus: "Дууссан"
  }).reason, "work_stages_incomplete");
});

test("only admin can use balance-only and mark-balance-paid actions", () => {
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "staff-1", admin: employee, order: assignedOrder, newStatus: "Шинэ",
    updateUnpaidBalanceOnly: true
  }).reason, "admin_required_for_balance_edit");
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "staff-1", admin: employee, order: assignedOrder, newStatus: "Шинэ",
    markUnpaidBalancePaid: true
  }).reason, "admin_required_for_balance_payment");
});

test("admin can act on owned order and employee completion requires capabilities", () => {
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "admin-1", admin, order: assignedOrder, newStatus: "Баталгаажсан"
  }).ok, true);
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "staff-1", admin: employee,
    order: { ...assignedOrder, production_status: "Дууссан", installation_status: "Дууссан" },
    newStatus: "Дууссан"
  }).ok, true);
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "staff-1", admin: { ...employee, can_close_orders: false },
    order: { ...assignedOrder, production_status: "Дууссан", installation_status: "Дууссан" },
    newStatus: "Дууссан"
  }).reason, "completion_capabilities_required");
});

test("balance editing requires completed order, admin role, and a valid amount", () => {
  const doneOrder = { ...assignedOrder, status: "Дууссан" };
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "admin-1", admin, order: doneOrder, newStatus: "Дууссан",
    updateUnpaidBalanceOnly: true, unpaidBalance: 150000
  }).ok, true);
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "admin-1", admin, order: assignedOrder, newStatus: "Дууссан",
    updateUnpaidBalanceOnly: true, unpaidBalance: 150000
  }).reason, "work_stages_incomplete");
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "admin-1", admin, order: doneOrder, newStatus: "Дууссан",
    updateUnpaidBalanceOnly: true, unpaidBalance: -1
  }).reason, "invalid_balance_edit");
});

test("marking balance paid requires admin, completed order, and date shape", () => {
  const doneOrder = { ...assignedOrder, status: "Дууссан" };
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "admin-1", admin, order: doneOrder, newStatus: "Дууссан",
    markUnpaidBalancePaid: true, entryDate: "2026-11-30"
  }).ok, true);
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "admin-1", admin, order: doneOrder, newStatus: "Дууссан",
    markUnpaidBalancePaid: true, entryDate: "bad"
  }).reason, "invalid_balance_payment_date");
});

test("unchanged ordinary status is rejected to prevent duplicate side effects", () => {
  assert.equal(authorizeLegacyOrderStatusChange({
    userId: "admin-1", admin,
    order: { ...assignedOrder, status: "Баталгаажсан" },
    newStatus: "Баталгаажсан"
  }).reason, "status_unchanged");
});
