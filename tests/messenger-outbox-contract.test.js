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

function claim(item, leaseToken = "lease-token-1") {
  return transitionMessengerOutboxItem(item, "claim", {
    leaseExpiresAt: "2026-12-05T15:00:00.000Z",
    leaseToken
  });
}

test("creates a deterministic Page-scoped pending outbox item", () => {
  const result = createMessengerOutboxItem(base);
  assert.equal(result.ok, true);
  assert.equal(result.item.status, "pending");
  assert.equal(result.item.attemptCount, 0);
  assert.equal(result.item.pageConnectionId, "page-connection-1");
  assert.equal(result.item.leaseToken, null);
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

test("claims pending work with a lease token and increments attempts", () => {
  const created = createMessengerOutboxItem(base).item;
  const claimed = claim(created);
  assert.equal(claimed.ok, true);
  assert.equal(claimed.item.status, "processing");
  assert.equal(claimed.item.attemptCount, 1);
  assert.equal(claimed.item.leaseExpiresAt, "2026-12-05T15:00:00.000Z");
  assert.equal(claimed.item.leaseToken, "lease-token-1");
});

test("requires lease expiry and token and forbids claiming active work", () => {
  const created = createMessengerOutboxItem(base).item;
  assert.equal(transitionMessengerOutboxItem(created, "claim").reason, "missing_lease_expiry");
  assert.equal(transitionMessengerOutboxItem(created, "claim", {
    leaseExpiresAt: "later"
  }).reason, "missing_lease_token");
  const claimed = claim(created).item;
  assert.equal(claim(claimed, "lease-token-2").reason, "invalid_transition");
});

test("only the current lease owner can mark work sent", () => {
  const created = createMessengerOutboxItem(base).item;
  const claimed = claim(created).item;
  assert.equal(transitionMessengerOutboxItem(claimed, "sent", {
    sentAt: "2026-12-05T15:01:00.000Z",
    leaseToken: "stale-token"
  }).reason, "lease_not_owned");
  const sent = transitionMessengerOutboxItem(claimed, "sent", {
    sentAt: "2026-12-05T15:01:00.000Z",
    leaseToken: "lease-token-1"
  });
  assert.equal(sent.ok, true);
  assert.equal(sent.item.status, "sent");
  assert.equal(sent.item.leaseExpiresAt, null);
  assert.equal(sent.item.leaseToken, null);
  assert.equal(sent.item.sentAt, "2026-12-05T15:01:00.000Z");
});

test("expired lease recovery fences out the stale worker", () => {
  const created = createMessengerOutboxItem(base).item;
  const firstClaim = claim(created, "lease-old").item;
  const recovered = transitionMessengerOutboxItem(firstClaim, "claim", {
    recoverExpiredLease: true,
    leaseExpiresAt: "2026-12-05T15:10:00.000Z",
    leaseToken: "lease-new"
  });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.item.attemptCount, 2);
  assert.equal(recovered.item.leaseToken, "lease-new");

  assert.equal(transitionMessengerOutboxItem(recovered.item, "sent", {
    sentAt: "2026-12-05T15:11:00.000Z",
    leaseToken: "lease-old"
  }).reason, "lease_not_owned");

  const currentWorkerSent = transitionMessengerOutboxItem(recovered.item, "sent", {
    sentAt: "2026-12-05T15:12:00.000Z",
    leaseToken: "lease-new"
  });
  assert.equal(currentWorkerSent.ok, true);
  assert.equal(currentWorkerSent.item.status, "sent");
});

test("supports retryable failure and later claim with a new lease token", () => {
  const created = createMessengerOutboxItem(base).item;
  const firstClaim = claim(created, "lease-1").item;
  const failed = transitionMessengerOutboxItem(firstClaim, "retryable_failure", {
    nextAttemptAt: "2026-12-05T15:05:00.000Z",
    errorCode: "META_TEMPORARY",
    leaseToken: "lease-1"
  });
  assert.equal(failed.ok, true);
  assert.equal(failed.item.status, "retryable_failed");
  assert.equal(failed.item.leaseToken, null);
  const reclaimed = claim(failed.item, "lease-2");
  assert.equal(reclaimed.item.attemptCount, 2);
  assert.equal(reclaimed.item.leaseToken, "lease-2");
});

test("supports terminal dead-letter and rejects transitions from non-processing state", () => {
  const created = createMessengerOutboxItem(base).item;
  assert.equal(transitionMessengerOutboxItem(created, "sent", {
    sentAt: "now",
    leaseToken: "none"
  }).reason, "invalid_transition");
  const claimed = claim(created).item;
  const dead = transitionMessengerOutboxItem(claimed, "dead_letter", {
    errorCode: "META_INVALID_RECIPIENT",
    leaseToken: "lease-token-1"
  });
  assert.equal(dead.item.status, "dead_letter");
  assert.equal(dead.item.nextAttemptAt, null);
  assert.equal(dead.item.leaseToken, null);
});

test("does not allow a worker to mark success without a sent timestamp", () => {
  const created = createMessengerOutboxItem(base).item;
  const claimed = claim(created).item;
  assert.equal(transitionMessengerOutboxItem(claimed, "sent", {
    leaseToken: "lease-token-1"
  }).reason, "missing_sent_at");
});

test("rejects retry and dead-letter updates from a stale worker", () => {
  const claimed = claim(createMessengerOutboxItem(base).item, "current").item;
  assert.equal(transitionMessengerOutboxItem(claimed, "retryable_failure", {
    nextAttemptAt: "later",
    errorCode: "TEMP",
    leaseToken: "stale"
  }).reason, "lease_not_owned");
  assert.equal(transitionMessengerOutboxItem(claimed, "dead_letter", {
    errorCode: "PERMANENT",
    leaseToken: "stale"
  }).reason, "lease_not_owned");
});
