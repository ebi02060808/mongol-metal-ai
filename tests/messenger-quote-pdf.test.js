import test from "node:test";
import assert from "node:assert/strict";
import { createMessengerQuotePdfBuilder } from "../lib/messenger-quote-pdf.js";

function makeJsPdfModule(outputBytes = 1600) {
  const calls = [];
  class FakeJsPDF {
    constructor(options) { calls.push(["constructor", options]); }
    addFileToVFS(...args) { calls.push(["addFileToVFS", ...args]); }
    addFont(...args) { calls.push(["addFont", ...args]); }
    setFont(...args) { calls.push(["setFont", ...args]); }
    setFillColor(...args) { calls.push(["setFillColor", ...args]); }
    rect(...args) { calls.push(["rect", ...args]); }
    setTextColor(...args) { calls.push(["setTextColor", ...args]); }
    setDrawColor(...args) { calls.push(["setDrawColor", ...args]); }
    line(...args) { calls.push(["line", ...args]); }
    addPage(...args) { calls.push(["addPage", ...args]); }
    setFontSize(...args) { calls.push(["setFontSize", ...args]); }
    text(...args) { calls.push(["text", ...args]); }
    splitTextToSize(...args) { calls.push(["splitTextToSize", ...args]); return args[0]; }
    output(type) {
      assert.equal(type, "arraybuffer");
      const bytes = new Uint8Array(outputBytes);
      bytes.set(Buffer.from("%PDF-1.4"));
      return bytes.buffer;
    }
  }
  return { module: { jsPDF: FakeJsPDF }, calls };
}

function response({ ok = true, bytes = new Uint8Array([1, 2, 3]) } = {}) {
  return { ok, arrayBuffer: async () => bytes.buffer };
}

const session = {
  order_number: "MP-TEST-001", customer_name: "Тест хэрэглэгч",
  phone: "99112233", address: "Улаанбаатар"
};
const items = [{
  product_type: "Металл цонх", width: 1.2, height: 1.5,
  area: 1.8, quantity: 1, unit_price: 420000,
  total_price: 756000, pricing_mode: "materials_included"
}];

test("PDF builder uses injected font fetcher, jsPDF loader, clock and signal", async () => {
  const calls = [];
  const fake = makeJsPdfModule();
  const fixedDate = new Date("2026-12-07T00:00:00.000Z");
  const build = createMessengerQuotePdfBuilder({
    fetchImpl: async (url, options) => {
      calls.push(["fetch", url, options]);
      return response();
    },
    loadJsPDF: async () => { calls.push(["loadJsPDF"]); return fake.module; },
    BufferCtor: Buffer,
    now: () => fixedDate,
    timeoutSignalFactory: ms => { calls.push(["timeout", ms]); return "synthetic-signal"; }
  });
  const pdf = await build(session, items, 123);
  assert.equal(calls[0][0], "fetch");
  assert.equal(calls[0][2].signal, "synthetic-signal");
  assert.deepEqual(calls[1], ["timeout", 20000]);
  assert.deepEqual(calls[2], ["loadJsPDF"]);
  assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(pdf.length >= 1000 && pdf.length <= 3 * 1024 * 1024);
  assert.ok(fake.calls.some(call => call[0] === "text"));
});

test("PDF builder fails clearly when font response is not successful", async () => {
  let loaded = false;
  const build = createMessengerQuotePdfBuilder({
    fetchImpl: async () => response({ ok: false }),
    loadJsPDF: async () => { loaded = true; return makeJsPdfModule().module; },
    BufferCtor: Buffer, now: () => new Date(), timeoutSignalFactory: () => null
  });
  await assert.rejects(() => build(session, items, 123), /Монгол кирилл фонт татагдсангүй/);
  assert.equal(loaded, false);
});

test("PDF builder rejects undersized or malformed PDF output", async () => {
  const build = createMessengerQuotePdfBuilder({
    fetchImpl: async () => response(),
    loadJsPDF: async () => makeJsPdfModule(300).module,
    BufferCtor: Buffer, now: () => new Date(), timeoutSignalFactory: () => null
  });
  await assert.rejects(() => build(session, items, 123), /PDF файлын хэмжээ эсвэл бүтэц буруу байна/);
});

test("PDF builder validates required injected dependencies", async () => {
  const build = createMessengerQuotePdfBuilder({ fetchImpl: null });
  await assert.rejects(() => build(session, items, 123), /dependencies are not configured/);
});
