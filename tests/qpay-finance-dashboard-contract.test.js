import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("QPay finance rehearsal mirrors the live income uniqueness rule", async () => {
  const sql = await readFile(new URL("./sql/qpay-finance-boundary-rehearsal.sql", import.meta.url), "utf8");
  assert.match(sql, /create unique index qpay_finance_one_income_per_order[\\s\\S]*?on qpay_finance\\(user_id,order_id,category\\)/i);
  assert.match(sql, /payment_method='QPay'/i);
  assert.match(sql, /QPay урьдчилгаа орлого/);
  assert.match(sql, /QPay бүтэн төлбөрийн орлого/);
  assert.match(sql, /verified_payment_id text unique/i);
  assert.match(sql, /for update/i);
  assert.match(sql, /rollback\\s*;\\s*$/i);
  assert.doesNotMatch(sql, /create\\s+table\\s+public\\./i);
});

test("Finance KPI groups include QPay categories without exposing them for manual entry", async () => {
  const dashboard = await readFile(new URL("../dashboard.html", import.meta.url), "utf8");
  assert.match(dashboard, /\["Урьдчилгаа орлого","QPay урьдчилгаа орлого"\]\.includes\(x\.category\)/);
  assert.match(dashboard, /\["Бүтэн төлбөрийн орлого","QPay бүтэн төлбөрийн орлого"\]\.includes\(x\.category\)/);
  assert.match(dashboard, /\["Үлдэгдэл орлого","QPay үлдэгдэл орлого"\]\.includes\(x\.category\)/);
  assert.match(dashboard, /\["Үлдэгдэл төлбөрийн орлого","QPay үлдэгдэл төлбөрийн орлого"\]\.includes\(x\.category\)/);
  const optionsStart = dashboard.indexOf("const FINANCE_CATEGORY_OPTIONS =");
  const optionsEnd = dashboard.indexOf("window.updateFinanceFormFields", optionsStart);
  assert.ok(optionsStart >= 0 && optionsEnd > optionsStart);
  assert.doesNotMatch(dashboard.slice(optionsStart, optionsEnd), /QPay/i);
});
