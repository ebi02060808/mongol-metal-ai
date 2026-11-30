import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyMetaWebhookSignature } from "../lib/meta-webhook-signature.js";

const secret = "synthetic-test-secret-not-a-real-meta-secret";
const rawBody = Buffer.from('{"object":"page","entry":[{"id":"page-100"}]}', "utf8");

function sign(body = rawBody, key = secret) {
  return "sha256=" + createHmac("sha256", key).update(body).digest("hex");
}

test("accepts a valid signature for the exact raw request bytes", () => {
  assert.equal(
    verifyMetaWebhookSignature({ rawBody, signature: sign(), appSecret: secret }),
    true
  );
});

test("rejects a signature created with a different secret", () => {
  assert.equal(
    verifyMetaWebhookSignature({ rawBody, signature: sign(rawBody, "wrong-secret"), appSecret: secret }),
    false
  );
});

test("rejects a body changed after signature creation", () => {
  assert.equal(
    verifyMetaWebhookSignature({
      rawBody: Buffer.from(rawBody.toString("utf8") + " "),
      signature: sign(),
      appSecret: secret
    }),
    false
  );
});

test("accepts Uint8Array raw bytes", () => {
  assert.equal(
    verifyMetaWebhookSignature({ rawBody: new Uint8Array(rawBody), signature: sign(), appSecret: secret }),
    true
  );
});

test("rejects missing signature", () => {
  assert.equal(verifyMetaWebhookSignature({ rawBody, signature: undefined, appSecret: secret }), false);
});

test("rejects incorrect signature prefix", () => {
  assert.equal(
    verifyMetaWebhookSignature({ rawBody, signature: "sha1=" + sign().slice(7), appSecret: secret }),
    false
  );
});

test("rejects malformed or truncated hex digest", () => {
  assert.equal(
    verifyMetaWebhookSignature({ rawBody, signature: "sha256=not-hex", appSecret: secret }),
    false
  );
  assert.equal(
    verifyMetaWebhookSignature({ rawBody, signature: "sha256=abcd", appSecret: secret }),
    false
  );
});

test("rejects missing or empty app secret", () => {
  assert.equal(verifyMetaWebhookSignature({ rawBody, signature: sign(), appSecret: "" }), false);
  assert.equal(verifyMetaWebhookSignature({ rawBody, signature: sign(), appSecret: undefined }), false);
});

test("rejects absent, non-byte, and empty raw bodies", () => {
  assert.equal(verifyMetaWebhookSignature({ rawBody: undefined, signature: sign(), appSecret: secret }), false);
  assert.equal(verifyMetaWebhookSignature({ rawBody: "body", signature: sign(), appSecret: secret }), false);
  assert.equal(
    verifyMetaWebhookSignature({ rawBody: Buffer.alloc(0), signature: sign(Buffer.alloc(0)), appSecret: secret }),
    false
  );
});

test("rejects a signature with a modified digest byte", () => {
  const valid = sign();
  const replacement = valid.endsWith("0") ? "1" : "0";
  const tampered = valid.slice(0, -1) + replacement;
  assert.equal(
    verifyMetaWebhookSignature({ rawBody, signature: tampered, appSecret: secret }),
    false
  );
});
