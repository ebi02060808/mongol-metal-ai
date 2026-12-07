import test from "node:test";
import assert from "node:assert/strict";
import { createLazySupabaseClient } from "../lib/lazy-supabase-client.js";

test("lazy client does not call the factory until first property access", () => {
  let calls = 0;
  const client = { marker: "ready" };
  const lazy = createLazySupabaseClient({
    createClientImpl: (url, key) => { calls++; assert.equal(url, "https://example.supabase.co"); assert.equal(key, "synthetic-test-key"); return client; },
    url: "https://example.supabase.co",
    key: "synthetic-test-key"
  });
  assert.equal(calls, 0);
  assert.equal(lazy.marker, "ready");
  assert.equal(calls, 1);
});

test("lazy client initializes once and binds methods to the real client", () => {
  let calls = 0;
  const client = {
    marker: "receiver",
    getMarker() { return this.marker; },
    from(table) { return { table, owner: this.marker }; }
  };
  const lazy = createLazySupabaseClient({
    createClientImpl: () => { calls++; return client; },
    url: "https://example.supabase.co",
    key: "synthetic-test-key"
  });
  assert.equal(lazy.getMarker(), "receiver");
  assert.deepEqual(lazy.from("orders"), { table: "orders", owner: "receiver" });
  assert.equal(lazy.marker, "receiver");
  assert.equal(calls, 1);
});

test("missing configuration fails on first use without calling the factory", () => {
  let calls = 0;
  const lazy = createLazySupabaseClient({
    createClientImpl: () => { calls++; return {}; },
    url: "",
    key: ""
  });
  assert.throws(() => lazy.from, /Supabase server configuration is missing/);
  assert.equal(calls, 0);
});

test("missing factory fails safely on first use", () => {
  const lazy = createLazySupabaseClient({ url: "https://example.supabase.co", key: "synthetic-test-key" });
  assert.throws(() => lazy.auth, /Supabase client factory is not configured/);
});

test("invalid factory result is rejected", () => {
  const lazy = createLazySupabaseClient({
    createClientImpl: () => null,
    url: "https://example.supabase.co",
    key: "synthetic-test-key"
  });
  assert.throws(() => lazy.from, /Supabase client factory returned an invalid client/);
});
