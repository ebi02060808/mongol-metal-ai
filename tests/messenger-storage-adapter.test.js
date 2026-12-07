import test from "node:test";
import assert from "node:assert/strict";
import { createMessengerStorageAdapter } from "../lib/messenger-storage-adapter.js";

test("storage client is resolved lazily", async () => {
  let calls = 0;
  const adapter = createMessengerStorageAdapter({ getStorage() {
    calls++;
    return { from: () => ({ download: async () => ({ data: "file", error: null }) }) };
  } });
  assert.equal(calls, 0);
  assert.deepEqual(await adapter.download("quote-pdfs", "tenant/file.pdf"), { data: "file", error: null });
  assert.equal(calls, 1);
});

test("download preserves exact bucket, path, and provider result", async () => {
  const seen = [];
  const expected = { data: "synthetic-file", error: null };
  const adapter = createMessengerStorageAdapter({ getStorage: () => ({ from(name) {
    seen.push(["from", name]);
    return { download(path) { seen.push(["download", path]); return Promise.resolve(expected); } };
  } }) });
  assert.equal(await adapter.download("quote-pdfs", "user-1/quote.pdf"), expected);
  assert.deepEqual(seen, [["from", "quote-pdfs"], ["download", "user-1/quote.pdf"]]);
});

test("upload passes bytes and options unchanged", async () => {
  const seen = [], bytes = Buffer.from("synthetic");
  const options = { contentType: "application/pdf", upsert: true };
  const expected = { data: { path: "quote.pdf" }, error: null };
  const adapter = createMessengerStorageAdapter({ getStorage: () => ({ from(name) {
    seen.push(["from", name]);
    return { upload(path, file, opts) { seen.push(["upload", path, file, opts]); return Promise.resolve(expected); } };
  } }) });
  assert.equal(await adapter.upload("quote-pdfs", "quote.pdf", bytes, options), expected);
  assert.deepEqual(seen, [["from", "quote-pdfs"], ["upload", "quote.pdf", bytes, options]]);
});

test("adapter rejects invalid dependencies, buckets, paths, and methods", async () => {
  assert.throws(() => createMessengerStorageAdapter(), /getStorage/);
  await assert.rejects(createMessengerStorageAdapter({ getStorage: () => null }).download("quote-pdfs", "a.pdf"), /from/);
  await assert.rejects(createMessengerStorageAdapter({ getStorage: () => ({ from: () => null }) }).download("quote-pdfs", "a.pdf"), /bucket/);
  await assert.rejects(createMessengerStorageAdapter({ getStorage: () => ({ from: () => ({}) }) }).download("quote-pdfs", "a.pdf"), /download/);
  await assert.rejects(createMessengerStorageAdapter({ getStorage: () => ({ from: () => ({}) }) }).upload("quote-pdfs", "a.pdf", Buffer.from("x"), {}), /upload/);
  const valid = createMessengerStorageAdapter({ getStorage: () => ({ from: () => ({ download: async () => ({}) }) }) });
  await assert.rejects(valid.download("quote-pdfs", ""), /path/);
  await assert.rejects(valid.upload("", "a.pdf", Buffer.from("x"), {}), /bucket/);
});

test("provider exceptions propagate without being swallowed", async () => {
  const failure = new Error("synthetic storage failure");
  const adapter = createMessengerStorageAdapter({ getStorage: () => ({ from: () => ({ upload: async () => { throw failure; } }) }) });
  await assert.rejects(adapter.upload("messenger-photos", "order/photo.jpg", Buffer.from("x"), {}), e => e === failure);
});
