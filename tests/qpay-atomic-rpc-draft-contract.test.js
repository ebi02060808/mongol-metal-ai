import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("QPay atomic finance RPC draft keeps the server-only security boundary", async () => {
  const sql = await readFile(new URL("../docs/QPAY_ATOMIC_FINANCE_RPC_DRAFT.sql", import.meta.url), "utf8");
  assert.ok(sql.includes("security invoker"));
  assert.ok(sql.includes("set search_path = ''"));
  assert.ok(sql.includes("revoke all on function public.record_qpay_verified_payment"));
  assert.ok(sql.includes("from public, anon, authenticated"));
  assert.ok(sql.includes("to service_role"));
  assert.ok(sql.includes("admin_users"));
  assert.ok(sql.includes("can_receive_payments"));
  assert.ok(sql.includes("assigned_to"));
  assert.ok(sql.includes("for update"));
  assert.ok(sql.includes("payment_received"));
  assert.ok(sql.includes("verified_payment_id"));
  assert.ok(sql.includes("review_required"));
  assert.ok(sql.includes("QPay урьдчилгаа орлого"));
  assert.ok(sql.includes("QPay үлдэгдэл төлбөрийн орлого"));
  assert.equal(/public\.(receive_assigned_order_payment|mark_order_unpaid_balance_paid)\s*\(/i.test(sql), false);
  assert.ok(sql.startsWith("-- DESIGN DRAFT ONLY. DO NOT RUN AGAINST PRODUCTION."));
});
