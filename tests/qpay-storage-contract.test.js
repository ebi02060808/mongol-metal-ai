import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("QPay SQL rehearsal uses temporary fixtures and rolls back", async () => {
  const sql = await readFile(new URL("./sql/qpay-storage-rehearsal.sql", import.meta.url), "utf8");
  assert.match(sql, /create temporary table qpay_intents_test/i);
  assert.match(sql, /create temporary table qpay_receipts_test/i);
  assert.match(sql, /create temporary table finance_test/i);
  assert.match(sql, /rollback\s*;\s*$/i);
  assert.doesNotMatch(sql, /create\s+table\s+public\./i);
});

test("QPay DDL proposal is explicitly marked as non-production", async () => {
  const sql = await readFile(new URL("../docs/QPAY_STORAGE_SCHEMA_DRAFT.sql", import.meta.url), "utf8");
  assert.match(sql, /DO NOT RUN AGAINST PRODUCTION/i);
  assert.match(sql, /qpay_invoice_intents/i);
  assert.match(sql, /qpay_callback_receipts/i);
  assert.match(sql, /payload_fingerprint text not null/i);
  assert.match(sql, /verified_payment_date date/i);
  assert.match(sql, /payment_result jsonb/i);
});
