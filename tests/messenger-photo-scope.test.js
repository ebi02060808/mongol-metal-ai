import test from "node:test";
import assert from "node:assert/strict";
import { selectTenantScopedPhotoRows } from "../lib/messenger-photo-scope.js";

const ownerA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ownerB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

test("photo rows are restricted to the exact owner, Page, and session", () => {
  const rows = [
    { id: "a1", owner_user_id: ownerA, page_id: "PAGE_A", session_id: "SESSION_A" },
    { id: "b1", owner_user_id: ownerB, page_id: "PAGE_B", session_id: "SESSION_B" },
    { id: "a2", owner_user_id: ownerA, page_id: "PAGE_B", session_id: "SESSION_A" },
    { id: "a3", owner_user_id: ownerA, page_id: "PAGE_A", session_id: "SESSION_B" },
    { id: "legacy", session_id: "SESSION_A" }
  ];

  assert.deepEqual(
    selectTenantScopedPhotoRows({
      ownerUserId: ownerA,
      pageId: "PAGE_A",
      sessionIds: ["SESSION_A"],
      photoRows: rows
    }),
    [rows[0]]
  );
});

test("photo scope fails closed when tenant identity is incomplete", () => {
  const valid = {
    ownerUserId: ownerA,
    pageId: "PAGE_A",
    sessionIds: ["SESSION_A"],
    photoRows: []
  };
  assert.throws(() => selectTenantScopedPhotoRows({ ...valid, ownerUserId: "" }), /MISSING_OWNER_USER_ID/);
  assert.throws(() => selectTenantScopedPhotoRows({ ...valid, pageId: "" }), /MISSING_PAGE_ID/);
  assert.throws(() => selectTenantScopedPhotoRows({ ...valid, sessionIds: [] }), /INVALID_SESSION_IDS/);
  assert.throws(() => selectTenantScopedPhotoRows({ ...valid, sessionIds: [""] }), /INVALID_SESSION_IDS/);
});
