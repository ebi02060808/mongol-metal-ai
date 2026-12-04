import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const paymentRoute = await readFile(new URL("../api/receive-order-payment.js", import.meta.url), "utf8");
const statusRoute = await readFile(new URL("../api/update-order-status.js", import.meta.url), "utf8");
const webhookRoute = await readFile(new URL("../api/webhook.js", import.meta.url), "utf8");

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
  assert.match(statusRoute, /if \(!isAdmin\) return res\.status\(403\).*Үлдэгдэл төлөгдсөнөөр тэмдэглэх эрх зөвхөн админд байна/s);
});

test("status route calls balance RPC with server-authenticated actor and owner IDs", () => {
  assert.match(statusRoute, /mark_order_unpaid_balance_paid/);
  assert.match(statusRoute, /p_owner_user_id:\s*ownerUserId/);
  assert.match(statusRoute, /p_actor_user_id:\s*user\.id/);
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
