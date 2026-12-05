import test from "node:test";
import assert from "node:assert/strict";
import { buildAuthenticatedQPayCreateRequest, readBearerToken } from "../lib/qpay-server-boundary.js";

const admin = {
  user_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  owner_user_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  role: "admin",
  can_receive_payments: false
};

test("QPay create request derives actor from authenticated session, not browser body", () => {
  const result = buildAuthenticatedQPayCreateRequest({
    authenticatedUserId: admin.user_id,
    membership: admin,
    body: {
      requestId: "11111111-1111-4111-8111-111111111111",
      orderId: "123",
      amountMnt: 250000,
      actorUserId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      ownerUserId: "ffffffff-ffff-4fff-8fff-ffffffffffff"
    }
  });

  assert.equal(result.ok, true);
  assert.equal(result.actorUserId, admin.user_id);
  assert.equal(result.ownerUserId, admin.owner_user_id);
  assert.equal(result.intent.actorUserId, admin.user_id);
});

test("QPay create request rejects a membership belonging to another user", () => {
  const result = buildAuthenticatedQPayCreateRequest({
    authenticatedUserId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    membership: admin,
    body: { requestId: "11111111-1111-4111-8111-111111111111", orderId: 123, amountMnt: 1000 }
  });
  assert.deepEqual(result, { ok: false, reason: "membership_not_found" });
});

test("QPay create request requires payment permission for employees", () => {
  const employee = {
    ...admin,
    user_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    role: "employee",
    can_receive_payments: false
  };
  const result = buildAuthenticatedQPayCreateRequest({
    authenticatedUserId: employee.user_id,
    membership: employee,
    body: { requestId: "11111111-1111-4111-8111-111111111111", orderId: 123, amountMnt: 1000 }
  });
  assert.deepEqual(result, { ok: false, reason: "payment_permission_denied" });
});

test("QPay create request permits a payment-enabled employee but binds their identity", () => {
  const employee = {
    ...admin,
    user_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    role: "employee",
    can_receive_payments: true
  };
  const result = buildAuthenticatedQPayCreateRequest({
    authenticatedUserId: employee.user_id,
    membership: employee,
    body: { requestId: "11111111-1111-4111-8111-111111111111", orderId: 123, amountMnt: 1000 }
  });
  assert.equal(result.ok, true);
  assert.equal(result.actorUserId, employee.user_id);
});

test("QPay bearer token parser rejects malformed authorization headers", () => {
  assert.equal(readBearerToken("Bearer abc.def_123"), "abc.def_123");
  assert.equal(readBearerToken("Basic abc"), null);
  assert.equal(readBearerToken("Bearer "), null);
  assert.equal(readBearerToken("Bearer abc Bearer def"), null);
  assert.equal(readBearerToken(undefined), null);
});
