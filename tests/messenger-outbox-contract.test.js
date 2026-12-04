import test from "node:test";
import assert from "node:assert/strict";
import {
  createMessengerOutboxItem,
  transitionMessengerOutboxItem
} from "../lib/messenger-outbox-contract.js";

const base = {
  companyId: "company-1",
  pageConnectionId: "page-connection-1",
  eventReceiptId: "receipt-1",
  effectType: "send_text",
  recipientId: "psid-1",
  payload: { text: "Your quote is ready", locale: "mn" }
};

test("creates a deterministic Page-scoped pending outbox item", () => {
  const result = createMessengerOutboxItem(base);
  assert.equal(result.ok, true);
  assert.equal(result.item.status, "pending");
  assert.equal(result.item.attemptCount, 0);
  assert.equal(result.item.pageConnectionId, "page-connection-1");
  assert.equal(result.item.outboxKey, "company:company-1:page:page-connection-1:receipt:receipt-1:effect:send_text:recipient:psid-1");
  assert.deepEqual(result.item.payload, base.payload);
  assert.notEqual(result.item.payload, base.payload);
});

test("same receipt/effect/recipient on another Page has a distinct key", () => {
  const first = createMessengerOutboxItem(base);
  const second = createMessengerOutboxItem({ ...base, pageConnectionId: "page-connection-2" });
  assert.notEqual(first.item.outboxKey, second.item.outboxKey);
});

test("rejects missing scope, unsupported effects and non-object payloads", () => {
  assert.equal(createMessengerOutboxItem({ ...base, companyId: "" }).reason, "missing_scope_or_recipient");
  assert.equal(createMessengerOutboxItem({ ...base, effectType: "delete_customer" }).reason, "unsupported_effect_type");
  assert.equal(createMessengerOutboxItem({ ...base, payload: [] }).reason, "invalid_payload");
});

test("rejects credentials in payload at any nesting level", () => {
  for (const payload of [
    { access_token: "secret" },
    { attachment: { encrypted_access_token: "secret" } },
    { headers: { Authorization: "Bearer secret" } },
    { app_secret: "secret" }
  ]) {
    assert.equal(createMessengerOutboxItem({ ...base, payload }).reason, "credential_field_forbidden");
  }
});

test("claims pending work with a lease and increments attempts", () => {
  const created = createMessengerOutboxItem(base).item;
  const claimed = transitionMessengerOutboxItem(created, "claim", {
    leaseExpiresAt: "2026-12-04T15:00:00.000Z"
  });
  assert.equal(claimed.ok, true);
  assert.equal(claimed.item.status, "processing");
  assert.equal(claimed.item.attemptCount, 1);
  assert.equal(claimed.item.leaseExpiresAt, "2026-12-04T15:00:00.000Z");
});

test("requires explicit lease and forbids claiming already processing work", () => {
  const created = createMessengerOutboxItem(base).item;
  assert.equal(transitionMessengerOutboxItem(created, "claim").reason, "missing_lease_expiry");
  const claimed = transitionMessengerOutboxItem(created, "claim", { leaseExpiresAt: "later" }).item;
  assert.equal(transitionMessengerOutboxItem(claimed, "claim", { leaseExpiresAt: "again" }).reason, "invalid_transition");
});

test("supports success and clears the processing lease", () => {
  const created = createMessengerOutboxItem(base).item;
  const claimed = transitionMessengerOutboxItem(created, "claim", { leaseExpiresAt: "later" }).item;
  const sent = transitionMessengerOutboxItem(claimed, "sent", { sentAt: "2026-12-04T15:01:00.000Z" });
  assert.equal(sent.ok, true);
  assert.equal(sent.item.status, "sent");
  assert.equal(sent.item.leaseExpiresAt, null);
  assert.equal(sent.item.sentAt, "2026-12-04T15:01:00.000Z");
});

test("supports retryable failure then a later claim", () => {
  const created = createMessengerOutboxItem(base).item;
  const claimed = transitionMessengerOutboxItem(created, "claim", { leaseExpiresAt: "lease-1" }).item;
  const failed = transitionMessengerOutboxItem(claimed, "retryable_failure", {
    nextAttemptAt: "2026-12-04T15:05:00.000Z",
    errorCode: "META_TEMPORARY"
  });
  assert.equal(failed.ok, true);
  assert.equal(failed.item.status, "retryable_failed");
  const reclaimed = transitionMessengerOutboxItem(failed.item, "claim", { leaseExpiresAt: "lease-2" });
  assert.equal(reclaimed.item.attemptCount, 2);
});

test("supports terminal dead-letter and rejects transitions from non-processing state", () => {
  const created = createMessengerOutboxItem(base).item;
  assert.equal(transitionMessengerOutboxItem(created, "sent", { sentAt: "now" }).reason, "invalid_transition");
  const claimed = transitionMessengerOutboxItem(created, "claim", { leaseExpiresAt: "lease" }).item;
  const dead = transitionMessengerOutboxItem(claimed, "dead_letter", { errorCode: "META_INVALID_RECIPIENT" });
  assert.equal(dead.item.status, "dead_letter");
  assert.equal(dead.item.nextAttemptAt, null);
});

test("does not allow a worker to mark success without a sent timestamp", () => {
  const created = createMessengerOutboxItem(base).item;
  const claimed = transitionMessengerOutboxItem(created, "claim", { leaseExpiresAt: "lease" }).item;
  assert.equal(transitionMessengerOutboxItem(claimed, "sent").reason, "missing_sent_at");
});
