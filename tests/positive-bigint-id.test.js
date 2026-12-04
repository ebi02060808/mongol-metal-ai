import test from "node:test";
import assert from "node:assert/strict";
import { normalizePositiveBigintId } from "../lib/positive-bigint-id.js";

test("normalizes positive PostgreSQL bigint IDs as exact decimal strings", () => {
  assert.equal(normalizePositiveBigintId("00042"), "42");
  assert.equal(normalizePositiveBigintId("9007199254740993"), "9007199254740993");
  assert.equal(normalizePositiveBigintId("9223372036854775807"), "9223372036854775807");
});

test("rejects zero, negative, malformed, overlong, and out-of-range bigint IDs", () => {
  for (const value of ["0", "-1", "1.5", "abc", "", "9223372036854775808", "99999999999999999999"]) {
    assert.equal(normalizePositiveBigintId(value), null, String(value));
  }
});

test("does not coerce missing or object values into IDs", () => {
  assert.equal(normalizePositiveBigintId(null), null);
  assert.equal(normalizePositiveBigintId(undefined), null);
  assert.equal(normalizePositiveBigintId({ id: 7 }), null);
  assert.equal(normalizePositiveBigintId(Number.MAX_SAFE_INTEGER + 1), null);
});
