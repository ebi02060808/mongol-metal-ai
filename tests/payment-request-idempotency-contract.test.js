import test from "node:test";
import assert from "node:assert/strict";
import { createPaymentRequestIdentity, comparePaymentRequestReplay } from "../lib/payment-request-idempotency-contract.js";

const base = {
  actorUserId: "11111111-1111-4111-8111-111111111111",
  requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  orderId: "9223372036854775807",
  amount: "1200000",
  entryDate: "2026-12-05",
  description: "Урьдчилгаа"
};

test("creates stable identity and exact decimal money representation", () => {
  const a = createPaymentRequestIdentity(base);
  const b = createPaymentRequestIdentity({ ...base, amount: "1200000.00" });
  assert.equal(a.ok, true);
  assert.equal(a.identity.payload.amount, "1200000.00");
  assert.equal(a.identity.fingerprint, b.identity.fingerprint);
  assert.equal(a.identity.payload.orderId, "9223372036854775807");
});

test("normalizes UUID case and description whitespace", () => {
  const a = createPaymentRequestIdentity(base).identity;
  const b = createPaymentRequestIdentity({
    ...base, actorUserId: base.actorUserId.toUpperCase(),
    requestId: base.requestId.toUpperCase(), description: " Урьдчилгаа "
  }).identity;
  assert.equal(a.idempotencyKey, b.idempotencyKey);
  assert.equal(a.fingerprint, b.fingerprint);
});

test("rejects invalid actor, request and order identifiers", () => {
  assert.equal(createPaymentRequestIdentity({ ...base, actorUserId: "admin" }).reason, "invalid_actor_id");
  assert.equal(createPaymentRequestIdentity({ ...base, requestId: "retry-1" }).reason, "invalid_request_id");
  assert.equal(createPaymentRequestIdentity({ ...base, orderId: "0" }).reason, "invalid_order_id");
});

test("rejects invalid amounts including floating precision and over-limit values", () => {
  for (const amount of ["0", "0.00", "-1", "1.001", "1.005", "1e3", "100000000001", ""]) {
    assert.equal(createPaymentRequestIdentity({ ...base, amount }).reason, "invalid_amount", amount);
  }
});

test("accepts two-decimal amounts without floating-point conversion", () => {
  assert.equal(createPaymentRequestIdentity({ ...base, amount: "1.1" }).identity.payload.amount, "1.10");
  assert.equal(createPaymentRequestIdentity({ ...base, amount: "1.01" }).identity.payload.amount, "1.01");
});

test("validates actual calendar dates", () => {
  for (const entryDate of ["2026-02-29", "2026-13-01", "2026-04-31", "05-12-2026"]) {
    assert.equal(createPaymentRequestIdentity({ ...base, entryDate }).reason, "invalid_entry_date");
  }
  assert.equal(createPaymentRequestIdentity({ ...base, entryDate: "2024-02-29" }).ok, true);
});

test("same key and same payload returns the original stored result", () => {
  const incoming = createPaymentRequestIdentity(base).identity;
  const result = { success: true, amount: "1200000.00", unpaid_balance: "800000.00" };
  const replay = comparePaymentRequestReplay({
    actorUserId: incoming.actorUserId, requestId: incoming.requestId,
    fingerprint: incoming.fingerprint, result
  }, incoming);
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.result, result);
});

test("same key with changed amount, date or order is a conflict", () => {
  const original = createPaymentRequestIdentity(base).identity;
  for (const changed of [
    { ...base, amount: "1200001" },
    { ...base, entryDate: "2026-12-06" },
    { ...base, orderId: "99" }
  ]) {
    const incoming = createPaymentRequestIdentity(changed).identity;
    assert.equal(comparePaymentRequestReplay({
      actorUserId: original.actorUserId, requestId: original.requestId,
      fingerprint: original.fingerprint, result: { success: true }
    }, incoming).reason, "idempotency_payload_conflict");
  }
});

test("different request IDs permit separate installments", () => {
  const a = createPaymentRequestIdentity(base).identity;
  const b = createPaymentRequestIdentity({
    ...base, requestId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", amount: "100000"
  }).identity;
  assert.notEqual(a.idempotencyKey, b.idempotencyKey);
});

test("does not replay a receipt belonging to another actor", () => {
  const a = createPaymentRequestIdentity(base).identity;
  const b = createPaymentRequestIdentity({
    ...base, actorUserId: "22222222-2222-4222-8222-222222222222"
  }).identity;
  assert.equal(comparePaymentRequestReplay({
    actorUserId: a.actorUserId, requestId: a.requestId,
    fingerprint: a.fingerprint, result: { success: true }
  }, b).reason, "idempotency_key_mismatch");
});
