import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../dashboard.html", import.meta.url), "utf8");
const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const packageLock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));

test("dashboard has a mobile viewport and supports narrow screens", () => {
  assert.match(html, /<meta[^>]+name=["']viewport["'][^>]+content=["'][^"']*width=device-width/i);
  assert.match(html, /@media\s*\(max-width:\s*600px\)/);
  assert.match(html, /body\s*\{[^}]*min-width:\s*320px/s);
});

test("dashboard does not ship server-side Supabase secrets to browsers", () => {
  assert.doesNotMatch(html, /SUPABASE_SECRET_KEY|service_role/i);
  assert.match(html, /supabaseClient\.auth\.getSession/);
  assert.match(html, /supabase-js@2\.120\.0/);
  assert.equal(packageJson.dependencies["@supabase/supabase-js"], "2.120.0");
  assert.equal(packageJson.dependencies.jspdf, "4.2.1");
  assert.ok(html.includes("jspdf@4.2.1/dist/jspdf.umd.min.js"));
  assert.ok(!html.includes("jspdf@2.5.2"));
});

test("dependency lockfile matches exact direct dependency pins", () => {
  assert.equal(packageLock.lockfileVersion, 3);
  assert.equal(packageLock.packages[""].dependencies["@supabase/supabase-js"], packageJson.dependencies["@supabase/supabase-js"]);
  assert.equal(packageLock.packages[""].dependencies.jspdf, packageJson.dependencies.jspdf);
  assert.equal(packageLock.packages["node_modules/@supabase/supabase-js"].version, packageJson.dependencies["@supabase/supabase-js"]);
  assert.equal(packageLock.packages["node_modules/jspdf"].version, packageJson.dependencies.jspdf);
});

test("dashboard uses the official patched SheetJS browser release", () => {
  assert.match(html, /https:\/\/cdn\.sheetjs\.com\/xlsx-0\.20\.3\/package\/dist\/xlsx\.full\.min\.js/);
  assert.doesNotMatch(html, /cdn\.jsdelivr\.net\/npm\/xlsx@0\.18\.5/i);
  // The current dashboard only exports spreadsheets; it must not parse untrusted workbook uploads.
  assert.doesNotMatch(html, /\bXLSX\.read\s*\(/);
  assert.match(html, /XLSX\.writeFile\s*\(/);
});

test("dashboard has an HTML escaping helper for dynamic markup", () => {
  assert.match(html, /function\s+escapeHTML\s*\(|(?:const|let|var)\s+escapeHTML\s*=/);
});

test("all inline dashboard scripts parse as browser JavaScript", () => {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(([, attrs]) => !/\bsrc\s*=/.test(attrs))
    .map(([, , source]) => source.trim())
    .filter(Boolean);
  assert.ok(scripts.length > 0, "expected at least one inline script");
  for (const [index, source] of scripts.entries()) {
    assert.doesNotThrow(() => new vm.Script(source, { filename: `dashboard-inline-${index + 1}.js` }));
  }
});

test("Vercel config applies baseline browser security headers", () => {
  const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const rule = config.headers?.find(item => item.source === "/(.*)");
  assert.ok(rule, "expected a site-wide response header rule");
  const headers = Object.fromEntries(rule.headers.map(item => [item.key.toLowerCase(), item.value]));
  assert.equal(headers["strict-transport-security"], "max-age=31536000");
  assert.equal(headers["x-content-type-options"], "nosniff");
  assert.equal(headers["referrer-policy"], "strict-origin-when-cross-origin");
  assert.equal(headers["x-frame-options"], "SAMEORIGIN");
  assert.match(headers["permissions-policy"], /camera=\(\)/);
});

test("hybrid finance owner-scope split is explicitly surfaced as an unresolved contract gap", () => {
  const loadFinanceStart = html.indexOf("async function loadFinance()");
  assert.notEqual(loadFinanceStart, -1);
  const loadFinanceEnd = html.indexOf("\n}", loadFinanceStart);
  const loadFinanceSource = html.slice(loadFinanceStart, loadFinanceEnd);

  // Current implementation reads company orders by canonical owner, but finance
  // entries by the signed-in admin. Keep this test as a visible audit tripwire;
  // do not silently treat this as the desired hybrid-finance contract.
  assert.match(loadFinanceSource, /from\(["']finance_entries["']\)[\s\S]*?\.eq\(["']user_id["'],\s*session\.user\.id\)/);
  assert.match(loadFinanceSource, /from\(["']orders["']\)[\s\S]*?\.eq\(["']user_id["'],\s*currentOwnerUserId\)/);

  const manualInsertStart = html.indexOf("window.saveFinanceEntry = async function()");
  const manualInsertEnd = html.indexOf("\n};", manualInsertStart);
  const manualInsertSource = html.slice(manualInsertStart, manualInsertEnd);
  assert.match(manualInsertSource, /user_id:\s*session\.user\.id/);
  assert.match(manualInsertSource, /created_by:\s*session\.user\.id/);
});
