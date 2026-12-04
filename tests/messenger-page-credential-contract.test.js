import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveMessengerPageCredential,
  toPublicMessengerPageConnection,
} from "../lib/messenger-page-credential-contract.js";

const companyA = { id: "company-a", status: "active" };
const companyB = { id: "company-b", status: "active" };
const pageA = {
  id: "connection-a",
  company_id: "company-a",
  facebook_page_id: "page-a",
  connection_status: "active",
};
const pageB = {
  id: "connection-b",
  company_id: "company-b",
  facebook_page_id: "page-b",
  connection_status: "active",
};

test("binds each active Page connection to its own server-side token", () => {
  const a = resolveMessengerPageCredential({
    pageConnection: pageA, company: companyA, pageAccessToken: "secret-token-a",
  });
  const b = resolveMessengerPageCredential({
    pageConnection: pageB, company: companyB, pageAccessToken: "secret-token-b",
  });
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(a.credential.pageAccessToken, "secret-token-a");
  assert.equal(b.credential.pageAccessToken, "secret-token-b");
  assert.notEqual(a.credential.pageAccessToken, b.credential.pageAccessToken);
  assert.equal(a.credential.companyId, "company-a");
  assert.equal(b.credential.companyId, "company-b");
});

test("rejects inactive Page connections", () => {
  assert.equal(resolveMessengerPageCredential({
    pageConnection: { ...pageA, connection_status: "revoked" },
    company: companyA,
    pageAccessToken: "secret",
  }).reason, "inactive_page");
});

test("rejects company mismatch and suspended company", () => {
  assert.equal(resolveMessengerPageCredential({
    pageConnection: pageA, company: companyB, pageAccessToken: "secret",
  }).reason, "company_mismatch");
  assert.equal(resolveMessengerPageCredential({
    pageConnection: pageA, company: { ...companyA, status: "suspended" }, pageAccessToken: "secret",
  }).reason, "company_inactive");
});

test("fails closed when the Page token is missing or blank", () => {
  for (const token of [undefined, null, "", "  "]) {
    assert.equal(resolveMessengerPageCredential({
      pageConnection: pageA, company: companyA, pageAccessToken: token,
    }).reason, "page_token_unavailable");
  }
});

test("public Page connection projection never exposes access tokens or secret fields", () => {
  const row = {
    ...pageA,
    page_access_token: "must-not-leak",
    encrypted_access_token: "also-private",
    app_secret: "private-app-secret",
  };
  const result = toPublicMessengerPageConnection(row);
  assert.equal(result.ok, true);
  assert.deepEqual(result.connection, {
    id: "connection-a",
    companyId: "company-a",
    facebookPageId: "page-a",
    connectionStatus: "active",
  });
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("must-not-leak"), false);
  assert.equal(serialized.includes("also-private"), false);
  assert.equal(serialized.includes("private-app-secret"), false);
});

test("rejects malformed public connection rows", () => {
  assert.equal(toPublicMessengerPageConnection(null).reason, "invalid_connection");
  assert.equal(toPublicMessengerPageConnection({ ...pageA, id: "" }).reason, "invalid_connection");
});
