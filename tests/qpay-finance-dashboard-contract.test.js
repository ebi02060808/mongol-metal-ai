import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("QPay finance rehearsal mirrors the live income uniqueness rule", async () => {
  const sql = await readFile(new URL("./sql/qpay-finance-boundary-rehearsal.sql", import.meta.url), "utf8");
  assert.ok(sql.includes("create unique index qpay_finance_one_income_per_order"));
  assert.ok(sql.includes("on qpay_finance(user_id,order_id,category)"));
  assert.ok(sql.includes("payment_method='QPay'"));
  assert.ok(sql.includes("QPay урьдчилгаа орлого"));
  assert.ok(sql.includes("QPay бүтэн төлбөрийн орлого"));
  assert.ok(sql.includes("verified_payment_id text unique"));
  assert.ok(sql.includes("entry_date date not null"));
  assert.ok(sql.includes("payment_method text not null"));
  assert.ok(sql.includes("p_verified_payment_date date"));
  assert.ok(sql.toLowerCase().includes("for update"));
  assert.ok(sql.trimEnd().endsWith("rollback;"));
  assert.equal(sql.includes("create table public."), false);
});

test("Finance KPI groups include QPay categories without exposing them for manual entry", async () => {
  const dashboard = await readFile(new URL("../dashboard.html", import.meta.url), "utf8");
  for (const categoryPair of [
    '["Урьдчилгаа орлого","QPay урьдчилгаа орлого"]',
    '["Бүтэн төлбөрийн орлого","QPay бүтэн төлбөрийн орлого"]',
    '["Үлдэгдэл орлого","QPay үлдэгдэл орлого"]',
    '["Үлдэгдэл төлбөрийн орлого","QPay үлдэгдэл төлбөрийн орлого"]'
  ]) {
    assert.ok(dashboard.includes(categoryPair), `Missing KPI mapping: ${categoryPair}`);
  }
  const optionsStart = dashboard.indexOf("const FINANCE_CATEGORY_OPTIONS =");
  const optionsEnd = dashboard.indexOf("window.updateFinanceFormFields", optionsStart);
  assert.ok(optionsStart >= 0 && optionsEnd > optionsStart);
  assert.equal(/QPay/i.test(dashboard.slice(optionsStart, optionsEnd)), false);
});
