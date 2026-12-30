import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { resolveActivePageIntegration, verifyMetaSignature } from "../lib/messenger-tenant.js";

const ownerA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ownerB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const tokenA = "test-token-a";
const tokenB = "test-token-b";

test("same sender can be routed to distinct Page owners and tokens", () => {
  const rows = [
    { page_id: "PAGE_A", owner_user_id: ownerA, page_access_token: tokenA, active: true },
    { page_id: "PAGE_B", owner_user_id: ownerB, page_access_token: tokenB, active: true }
  ];
  assert.deepEqual(resolveActivePageIntegration(rows, "PAGE_A"), {
    page_id: "PAGE_A", owner_user_id: ownerA, page_access_token: tokenA
  });
  assert.deepEqual(resolveActivePageIntegration(rows, "PAGE_B"), {
    page_id: "PAGE_B", owner_user_id: ownerB, page_access_token: tokenB
  });
});

test("unknown, inactive, duplicate, and incomplete Page mappings fail closed", () => {
  const base = { page_id: "PAGE_A", owner_user_id: ownerA, page_access_token: tokenA, active: true };
  assert.throws(() => resolveActivePageIntegration([base], "PAGE_X"), /UNKNOWN_PAGE_ID/);
  assert.throws(() => resolveActivePageIntegration([{ ...base, active: false }], "PAGE_A"), /INACTIVE_PAGE/);
  assert.throws(() => resolveActivePageIntegration([base, base], "PAGE_A"), /DUPLICATE_PAGE_MAPPING/);
  assert.throws(() => resolveActivePageIntegration([{ ...base, page_access_token: "" }], "PAGE_A"), /MISSING_PAGE_TOKEN/);
  assert.throws(() => resolveActivePageIntegration([base], ""), /MISSING_PAGE_ID/);
});

test("Meta signature accepts exact raw bytes and rejects altered payloads", () => {
  const secret = "test-app-secret";
  const raw = Buffer.from('{"object":"page","entry":[{"id":"PAGE_A"}]}');
  const signature = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
  assert.equal(verifyMetaSignature(raw, signature, secret), true);
  assert.equal(verifyMetaSignature(Buffer.from(raw.toString() + " "), signature, secret), false);
  assert.equal(verifyMetaSignature(raw, "sha256=" + "0".repeat(64), secret), false);
  assert.equal(verifyMetaSignature(raw, "bad", secret), false);
  assert.equal(verifyMetaSignature(raw, signature, ""), false);
  assert.equal(verifyMetaSignature(raw.toString(), signature, secret), false);
});
