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

test("Supabase route client is lazy and does not construct a live client during module import", () => {
  assert.match(source, /import \{ createLazySupabaseClient \} from "\.\.\/lib\/lazy-supabase-client\.js";/);
  assert.match(source, /const supabase = createLazySupabaseClient\(\{/);
  assert.match(source, /createClientImpl: createClient/);
  assert.match(source, /key: process\.env\.SUPABASE_SECRET_KEY/);
  assert.doesNotMatch(source, /const supabase = createClient\(/);
});

test("webhook route delegates quote PDF generation to the injectable PDF builder", () => {
  assert.match(source, /import \{ createMessengerQuotePdfBuilder \} from "\.\.\/lib\/messenger-quote-pdf\.js";/);
  assert.match(source, /const buildMessengerQuotePdf = createMessengerQuotePdfBuilder\(\{/);
  assert.match(source, /loadJsPDF: \(\) => import\("jspdf"\)/);
  assert.match(source, /timeoutSignalFactory: milliseconds => AbortSignal\.timeout\(milliseconds\)/);
  assert.doesNotMatch(source, /async function buildMessengerQuotePdf\(/);
});

test("webhook route delegates Storage calls to the injectable adapter", () => {
  assert.match(source, /import \{ createMessengerStorageAdapter \} from "\.\.\/lib\/messenger-storage-adapter\.js";/);
  assert.match(source, /const messengerStorage = createMessengerStorageAdapter\(\{/);
  assert.match(source, /getStorage: \(\) => supabase\.storage/);
  assert.doesNotMatch(source, /supabase\.storage\s*\.from/);
  assert.match(source, /messengerStorage\.download\("quote-pdfs",/);
  assert.match(source, /messengerStorage\.upload\("quote-pdfs",/);
  assert.match(source, /storage: messengerStorage/);
  assert.match(source, /saveMessengerPhotoFile\(orderId, attachment\)/);
});


test("webhook delegates Messenger photo download and upload to the injectable photo service", () => {
  assert.match(source, /import \{ createMessengerPhotoStorageService \} from "\.\.\/lib\/messenger-photo-storage\.js";/);
  assert.match(source, /const saveMessengerPhotoFile = createMessengerPhotoStorageService\(\{/);
  assert.match(source, /fetchImpl: fetch/);
  assert.match(source, /storage: messengerStorage/);
  assert.match(source, /return saveMessengerPhotoFile\(orderId, attachment\);/);
  assert.doesNotMatch(source, /async function saveMessengerPhoto\(senderId, orderId, attachment\)[\s\S]*?const imageUrl = attachment\.payload\?\.url/);
});

test("webhook delegates confirmed-order row mapping to the pure confirmation helper", () => {
  assert.match(source, /import \{ buildMessengerOrderInsertRecord \} from "\.\.\/lib\/messenger-order-confirmation\.js";/);
  assert.match(source, /\.insert\(buildMessengerOrderInsertRecord\(\{/);
  assert.match(source, /adminUserId: admin\.user_id/);
  assert.match(source, /senderId,/);
  assert.doesNotMatch(source, /\.insert\(\{\s*customer_name: session\.customer_name/);
});
