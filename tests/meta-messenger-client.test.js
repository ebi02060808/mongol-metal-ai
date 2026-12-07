import test from "node:test";
import assert from "node:assert/strict";
import { createMetaMessengerClient } from "../lib/meta-messenger-client.js";

function response(body, ok = true, status = ok ? 200 : 500) {
  return { ok, status, async json() { return body; } };
}

test("sendMessage uses injected fetch and never needs a real Meta request", async () => {
  const calls = [];
  const logs = [];
  const client = createMetaMessengerClient({
    accessToken: "synthetic-token",
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return response({ recipient_id: "synthetic-recipient" });
    },
    logger: { error: (...args) => logs.push(args) }
  });

  const result = await client.sendMessage("synthetic-recipient", "Тест");
  assert.equal(result.recipient_id, "synthetic-recipient");
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /graph\.facebook\.com\/v26\.0\/me\/messages/);
  assert.match(calls[0].url, /synthetic-token/);
  assert.equal(JSON.parse(calls[0].options.body).message.text, "Тест");
  assert.deepEqual(logs, []);
});

test("sendMessage reports only HTTP status through injected logger on provider failure", async () => {
  const logs = [];
  const client = createMetaMessengerClient({
    accessToken: "synthetic-token",
    fetchImpl: async () => response({ error: { message: "provider error" } }, false, 502),
    logger: { error: (...args) => logs.push(args) }
  });

  await client.sendMessage("synthetic-recipient", "Тест");
  assert.deepEqual(logs, [["Messenger send failed:", { status: 502 }]]);
});

test("sendFileAttachment uploads then sends the returned attachment id", async () => {
  const calls = [];
  const client = createMetaMessengerClient({
    accessToken: "synthetic-token",
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return calls.length === 1
        ? response({ attachment_id: "synthetic-attachment" })
        : response({ message_id: "synthetic-message" });
    },
    logger: { info() {} }
  });

  const result = await client.sendFileAttachment(
    "synthetic-recipient",
    Buffer.from("%PDF-test"),
    "quote.pdf"
  );
  assert.equal(result.message_id, "synthetic-message");
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /message_attachments/);
  assert.match(calls[1].url, /\/messages/);
  const sent = JSON.parse(calls[1].options.body);
  assert.equal(sent.message.attachment.payload.attachment_id, "synthetic-attachment");
});

test("failed upload stops before the send request", async () => {
  let calls = 0;
  const client = createMetaMessengerClient({
    accessToken: "synthetic-token",
    fetchImpl: async () => {
      calls++;
      return response({ error: { message: "synthetic upload failure" } }, false);
    },
    logger: { info() {} }
  });

  await assert.rejects(
    client.sendFileAttachment("synthetic-recipient", Buffer.from("%PDF-test"), "quote.pdf"),
    /synthetic upload failure/
  );
  assert.equal(calls, 1);
});

test("missing injected credentials or fetch fail at construction", () => {
  assert.throws(() => createMetaMessengerClient({ accessToken: "x" }), /fetchImpl/);
  assert.throws(() => createMetaMessengerClient({ fetchImpl: async () => {}, accessToken: "" }), /accessToken/);
});
