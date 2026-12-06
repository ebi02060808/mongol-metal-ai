import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../api/webhook.js", import.meta.url), "utf8");

test("production webhook delegates outer payload validation to the pure gate", () => {
  assert.match(
    source,
    /import \{ classifyMetaWebhookPayload \} from "\.\.\/lib\/meta-webhook-payload-gate\.js";/
  );
  assert.match(source, /const payloadGate = classifyMetaWebhookPayload\(verifiedRequest\.payload\);/);
});

test("invalid and unsupported payloads return before Page event processing starts", () => {
  const gateStart = source.indexOf("const payloadGate = classifyMetaWebhookPayload(verifiedRequest.payload);");
  const invalidReturn = source.indexOf('return res.status(payloadGate.status).send("Invalid webhook payload");', gateStart);
  const unsupportedReturn = source.indexOf('return res.status(200).send("EVENT_RECEIVED");', invalidReturn);
  const bodyAssignment = source.indexOf("const body = verifiedRequest.payload;", unsupportedReturn);
  const eventLog = source.indexOf('console.info("Messenger webhook received:", { entryCount: body.entry.length });', bodyAssignment);
  const eventLoop = source.indexOf("for (const entry of body.entry)", eventLog);

  assert.ok(gateStart >= 0, "payload gate must be present");
  assert.ok(invalidReturn > gateStart, "invalid payload must return from the handler");
  assert.ok(unsupportedReturn > invalidReturn, "unsupported object must be acknowledged and returned");
  assert.ok(bodyAssignment > unsupportedReturn, "body processing must follow successful gate");
  assert.ok(eventLog > bodyAssignment, "event logging must follow successful gate");
  assert.ok(eventLoop > eventLog, "Page event iteration must follow successful gate");
});

test("raw signature verification remains before payload classification", () => {
  const signatureCheck = source.indexOf("const verifiedRequest = await verifyAndParseMetaWebhookRequest(req");
  const payloadGate = source.indexOf("const payloadGate = classifyMetaWebhookPayload(verifiedRequest.payload);");
  assert.ok(signatureCheck >= 0);
  assert.ok(payloadGate > signatureCheck);
});
