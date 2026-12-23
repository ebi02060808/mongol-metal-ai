import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const paymentRoute = await readFile(new URL("../api/receive-order-payment.js", import.meta.url), "utf8");
const statusRoute = await readFile(new URL("../api/update-order-status.js", import.meta.url), "utf8");
const webhookRoute = await readFile(new URL("../api/webhook.js", import.meta.url), "utf8");
const adminMonitorRoute = await readFile(new URL("../api/admin-monitor.js", import.meta.url), "utf8");
const staffRoute = await readFile(new URL("../api/manage-staff.js", import.meta.url), "utf8");
const quotePdfRoute = await readFile(new URL("../api/send-quote-pdf.js", import.meta.url), "utf8");
const workProgressRoute = await readFile(new URL("../api/update-work-progress.js", import.meta.url), "utf8");
const unpaidBalanceContract = await readFile(new URL("../lib/order-unpaid-balance-contract.js", import.meta.url), "utf8");

test("payment route authenticates before reading employee permissions", () => {
  const authAt = paymentRoute.indexOf("supabase.auth.getUser(accessToken)");
  const employeeAt = paymentRoute.indexOf('.from("admin_users")');
  assert.ok(authAt >= 0 && employeeAt > authAt);
  assert.match(paymentRoute, /employee\.role !== "employee"/);
  assert.match(paymentRoute, /employee\.can_receive_payments !== true/);
});

test("payment route binds RPC actor to authenticated Supabase user", () => {
  assert.match(paymentRoute, /p_actor_user_id:\s*user\.id/);
  assert.doesNotMatch(paymentRoute, /p_actor_user_id:\s*req\.body/);
  assert.match(paymentRoute, /receive_assigned_order_payment/);
});

test("status route authenticates and restricts order lookup to legacy owner", () => {
  assert.match(statusRoute, /supabase\.auth\.getUser\(accessToken\)/);
  assert.match(statusRoute, /const ownerUserId = admin\.owner_user_id \|\| user\.id/);
  assert.match(statusRoute, /\.eq\("user_id", ownerUserId\)/);
});

test("status route retains employee assignment and capability checks", () => {
  assert.match(statusRoute, /order\.assigned_to !== user\.id/);
  assert.match(statusRoute, /admin\.can_confirm_orders === true/);
  assert.match(statusRoute, /admin\.can_receive_payments === true/);
  assert.match(statusRoute, /admin\.can_close_orders === true/);
});

test("status route retains work-stage, no-rollback, and admin-only balance guards", () => {
  assert.match(statusRoute, /productionStatus, installationStatus/);
  assert.match(statusRoute, /currentStatus === "Баталгаажсан" && newStatus !== "Дууссан"/);
  assert.match(statusRoute, /if \(!isAdmin\) return res\.status\(403\).*Үлдэгдэл засах эрх зөвхөн админд байна/s);
  assert.match(statusRoute, /validateMarkUnpaidBalancePaidRequest/);
  assert.match(unpaidBalanceContract, /if \(!isAdmin\).*403/s);
});

test("status route calls balance RPC with server-authenticated actor and owner IDs", () => {
  assert.match(statusRoute, /mark_order_unpaid_balance_paid/);
  assert.match(statusRoute, /createMarkUnpaidBalancePaidRpcArgs/);
  assert.match(statusRoute, /actorUserId:\s*user\.id/);
  assert.match(unpaidBalanceContract, /p_owner_user_id:\s*ownerUserId/);
  assert.match(unpaidBalanceContract, /p_actor_user_id:\s*actorUserId/);
});


test("Meta webhook verifies the raw request before reading the verified payload", () => {
  const handlerAt = webhookRoute.indexOf("export default async function handler");
  const verifyAt = webhookRoute.indexOf("verifyAndParseMetaWebhookRequest(req", handlerAt);
  const payloadAt = webhookRoute.indexOf("const body = verifiedRequest.payload", handlerAt);
  assert.ok(handlerAt >= 0 && verifyAt > handlerAt && payloadAt > verifyAt);
});

test("Meta webhook does not log customer identifiers, message text, filenames, or Storage paths", () => {
  assert.doesNotMatch(webhookRoute, /console\.(?:log|info|warn)\(["']Customer:\s*["'],\s*senderId/);
  assert.doesNotMatch(webhookRoute, /console\.(?:log|info|warn)\(["']Message:\s*["'],\s*messageText/);
  assert.doesNotMatch(webhookRoute, /console\.(?:log|info|warn)\(["']Saved customer photo:\s*["'],\s*fileName/);
  assert.doesNotMatch(webhookRoute, /console\.(?:log|info|warn)\([^;\n]*\bpdfPath\b/);
});


test("admin monitor requires authenticated admin and scopes business queries to the legacy owner", () => {
  assert.match(adminMonitorRoute, /supabase\.auth\.getUser\(accessToken\)/);
  assert.match(adminMonitorRoute, /admin\.role !== "admin"/);
  assert.match(adminMonitorRoute, /\.eq\("user_id", ownerUserId\)/);
  assert.match(adminMonitorRoute, /\.eq\("admin_user_id", user\.id\)/);
});

test("staff management requires admin for mutations and scopes target staff to the same owner", () => {
  assert.match(staffRoute, /async function requireAdmin\(req\)/);
  assert.match(staffRoute, /auth\.member\.role !== "admin"/);
  assert.match(staffRoute, /\.eq\("owner_user_id", ownerUserId\)/);
  assert.match(staffRoute, /Object\.prototype\.hasOwnProperty\.call\(permissionColumns, permission\)/);
  assert.match(staffRoute, /\.eq\("user_id", assignedTo\)\.eq\("role", "employee"\)\.eq\("owner_user_id", ownerUserId\)/);
});

test("work progress route checks authentication, owner scope, assignment, and explicit capability", () => {
  assert.match(workProgressRoute, /supabaseClient\.auth\.getUser\(token\)/);
  assert.match(workProgressRoute, /\.eq\("id", normalizedOrderId\)\.eq\("user_id", ownerUserId\)/);
  assert.match(workProgressRoute, /order\.assigned_to !== user\.id/);
  assert.match(workProgressRoute, /member\[config\.permission\] !== true/);
  assert.match(workProgressRoute, /orderStatus !== "Баталгаажсан"/);
  assert.match(workProgressRoute, /workType === "assembly" && status !== "Дууссан"/);
  assert.match(workProgressRoute, /order\.site_installation_status \|\| pending/);
  assert.match(workProgressRoute, /Дараагийн суурилуулалтын шат эхэлсэн тул угсралтын төлөвийг буцаах боломжгүй/);
});

test("quote PDF route authenticates, checks order-creation capability, and scopes orders to owner", () => {
  assert.match(quotePdfRoute, /supabaseClient\.auth\.getUser\(accessToken\)/);
  assert.match(quotePdfRoute, /member\.can_create_orders !== true/);
  assert.match(quotePdfRoute, /\.eq\("user_id", ownerUserId\)/);
  assert.match(quotePdfRoute, /decodePdf\(body\.pdfBase64\)/);
  assert.match(quotePdfRoute, /buffer\.subarray\(0, 5\)\.toString\("ascii"\) !== "%PDF-"/);
});

test("staff assignment and work-progress routes use safe bigint normalization", () => {
  assert.match(staffRoute, /normalizePositiveBigintId\(orderId\)/);
  assert.match(workProgressRoute, /normalizePositiveBigintId\(orderId\)/);
  assert.match(webhookRoute, /normalizePositiveBigintId\(pdfMatch\[1\]\)/);
});

test("status and payment routes normalize PostgreSQL bigint order IDs without Number coercion", () => {
  assert.match(statusRoute, /normalizePositiveBigintId\(rawOrderId\)/);
  assert.match(statusRoute, /\.eq\("id", normalizedOrderId\)/);
  assert.match(paymentRoute, /normalizePositiveBigintId\(req\.body\?\.orderId\)/);
  assert.match(paymentRoute, /p_order_id:\s*normalizedOrderId/);
  assert.doesNotMatch(paymentRoute, /Number\(req\.body\?\.orderId\)/);
});


test("payment and order APIs never return raw database error messages to browsers", async () => {
  const paymentRoute = await readFile(new URL("../api/receive-order-payment.js", import.meta.url), "utf8");
  const statusRoute = await readFile(new URL("../api/update-order-status.js", import.meta.url), "utf8");
  const pdfRoute = await readFile(new URL("../api/send-quote-pdf.js", import.meta.url), "utf8");
  assert.doesNotMatch(paymentRoute, /res\.status\([^)]*\)\.json\(\{[^}]*paymentError\.message/s);
  assert.doesNotMatch(statusRoute, /res\.status\([^)]*\)\.json\(\{[^}]*\b\w+Error\??\.message/s);
  assert.doesNotMatch(pdfRoute, /res\.status\([^)]*\)\.json\(\{[^}]*error\.message/s);
});

test("diagnostic webhook probe is documented and gated outside production", async () => {
  const probe = await readFile(new URL("../api/webhook-signature-probe.js", import.meta.url), "utf8");
  assert.match(probe, /process\.env\.NODE_ENV === "production"/);
  assert.match(probe, /res\.status\(404\)/);
});
