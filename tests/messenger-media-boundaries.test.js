import test from "node:test";
import assert from "node:assert/strict";
import { runMessengerPhotoReadBoundary, runQuotePdfDeliveryBoundary } from "../lib/messenger-media-boundaries.js";

const connection = { id: "pc-a", company_id: "co-a", page_id: "page-a", status: "active", credential_secret_ref: "secret://page-a" };
const admin = { user_id: "admin-a", company_id: "co-a", role: "admin", status: "active" };
const employee = { user_id: "staff-a", company_id: "co-a", role: "employee", status: "active" };
const orders = [
  { id: "order-a", company_id: "co-a", assigned_to: "staff-a" },
  { id: "order-b", company_id: "co-b", assigned_to: "staff-b" }
];
const sessions = [
  { id: "session-a", company_id: "co-a", page_connection_id: "pc-a", page_id: "page-a", order_id: "order-a", sender_id: "sender-same" },
  { id: "session-b", company_id: "co-b", page_connection_id: "pc-b", page_id: "page-b", order_id: "order-b", sender_id: "sender-same" }
];
const photos = [
  { id: "photo-a", company_id: "co-a", session_id: "session-a", order_id: "order-a", storage_path: "co-a/orders/order-a/a.jpg" },
  { id: "photo-b", company_id: "co-b", session_id: "session-b", order_id: "order-b", storage_path: "co-b/orders/order-b/b.jpg" }
];
const quotePdfs = [{ id: "pdf-a", company_id: "co-a", page_connection_id: "pc-a", order_id: "order-a", storage_path: "co-a/orders/order-a/quote.pdf" }];
const loadRows = async scope => {
  assert.deepEqual(scope, { company_id: "co-a", page_connection_id: "pc-a", page_id: "page-a", order_id: "order-a" });
  return { orders, sessions, photos };
};

test("photo read signs only records returned for exact company/Page/order scope", async () => {
  const signedPaths = [];
  const result = await runMessengerPhotoReadBoundary({
    member: admin, connection, orderId: "order-a", loadRows,
    createSignedUrl: async path => { signedPaths.push(path); return "signed:" + path; }
  });
  assert.equal(result.ok, true);
  assert.deepEqual(signedPaths, ["co-a/orders/order-a/a.jpg"]);
  assert.deepEqual(result.photos.map(photo => photo.id), ["photo-a"]);
});
test("photo read never signs when member belongs to another company", async () => {
  let queried = false, signed = false;
  const result = await runMessengerPhotoReadBoundary({
    member: { ...admin, company_id: "co-b" }, connection, orderId: "order-a",
    loadRows: async () => { queried = true; return { orders, sessions, photos }; },
    createSignedUrl: async () => { signed = true; return "url"; }
  });
  assert.equal(result.reason, "unauthorized_tenant_or_page");
  assert.equal(queried, false); assert.equal(signed, false);
});
test("assigned employee can sign photos for their own order", async () => {\n  const result = await runMessengerPhotoReadBoundary({\n    member: employee, connection, orderId: "order-a", loadRows,\n    createSignedUrl: async path => "signed:" + path\n  });\n  assert.equal(result.ok, true);\n  assert.deepEqual(result.photos.map(photo => photo.id), ["photo-a"]);\n});\ntest("employee cannot sign photos for an unassigned order", async () => {
  let signed = false;
  const result = await runMessengerPhotoReadBoundary({
    member: { ...employee, user_id: "staff-other" }, connection, orderId: "order-a", loadRows,
    createSignedUrl: async () => { signed = true; return "url"; }
  });
  assert.equal(result.reason, "order_access_denied");
  assert.equal(signed, false);
});
test("photo metadata with cross-tenant or cross-order links is never signed", async () => {
  let signed = false;
  const result = await runMessengerPhotoReadBoundary({
    member: admin, connection, orderId: "order-a",
    loadRows: async () => ({ orders, sessions, photos: [...photos,
      { id: "bad", company_id: "co-a", session_id: "session-a", order_id: "order-b", storage_path: "co-a/orders/order-b/x.jpg" }
    ] }),
    createSignedUrl: async () => { signed = true; return "url"; }
  });
  assert.equal(result.ok, true);
  assert.equal(signed, true);
  assert.deepEqual(result.photos.map(photo => photo.id), ["photo-a"]);
});
test("PDF send uses only tenant-scoped metadata, recipient session, and Page credential", async () => {
  const calls = [];
  const result = await runQuotePdfDeliveryBoundary({
    member: admin, connection, orderId: "order-a",
    loadDeliveryRecords: async scope => {
      calls.push(["load", scope]); return { orders, sessions, photos, quotePdfs };
    },
    downloadPdf: async path => { calls.push(["download", path]); return Buffer.from("%PDF-mock"); },
    resolvePageCredential: async ref => { calls.push(["credential", ref]); return "server-token-a"; },
    sendPdf: async args => { calls.push(["send", args.senderId, args.pageAccessToken, args.companyId, args.pageConnectionId]); }
  });
  assert.deepEqual(result, { ok: true, sent: true });
  assert.deepEqual(calls.map(call => call[0]), ["load", "credential", "download", "send"]);
  assert.deepEqual(calls[0][1], { company_id: "co-a", page_connection_id: "pc-a", page_id: "page-a", order_id: "order-a" });
  assert.deepEqual(calls[3], ["send", "sender-same", "server-token-a", "co-a", "pc-a"]);
});
test("PDF delivery blocks ambiguous recipients before credential or send", async () => {
  const calls = [];
  const result = await runQuotePdfDeliveryBoundary({
    member: admin, connection, orderId: "order-a",
    loadDeliveryRecords: async () => ({ orders, sessions: [...sessions,
      { id: "session-a2", company_id: "co-a", page_connection_id: "pc-a", page_id: "page-a", order_id: "order-a", sender_id: "different-sender" }
    ], photos, quotePdfs }),
    downloadPdf: async () => { calls.push("download"); return Buffer.from("pdf"); },
    resolvePageCredential: async () => { calls.push("credential"); return "token"; },
    sendPdf: async () => { calls.push("send"); }
  });
  assert.equal(result.reason, "messenger_recipient_missing_or_ambiguous");
  assert.deepEqual(calls, []);
});
test("PDF delivery rejects ambiguous or traversal metadata without side effects", async () => {
  const calls = [];
  const result = await runQuotePdfDeliveryBoundary({
    member: admin, connection, orderId: "order-a",
    loadDeliveryRecords: async () => ({ orders, sessions, photos, quotePdfs: [
      ...quotePdfs, { ...quotePdfs[0], id: "pdf-bad", storage_path: "co-a/orders/order-a/../secret.pdf" }
    ] }),
    downloadPdf: async () => { calls.push("download"); return Buffer.from("pdf"); },
    resolvePageCredential: async () => { calls.push("credential"); return "token"; },
    sendPdf: async () => { calls.push("send"); }
  });
  assert.equal(result.reason, "quote_pdf_metadata_missing_or_ambiguous");
  assert.deepEqual(calls, []);
});
test("PDF delivery rejects a missing secret reference before reading or sending", async () => {
  const calls = [];
  const result = await runQuotePdfDeliveryBoundary({
    member: admin, connection: { ...connection, credential_secret_ref: null }, orderId: "order-a",
    loadDeliveryRecords: async () => { calls.push("load"); return { orders, sessions, photos, quotePdfs }; },
    downloadPdf: async () => { calls.push("download"); return Buffer.from("pdf"); },
    resolvePageCredential: async () => { calls.push("credential"); return "token"; },
    sendPdf: async () => { calls.push("send"); }
  });
  assert.equal(result.reason, "page_credential_unavailable");
  assert.deepEqual(calls, []);
});
test("revoked Page connection prevents repository, storage, credential, and Meta operations", async () => {
  const calls = [];
  const revoked = { ...connection, status: "revoked" };
  const photo = await runMessengerPhotoReadBoundary({
    member: admin, connection: revoked, orderId: "order-a",
    loadRows: async () => { calls.push("load"); return { orders, sessions, photos }; },
    createSignedUrl: async () => { calls.push("sign"); return "url"; }
  });
  const pdf = await runQuotePdfDeliveryBoundary({
    member: admin, connection: revoked, orderId: "order-a",
    loadDeliveryRecords: async () => { calls.push("load-pdf"); return { orders, sessions, photos, quotePdfs }; },
    downloadPdf: async () => { calls.push("download"); return Buffer.from("pdf"); },
    resolvePageCredential: async () => { calls.push("credential"); return "token"; },
    sendPdf: async () => { calls.push("send"); }
  });
  assert.equal(photo.reason, "unauthorized_tenant_or_page");
  assert.equal(pdf.reason, "unauthorized_tenant_or_page");
  assert.deepEqual(calls, []);
});
test("missing or multiple quote PDF metadata rows fail closed", async () => {
  for (const metadata of [[], [...quotePdfs, { ...quotePdfs[0], id: "duplicate" }]]) {
    const calls = [];
    const result = await runQuotePdfDeliveryBoundary({
      member: admin, connection, orderId: "order-a",
      loadDeliveryRecords: async () => ({ orders, sessions, photos, quotePdfs: metadata }),
      downloadPdf: async () => { calls.push("download"); return Buffer.from("pdf"); },
      resolvePageCredential: async () => { calls.push("credential"); return "token"; },
      sendPdf: async () => { calls.push("send"); }
    });
    assert.equal(result.reason, "quote_pdf_metadata_missing_or_ambiguous");
    assert.deepEqual(calls, []);
  }
});