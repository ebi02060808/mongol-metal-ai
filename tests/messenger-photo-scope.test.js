import test from "node:test";
import assert from "node:assert/strict";
import { selectTenantScopedPhotoRows, selectTenantScopedSessions, buildTenantScopedPhotoStatuses } from "../lib/messenger-photo-scope.js";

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

test("session resolution uses explicit session id, owner, and Page—not sender or order number", () => {
  const rows = [
    { session_id: "S_A", owner_user_id: ownerA, page_id: "PAGE_A", sender_id: "same-sender", order_number: "DUPLICATE" },
    { session_id: "S_B", owner_user_id: ownerB, page_id: "PAGE_B", sender_id: "same-sender", order_number: "DUPLICATE" },
    { session_id: "S_C", owner_user_id: ownerA, page_id: "PAGE_B", sender_id: "same-sender", order_number: "DUPLICATE" }
  ];

  assert.deepEqual(
    selectTenantScopedSessions({
      ownerUserId: ownerA,
      pageId: "PAGE_A",
      requestedSessionIds: ["S_A", "S_B", "S_C"],
      sessionRows: rows
    }),
    [rows[0]]
  );
});

test("session resolution rejects missing tenant or Page identity", () => {
  const valid = {
    ownerUserId: ownerA,
    pageId: "PAGE_A",
    requestedSessionIds: ["S_A"],
    sessionRows: []
  };
  assert.throws(() => selectTenantScopedSessions({ ...valid, ownerUserId: "" }), /MISSING_OWNER_USER_ID/);
  assert.throws(() => selectTenantScopedSessions({ ...valid, pageId: "" }), /MISSING_PAGE_ID/);
  assert.throws(() => selectTenantScopedSessions({ ...valid, requestedSessionIds: [] }), /INVALID_SESSION_IDS/);
});

test("photo statuses join through tenant-scoped session IDs, not duplicate order numbers", () => {
  const orders = [
    { id: 101, owner_user_id: ownerA, page_id: "PAGE_A", session_id: "SA", order_number: "DUPLICATE" },
    { id: 202, owner_user_id: ownerB, page_id: "PAGE_B", session_id: "SB", order_number: "DUPLICATE" },
    { id: 303, owner_user_id: ownerA, page_id: "PAGE_B", session_id: "SC", order_number: "DUPLICATE" }
  ];
  const sessionRows = [
    { session_id: "SA", owner_user_id: ownerA, page_id: "PAGE_A", sender_id: "same" },
    { session_id: "SB", owner_user_id: ownerB, page_id: "PAGE_B", sender_id: "same" },
    { session_id: "SC", owner_user_id: ownerA, page_id: "PAGE_B", sender_id: "same" }
  ];
  const photoRows = [
    { id: "p1", owner_user_id: ownerA, page_id: "PAGE_A", session_id: "SA" },
    { id: "p2", owner_user_id: ownerB, page_id: "PAGE_B", session_id: "SB" },
    { id: "p3", owner_user_id: ownerA, page_id: "PAGE_B", session_id: "SC" }
  ];

  assert.deepEqual(
    buildTenantScopedPhotoStatuses({
      ownerUserId: ownerA,
      pageId: "PAGE_A",
      orders,
      sessionRows,
      photoRows
    }),
    [{ order_id: 101, has_photos: true, photo_count: 1 }]
  );
});

test("photo status fails closed when tenant or Page identity is absent", () => {
  const valid = { ownerUserId: ownerA, pageId: "PAGE_A", orders: [], sessionRows: [], photoRows: [] };
  assert.throws(() => buildTenantScopedPhotoStatuses({ ...valid, ownerUserId: "" }), /MISSING_OWNER_USER_ID/);
  assert.throws(() => buildTenantScopedPhotoStatuses({ ...valid, pageId: "" }), /MISSING_PAGE_ID/);
  assert.throws(() => buildTenantScopedPhotoStatuses({ ...valid, orders: null }), /INVALID_ORDERS/);
});
