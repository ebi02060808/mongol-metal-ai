import test from "node:test";
import assert from "node:assert/strict";
import { resolveLegacyOwnerCompanyMappings } from "../lib/legacy-owner-company-mapping.js";

const users = [
  { user_id: "owner-a", owner_user_id: "owner-a", role: "admin" },
  { user_id: "staff-a", owner_user_id: "owner-a", role: "employee" },
  { user_id: "owner-b", owner_user_id: "owner-b", role: "admin" },
  { user_id: "staff-b", owner_user_id: "owner-b", role: "employee" }
];

test("maps two legacy owner scopes to two distinct companies", () => {
  const result = resolveLegacyOwnerCompanyMappings({
    legacyAdminUsers: users,
    ownerCompanyMappings: [
      { legacy_owner_user_id: "owner-a", company_id: "company-a" },
      { legacy_owner_user_id: "owner-b", company_id: "company-b" }
    ]
  });
  assert.equal(result.ok, true);
  assert.equal(result.mappingCount, 2);
  assert.deepEqual(result.ownerCompanyByLegacyOwner, {
    "owner-a": "company-a",
    "owner-b": "company-b"
  });
});

test("does not merge two legacy owners into the same company", () => {
  const result = resolveLegacyOwnerCompanyMappings({
    legacyAdminUsers: users,
    ownerCompanyMappings: [
      { legacy_owner_user_id: "owner-a", company_id: "company-shared" },
      { legacy_owner_user_id: "owner-b", company_id: "company-shared" }
    ]
  });
  assert.deepEqual(result, {
    ok: false,
    reason: "company_mapped_to_multiple_legacy_owners"
  });
});

test("fails closed when an owner has no company mapping", () => {
  const result = resolveLegacyOwnerCompanyMappings({
    legacyAdminUsers: users,
    ownerCompanyMappings: [
      { legacy_owner_user_id: "owner-a", company_id: "company-a" }
    ]
  });
  assert.deepEqual(result, { ok: false, reason: "company_mapping_missing" });
});

test("fails closed when one owner has duplicate company mappings", () => {
  const result = resolveLegacyOwnerCompanyMappings({
    legacyAdminUsers: users,
    ownerCompanyMappings: [
      { legacy_owner_user_id: "owner-a", company_id: "company-a" },
      { legacy_owner_user_id: "owner-a", company_id: "company-a-duplicate" },
      { legacy_owner_user_id: "owner-b", company_id: "company-b" }
    ]
  });
  assert.deepEqual(result, { ok: false, reason: "company_mapping_ambiguous" });
});

test("fails closed when a legacy owner admin row is missing", () => {
  const result = resolveLegacyOwnerCompanyMappings({
    legacyAdminUsers: users.filter((row) => row.user_id !== "owner-b"),
    ownerCompanyMappings: [
      { legacy_owner_user_id: "owner-a", company_id: "company-a" },
      { legacy_owner_user_id: "owner-b", company_id: "company-b" }
    ]
  });
  assert.deepEqual(result, { ok: false, reason: "legacy_owner_admin_missing" });
});

test("fails closed when duplicate owner admin rows make ownership ambiguous", () => {
  const result = resolveLegacyOwnerCompanyMappings({
    legacyAdminUsers: [
      ...users,
      { user_id: "owner-a", owner_user_id: "owner-a", role: "admin" }
    ],
    ownerCompanyMappings: [
      { legacy_owner_user_id: "owner-a", company_id: "company-a" },
      { legacy_owner_user_id: "owner-b", company_id: "company-b" }
    ]
  });
  assert.deepEqual(result, { ok: false, reason: "legacy_owner_admin_ambiguous" });
});

test("rejects a legacy member with a missing owner reference", () => {
  const result = resolveLegacyOwnerCompanyMappings({
    legacyAdminUsers: [
      ...users,
      { user_id: "orphan-staff", owner_user_id: null, role: "employee" }
    ],
    ownerCompanyMappings: [
      { legacy_owner_user_id: "owner-a", company_id: "company-a" },
      { legacy_owner_user_id: "owner-b", company_id: "company-b" }
    ]
  });
  assert.deepEqual(result, {
    ok: false,
    reason: "legacy_member_missing_identity_or_owner"
  });
});

test("does not create a mapping when no legacy rows exist", () => {
  const result = resolveLegacyOwnerCompanyMappings({
    legacyAdminUsers: [],
    ownerCompanyMappings: []
  });
  assert.equal(result.ok, true);
  assert.equal(result.mappingCount, 0);
  assert.deepEqual(result.ownerCompanyByLegacyOwner, {});
});
