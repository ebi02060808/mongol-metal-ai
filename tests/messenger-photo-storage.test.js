import test from "node:test";
import assert from "node:assert/strict";
import { createMessengerPhotoStorageService } from "../lib/messenger-photo-storage.js";

function response({ bytes = Buffer.from("synthetic-image"), type = "image/jpeg", length, ok = true } = {}) {
  let index = 0, cancelled = false, released = false;
  const chunks = [bytes];
  return {
    ok,
    headers: { get(name) {
      if (name === "content-type") return type;
      if (name === "content-length") return length == null ? String(bytes.length) : String(length);
      return null;
    } },
    body: { getReader: () => ({
      async read() { return index < chunks.length ? { done: false, value: chunks[index++] } : { done: true }; },
      async cancel() { cancelled = true; },
      releaseLock() { released = true; }
    }) },
    state: () => ({ cancelled, released })
  };
}
function service(overrides = {}) {
  const calls = [];
  const storage = { async upload(...args) { calls.push(args); return { data: { path: args[1] }, error: null }; } };
  const save = createMessengerPhotoStorageService({
    fetchImpl: async (...args) => { calls.push(["fetch", ...args]); return response(); },
    storage, BufferCtor: Buffer, timeoutSignalFactory: ms => ({ timeout: ms }),
    now: () => 12345, randomUUIDImpl: () => "uuid-1", ...overrides
  });
  return { save, calls };
}

test("downloads allowed Messenger image and stores bytes with stable injected filename", async () => {
  const { save, calls } = service();
  assert.equal(await save(42, { payload: { url: "https://lookaside.fbsbx.com/image?id=1" } }), "42/12345-uuid-1.jpg");
  assert.equal(calls[0][0], "fetch");
  assert.equal(calls[0][2].redirect, "error");
  assert.equal(calls[0][2].signal.timeout, 15000);
  assert.equal(calls[1][0], "messenger-photos");
  assert.equal(calls[1][1], "42/12345-uuid-1.jpg");
  assert.equal(calls[1][3].contentType, "image/jpeg");
  assert.equal(calls[1][3].upsert, false);
});

test("rejects missing, malformed, insecure, credentialed, and untrusted image URLs before fetch", async () => {
  const { save, calls } = service();
  for (const url of [undefined, "not a url", "http://lookaside.fbsbx.com/a", "https://user@lookaside.fbsbx.com/a", "https://evil.example/a", "https://fbcdn.net/a"]) {
    await assert.rejects(save(1, { payload: { url } }));
  }
  assert.equal(calls.length, 0);
});

test("rejects failed responses, unsupported media, and oversized declared content before storage", async () => {
  for (const opts of [{ ok: false }, { type: "text/html" }, { length: 10 * 1024 * 1024 + 1 }]) {
    let uploads = 0;
    const r = response(opts);
    const save = createMessengerPhotoStorageService({
      fetchImpl: async () => r, storage: { upload: async () => { uploads++; return { error: null }; } },
      randomUUIDImpl: () => "id"
    });
    await assert.rejects(save(2, { payload: { url: "https://platform-lookaside.fbsbx.com/a" } }));
    assert.equal(uploads, 0);
  }
});

test("rejects missing body and enforces streaming size limit", async () => {
  const base = response();
  const noBody = createMessengerPhotoStorageService({
    fetchImpl: async () => ({ ...base, body: null }), storage: { upload: async () => ({ error: null }) },
    randomUUIDImpl: () => "id"
  });
  await assert.rejects(noBody(1, { payload: { url: "https://lookaside.fbsbx.com/a" } }), /өгөгдөл/);

  let uploads = 0, cancelled = false, released = false;
  const oversized = createMessengerPhotoStorageService({
    fetchImpl: async () => ({ ok: true, headers: { get: n => n === "content-type" ? "image/png" : null },
      body: { getReader: () => ({ async read() { return { done: false, value: Buffer.alloc(10 * 1024 * 1024 + 1) }; },
        async cancel() { cancelled = true; }, releaseLock() { released = true; } }) } }),
    storage: { upload: async () => { uploads++; return { error: null }; } }, randomUUIDImpl: () => "id"
  });
  await assert.rejects(oversized(1, { payload: { url: "https://lookaside.fbsbx.com/a" } }), /10 MB/);
  assert.equal(cancelled, true);
  assert.equal(released, true);
  assert.equal(uploads, 0);
});

test("propagates Storage errors and validates injected dependencies", async () => {
  const failure = new Error("synthetic upload failure");
  const broken = createMessengerPhotoStorageService({
    fetchImpl: async () => response(), storage: { upload: async () => ({ error: failure }) },
    randomUUIDImpl: () => "id"
  });
  await assert.rejects(broken(1, { payload: { url: "https://lookaside.fbsbx.com/a" } }), e => e === failure);
  assert.throws(() => createMessengerPhotoStorageService(), /fetchImpl/);
  assert.throws(() => createMessengerPhotoStorageService({ fetchImpl: fetch, storage: {}, randomUUIDImpl: () => "id" }), /storage/);
  assert.throws(() => createMessengerPhotoStorageService({ fetchImpl: fetch, storage: { upload() {} } }), /randomUUIDImpl/);
});
