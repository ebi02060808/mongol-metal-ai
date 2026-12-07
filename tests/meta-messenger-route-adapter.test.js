import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../api/webhook.js", import.meta.url), "utf8");

test("webhook route imports and lazily constructs the injectable Messenger adapter", () => {
  assert.match(source, /import \{ createMetaMessengerClient \} from "\.\.\/lib\/meta-messenger-client\.js";/);
  assert.match(source, /function getMetaMessengerClient\(\)/);
  assert.match(source, /fetchImpl: fetch/);
  assert.match(source, /accessToken: process\.env\.PAGE_ACCESS_TOKEN/);
  assert.match(source, /return getMetaMessengerClient\(\)\.sendMessage\(senderId, text\);/);
  assert.match(source, /return getMetaMessengerClient\(\)\.sendFileAttachment\(senderId, fileBuffer, fileName\);/);
});

test("Meta adapter construction is lazy, so importing the route does not require live credentials", () => {
  const factoryStart = source.indexOf("function getMetaMessengerClient()");
  const construction = source.indexOf("metaMessengerClient = createMetaMessengerClient({", factoryStart);
  const firstHandler = source.indexOf("export default async function handler");
  assert.ok(factoryStart > 0);
  assert.ok(construction > factoryStart);
  assert.ok(firstHandler > construction);
  assert.match(source.slice(factoryStart, construction), /if \(!metaMessengerClient\)/);
});
