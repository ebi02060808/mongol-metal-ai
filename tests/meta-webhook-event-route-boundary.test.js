import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../api/webhook.js", import.meta.url), "utf8");

test("production webhook uses the pure event-selection boundary", () => {
  assert.match(
    source,
    /import \{ selectProcessableMetaWebhookEvents \} from "\.\.\/lib\/meta-webhook-event-selection\.js";/
  );
  assert.match(source, /for \(const event of selectProcessableMetaWebhookEvents\(\[entry\]\)\)/);
});

test("legacy event side effects remain inside the selected-event loop", () => {
  const loop = source.indexOf("for (const event of selectProcessableMetaWebhookEvents([entry]))");
  const nextEntryLoop = source.indexOf("for (const entry of body.entry)", loop + 1);
  const supabaseUse = source.indexOf("await supabase", loop);
  const metaUse = source.indexOf("await sendMessage", loop);

  assert.ok(loop >= 0, "selected-event loop must exist");
  assert.ok(supabaseUse > loop, "Supabase operations must be downstream of event selection");
  assert.ok(metaUse > loop, "Messenger operations must be downstream of event selection");
  assert.ok(nextEntryLoop === -1 || (supabaseUse < nextEntryLoop && metaUse < nextEntryLoop));
});

test("payload signature verification and envelope validation precede event selection", () => {
  const signatureCheck = source.indexOf("const verifiedRequest = await verifyAndParseMetaWebhookRequest(req");
  const payloadGate = source.indexOf("const payloadGate = classifyMetaWebhookPayload(verifiedRequest.payload);");
  const selection = source.indexOf("for (const event of selectProcessableMetaWebhookEvents([entry]))");

  assert.ok(signatureCheck >= 0);
  assert.ok(payloadGate > signatureCheck);
  assert.ok(selection > payloadGate);
});
