import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMessengerConversationIdentity,
  resolveMessengerPageConnection,
} from "../lib/messenger-page-connection-contract.js";

const activeA = {
  id: "page-connection-a",
  company_id: "company-a",
  facebook_page_id: "fb-page-100",
  connection_status: "active",
};
const activeB = {
  id: "page-connection-b",
  company_id: "company-b",
  facebook_page_id: "fb-page-200",
  connection_status: "active",
};

test("routes a known active Page to its trusted company", () => {
  assert.deepEqual(
    resolveMessengerPageConnection({
      recipientPageId: "fb-page-200",
      pageConnections: [activeA, activeB],
    }),
    {
      ok: true,
      pageConnectionId: "page-connection-b",
      companyId: "company-b",
      facebookPageId: "fb-page-200",
    }
  );
});

test("rejects unknown Page IDs without a legacy fallback", () => {
  assert.deepEqual(
    resolveMessengerPageConnection({
      recipientPageId: "fb-page-999",
      pageConnections: [activeA],
    }),
    { ok: false, reason: "unknown_page" }
  );
});

test("rejects disconnected, revoked, pending, and error connections", () => {
  for (const status of ["disconnected", "revoked", "pending", "error"]) {
    assert.deepEqual(
      resolveMessengerPageConnection({
        recipientPageId: "fb-page-100",
        pageConnections: [{ ...activeA, connection_status: status }],
      }),
      { ok: false, reason: "inactive_page" }
    );
  }
});

test("rejects duplicate Page ID matches as ambiguous", () => {
  assert.deepEqual(
    resolveMessengerPageConnection({
      recipientPageId: "fb-page-100",
      pageConnections: [activeA, { ...activeA, id: "page-connection-other", company_id: "company-b" }],
    }),
    { ok: false, reason: "ambiguous_page" }
  );
});

test("rejects a connection without a company or connection identifier", () => {
  assert.deepEqual(
    resolveMessengerPageConnection({
      recipientPageId: "fb-page-100",
      pageConnections: [{ ...activeA, company_id: "" }],
    }),
    { ok: false, reason: "invalid_connection" }
  );
});

test("rejects malformed lookup inputs", () => {
  assert.deepEqual(resolveMessengerPageConnection({ recipientPageId: "", pageConnections: [activeA] }), {
    ok: false,
    reason: "invalid_input",
  });
  assert.deepEqual(resolveMessengerPageConnection({ recipientPageId: "fb-page-100", pageConnections: null }), {
    ok: false,
    reason: "invalid_input",
  });
});

test("conversation identity requires all three tenant-scoped keys", () => {
  assert.deepEqual(
    buildMessengerConversationIdentity({
      companyId: "company-a",
      pageConnectionId: "page-connection-a",
      senderId: "sender-1",
    }),
    {
      ok: true,
      companyId: "company-a",
      pageConnectionId: "page-connection-a",
      senderId: "sender-1",
    }
  );
});

test("the same sender on different Page connections has distinct identities", () => {
  const first = buildMessengerConversationIdentity({
    companyId: "company-a",
    pageConnectionId: "page-connection-a",
    senderId: "same-sender",
  });
  const second = buildMessengerConversationIdentity({
    companyId: "company-b",
    pageConnectionId: "page-connection-b",
    senderId: "same-sender",
  });
  assert.notDeepEqual(first, second);
});

test("rejects incomplete conversation identities", () => {
  for (const input of [
    { companyId: "", pageConnectionId: "page-a", senderId: "sender" },
    { companyId: "company", pageConnectionId: "", senderId: "sender" },
    { companyId: "company", pageConnectionId: "page-a", senderId: "" },
    {},
  ]) {
    assert.deepEqual(buildMessengerConversationIdentity(input), {
      ok: false,
      reason: "invalid_identity",
    });
  }
});
