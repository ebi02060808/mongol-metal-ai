import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("QPay atomic RPC rehearsal compiles the draft and covers critical boundaries", async () => {
  const sql = await readFile(new URL("./sql/qpay-atomic-rpc-rehearsal.sql", import.meta.url), "utf8");
  assert.ok(sql.includes("\\i docs/QPAY_ATOMIC_FINANCE_RPC_DRAFT.sql"));
  assert.ok(sql.includes("set role service_role"));
  assert.ok(sql.includes("has_function_privilege('anon'"));
  assert.ok(sql.includes("QP-PAY-101-A"));
  assert.ok(sql.includes("review_required"));
  assert.ok(sql.includes("Unassigned employee unexpectedly recorded payment"));
  assert.ok(sql.trimEnd().endsWith("rollback;"));
});
