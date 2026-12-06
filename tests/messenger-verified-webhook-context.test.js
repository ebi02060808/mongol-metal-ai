import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveVerifiedMessengerWebhookContext,
  buildMessengerTenantQueryScope
} from "../lib/messenger-verified-webhook-context.js";

const companies = [
  { id: "company-a", status: "active" },
  { id: "company-b", status: "active" }
];
const pageConnections = [
  {
    id: "connection-a", company_id: "company-a", page_id: "page-a",
    status: "active", credential_secret_ref: "secret://meta/page-a",
    access_token: "must-never-leak"
  },
  {
    id: "connection-b", company_id: "company-b", page_id: "page-b",
    status: "active", credential_secret_ref: "secret://meta/page-b"
  }
];
const event = (pageId, senderId, mid) => ({
  sender: { id: senderId }, recipient: { id: pageId },
  timestamp: 1700000000000, message: { mid, text: "private customer text" }
});
const payload = {
  object: "page",
  entry: [
    { id: "page-a", messaging: [event("page-a", "same-sender", "mid-a")] },
    { id: "page-b", messaging: [event("page-b", "same-sender", "mid-b")] }
  ]
};

test("signature verification is a mandatory first gate", () => {
  const result = resolveVerifiedMessengerWebhookContext({
    signatureVerified: false, payload, pageConnections, companies
  });
  assert.deepEqual(result, { ok: false, reason: "signature_not_verified", events: [] });
});

test("returns only trusted tenant routing metadata and secret references", () => {
  const result = resolveVerifiedMessengerWebhookContext({
    signatureVerified: true, payload, pageConnections, companies
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.events.map(event => [
    event.pageId, event.companyId, event.pageConnectionId, event.credentialSecretRef
  ]), [
    ["page-a", "company-a", "connection-a", "secret://meta/page-a"],
    ["page-b", "company-b", "connection-b", "secret://meta/page-b"]
  ]);
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("must-never-leak"), false);
  assert.equal(serialized.includes("private customer text"), false);
  assert.equal(serialized.includes("access_token"), false);
});

test("unknown Page rejects the entire batch before a dispatch context is returned", () => {
  const result = resolveVerifiedMessengerWebhookContext({
    signatureVerified: true, payload,
    pageConnections: pageConnections.filter(item => item.page_id !== "page-b"),
    companies
  });
  assert.deepEqual(result, {
    ok: false, reason: "page_not_connected", events: [], pageId: "page-b"
  });
});

test("ambiguous active Page mapping rejects the entire batch", () => {
  const result = resolveVerifiedMessengerWebhookContext({
    signatureVerified: true, payload,
    pageConnections: [...pageConnections, {
      id: "connection-b-duplicate", company_id: "company-a", page_id: "page-b",
      status: "active", credential_secret_ref: "secret://duplicate"
    }],
    companies
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "ambiguous_page_connection");
  assert.deepEqual(result.events, []);
});

test("missing server-side credential reference fails closed", () => {
  const result = resolveVerifiedMessengerWebhookContext({
    signatureVerified: true,
    payload: { object: "page", entry: [{ id: "page-a", messaging: [event("page-a", "s", "m")] }] },
    pageConnections: [{ ...pageConnections[0], credential_secret_ref: "" }],
    companies
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "missing_page_credential_reference");
  assert.deepEqual(result.events, []);
});

test("non-Page webhook payload is rejected", () => {
  const result = resolveVerifiedMessengerWebhookContext({
    signatureVerified: true, payload: { object: "user", entry: [] },
    pageConnections, companies
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "invalid_page_payload");
});

test("query scope requires all tenant and Page keys for each data relation", () => {
  const scope = buildMessengerTenantQueryScope({
    id: "connection-a", company_id: "company-a", page_id: "page-a", status: "active"
  });
  assert.deepEqual(scope, {
    ok: true,
    orders: { company_id: "company-a" },
    sessions: {
      company_id: "company-a",
      page_connection_id: "connection-a",
      page_id: "page-a"
    },
    photos: { company_id: "company-a", page_connection_id: "connection-a" },
    quotePdfs: { company_id: "company-a", page_connection_id: "connection-a" }
  });
});

test("inactive or incomplete Page connection cannot produce query scope", () => {
  for (const connection of [
    { id: "connection-a", company_id: "company-a", page_id: "page-a", status: "revoked" },
    { id: "connection-a", company_id: "company-a", status: "active" },
    null
  ]) {
    const result = buildMessengerTenantQueryScope(connection);
    assert.equal(result.ok, false);
    assert.deepEqual(result.events, []);
  }
});
