import test from "node:test";
import assert from "node:assert/strict";
import {
  validateMarkUnpaidBalancePaidRequest,
  createMarkUnpaidBalancePaidRpcArgs,
  normalizeMarkUnpaidBalancePaidResult
} from "../lib/order-unpaid-balance-contract.js";

const base = { isAdmin: true, newStatus: "Дууссан", currentStatus: "Дууссан", entryDate: "2026-12-23" };

test("only admin can mark a completed order balance as paid", () => {
  const result = validateMarkUnpaidBalancePaidRequest({ ...base, isAdmin: false });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
});

test("only an already completed order can have its outstanding balance marked paid", () => {
  for (const values of [{ newStatus: "Баталгаажсан" }, { currentStatus: "Баталгаажсан" }]) {
    const result = validateMarkUnpaidBalancePaidRequest({ ...base, ...values });
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  }
});

test("accepts valid calendar date", () => {
  assert.deepEqual(validateMarkUnpaidBalancePaidRequest(base), { ok: true, entryDate: "2026-12-23" });
});

test("rejects malformed and impossible calendar dates", () => {
  for (const entryDate of ["", "2026-02-30", "2026-13-01", "2026-2-03", "23-12-2026"]) {
    assert.equal(validateMarkUnpaidBalancePaidRequest({ ...base, entryDate }).ok, false, entryDate);
  }
});

test("RPC arguments use resolved order, owner and authenticated actor identifiers", () => {
  assert.deepEqual(createMarkUnpaidBalancePaidRpcArgs({
    orderId: "42", ownerUserId: "owner-from-admin-record",
    actorUserId: "authenticated-user-id", entryDate: "2026-12-23"
  }), {
    p_order_id: "42", p_owner_user_id: "owner-from-admin-record",
    p_actor_user_id: "authenticated-user-id", p_entry_date: "2026-12-23"
  });
});

test("normalizes already-paid idempotent RPC result", () => {
  assert.deepEqual(normalizeMarkUnpaidBalancePaidResult({
    amount: "1250.50", already_paid: true, income_recorded: false
  }), { amount: 1250.5, alreadyPaid: true, incomeRecorded: false });
});

test("missing RPC result normalizes safely", () => {
  assert.deepEqual(normalizeMarkUnpaidBalancePaidResult(null), {
    amount: 0, alreadyPaid: false, incomeRecorded: false
  });
});
