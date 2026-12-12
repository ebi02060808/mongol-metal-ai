import test from "node:test";
import assert from "node:assert/strict";
import { buildMessengerOrderReservationKey } from "../lib/messenger-order-idempotency.js";

const base = {
  companyId: "company-a",
  pageConnectionId: "page-connection-1",
  draftId: "draft-123"
};

test("builds a stable composite reservation key for the same immutable draft", () => {
  const first = buildMessengerOrderReservationKey(base);
  const retry = buildMessengerOrderReservationKey({ ...base });
  assert.equal(first, retry);
  assert.deepEqual(JSON.parse(first), ["company-a", "page-connection-1", "draft-123"]);
});

test("scopes otherwise identical draft identifiers to different companies and Pages", () => {
  const baseline = buildMessengerOrderReservationKey(base);
  assert.notEqual(buildMessengerOrderReservationKey({ ...base, companyId: "company-b" }), baseline);
  assert.notEqual(buildMessengerOrderReservationKey({ ...base, pageConnectionId: "page-connection-2" }), baseline);
});

test("does not collide when identifiers contain delimiter-like characters", () => {
  const first = buildMessengerOrderReservationKey({
    companyId: "company:a", pageConnectionId: "page", draftId: "draft"
  });
  const second = buildMessengerOrderReservationKey({
    companyId: "company", pageConnectionId: "a:page", draftId: "draft"
  });
  assert.notEqual(first, second);
});

test("rejects missing, blank, untrimmed, or control-character identifiers", () => {
  for (const patch of [
    { companyId: "" },
    { companyId: " company-a" },
    { pageConnectionId: undefined },
    { draftId: "draft\\n123" }
  ]) {
    assert.throws(() => buildMessengerOrderReservationKey({ ...base, ...patch }), TypeError);
  }
});
