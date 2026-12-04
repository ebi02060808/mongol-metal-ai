import test from "node:test";
import assert from "node:assert/strict";
import { jsPDF } from "jspdf";

test("installed jsPDF exposes the quote-generation API used by the Messenger webhook", () => {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true
  });

  assert.equal(typeof doc.addFileToVFS, "function");
  assert.equal(typeof doc.addFont, "function");
  assert.equal(typeof doc.setFont, "function");
  assert.equal(typeof doc.splitTextToSize, "function");
  assert.equal(typeof doc.text, "function");

  doc.text("Mongol Metal AI quote smoke test", 15, 20);
  const output = doc.output("arraybuffer");
  assert.ok(output instanceof ArrayBuffer);
  const header = Buffer.from(output).subarray(0, 5).toString("ascii");
  assert.equal(header, "%PDF-");
  assert.ok(output.byteLength > 500);
});
