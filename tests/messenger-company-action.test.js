import test from "node:test";
import assert from "node:assert/strict";
import { authorizeMessengerCompanyAction } from "../lib/messenger-company-action.js";

const membership = (overrides = {}) => ({
  user_id: "user-a",
  company_id: "company-a",
  role: "owner",
  status: "active",
  capabilities: {
    "messenger.read": true,
    "orders.create": true,
    "orders.update": false
  },
  ...overrides
});
const page = (overrides = {}) => ({
  id: "page-connection-a",
  company_id: "company-a",
  page_id: "facebook-page-a",
  status: "active",
  ...overrides
});

test("allows an authorized company member to read its connected Page conversation", () => {
  const result = authorizeMessengerCompanyAction({
    userId: "user-a", memberships: [membership()], companyId: "company-a",
    pageConnection: page(), action: "read_conversation"
  });
  assert.equal(result.ok, true);
  assert.equal(result.pageConnectionId, "page-connection-a");
});

test("allows order creation only with orders.create capability", () => {
  assert.equal(authorizeMessengerCompanyAction({
    userId: "user-a", memberships: [membership()], companyId: "company-a",
    pageConnection: page(), action: "create_order"
  }).ok, true);
});

test("denies order photo attachment without orders.update capability", () => {
  assert.equal(authorizeMessengerCompanyAction({
    userId: "user-a", memberships: [membership()], companyId: "company-a",
    pageConnection: page(), action: "attach_order_photo"
  }).reason, "capability_forbidden");
});

test("denies access to another company's Page connection", () => {
  assert.equal(authorizeMessengerCompanyAction({
    userId: "user-a", memberships: [membership()], companyId: "company-a",
    pageConnection: page({ company_id: "company-b" }), action: "read_conversation"
  }).reason, "page_connection_company_mismatch");
});

test("denies inactive Page connections", () => {
  assert.equal(authorizeMessengerCompanyAction({
    userId: "user-a", memberships: [membership()], companyId: "company-a",
    pageConnection: page({ status: "revoked" }), action: "read_conversation"
  }).reason, "page_connection_inactive");
});

test("denies a user without active membership in the selected company", () => {
  assert.equal(authorizeMessengerCompanyAction({
    userId: "user-b", memberships: [membership()], companyId: "company-a",
    pageConnection: page(), action: "read_conversation"
  }).reason, "company_access_denied");
});

test("denies unsupported actions and missing Page connection", () => {
  assert.equal(authorizeMessengerCompanyAction({
    userId: "user-a", memberships: [membership()], companyId: "company-a",
    pageConnection: page(), action: "delete_company"
  }).reason, "unsupported_action");
  assert.equal(authorizeMessengerCompanyAction({
    userId: "user-a", memberships: [membership()], companyId: "company-a",
    pageConnection: null, action: "read_conversation"
  }).reason, "page_connection_missing");
});

test("does not treat legacy underscore aliases as canonical Messenger capabilities", () => {
  const legacyAliasOnly = membership({
    capabilities: { messenger_read: true }
  });
  assert.equal(authorizeMessengerCompanyAction({
    userId: "user-a", memberships: [legacyAliasOnly], companyId: "company-a",
    pageConnection: page(), action: "read_conversation"
  }).reason, "capability_forbidden");
});
