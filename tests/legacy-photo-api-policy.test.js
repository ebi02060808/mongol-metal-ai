import test from "node:test";
import assert from "node:assert/strict";
import {
  signAuthorizedLegacyOrderPhotos,
  resolveAuthorizedLegacyPhotoStatuses,
  resolveLegacyPhotoMemberAccess,
  resolveLegacyPhotoOrderAccess
} from "../lib/legacy-photo-api-policy.js";

const order = { id: 101, messenger_order_number: "MP-101", messenger_sender_id: "sender-a" };
const sessions = [
  { sender_id: "sender-a", order_id: "session-a", order_number: "MP-101" },
  { sender_id: "sender-a", order_id: "session-b", order_number: "MP-102" }
];

test("single-order photo signing occurs only after an unambiguous authorized mapping", async () => {
  const signedPaths = [];
  const result = await signAuthorizedLegacyOrderPhotos({
    order,
    sessions: [sessions[0]],
    photoRows: [
      { id: 1, sender_id: "sender-a", order_id: "session-a", file_path: "db/session-a/photo.jpg", created_at: "2026-12-01" },
      { id: 2, sender_id: "sender-a", order_id: "unknown-session", file_path: "db/unknown/photo.jpg", created_at: "2026-12-01" }
    ],
    createSignedUrl: async path => {
      signedPaths.push(path);
      return { data: { signedUrl: "signed:" + path }, error: null };
    }
  });

  assert.equal(result.ok, true);
  assert.deepEqual(signedPaths, ["db/session-a/photo.jpg"]);
  assert.deepEqual(result.photos.map(photo => photo.id), [1]);
});

test("ambiguous session mapping returns before any signed URL is created", async () => {
  let signedCount = 0;
  const result = await signAuthorizedLegacyOrderPhotos({
    order,
    sessions: [
      sessions[0],
      { sender_id: "sender-a", order_id: "session-a2", order_number: "MP-101" }
    ],
    photoRows: [
      { id: 1, sender_id: "sender-a", order_id: "session-a", file_path: "private/photo.jpg" }
    ],
    createSignedUrl: async () => {
      signedCount += 1;
      return { data: { signedUrl: "signed" }, error: null };
    }
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, "ambiguous_order_number_session");
  assert.equal(signedCount, 0);
});

test("batch status fails closed for duplicate visible order numbers", () => {
  const result = resolveAuthorizedLegacyPhotoStatuses({
    visibleOrders: [order, { id: 102, messenger_order_number: "MP-101", messenger_sender_id: "sender-a" }],
    sessions: [sessions[0]],
    photos: [{ sender_id: "sender-a", order_id: "session-a" }]
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "duplicate_visible_order_number");
});

test("batch status maps only visible orders and ignores unknown photo sessions", () => {
  const result = resolveAuthorizedLegacyPhotoStatuses({
    visibleOrders: [order],
    sessions: [sessions[0]],
    photos: [{ sender_id: "sender-a", order_id: "session-a" }, { sender_id: "sender-a", order_id: "not-visible" }]
  });
  assert.deepEqual(result, { ok: true, photoOrderIds: [101] });
});


test("does not ask Storage to sign rows with missing IDs or empty paths", async () => {
  const signedPaths = [];
  const result = await signAuthorizedLegacyOrderPhotos({
    order,
    sessions: [sessions[0]],
    photoRows: [
      { id: 3, sender_id: "sender-a", order_id: "session-a", file_path: "" },
      { id: 4, sender_id: "sender-a", order_id: "session-a", file_path: "   " },
      { sender_id: "sender-a", order_id: "session-a", file_path: "private/no-id.jpg" },
      { id: 5, sender_id: "sender-a", order_id: "session-a", file_path: "private/valid.jpg" }
    ],
    createSignedUrl: async path => {
      signedPaths.push(path);
      return { data: { signedUrl: "signed:" + path }, error: null };
    }
  });

  assert.equal(result.ok, true);
  assert.deepEqual(signedPaths, ["private/valid.jpg"]);
  assert.deepEqual(result.photos.map(photo => photo.id), [5]);
});

test("Storage signing failures do not expose object paths or failed URLs", async () => {
  const result = await signAuthorizedLegacyOrderPhotos({
    order,
    sessions: [sessions[0]],
    photoRows: [
      { id: 6, sender_id: "sender-a", order_id: "session-a", file_path: "private/fails.jpg" }
    ],
    createSignedUrl: async () => ({
      data: null,
      error: { message: "private storage detail" }
    })
  });

  assert.deepEqual(result, { ok: true, photos: [] });
});

test("requires a signing callback and fails closed without invoking Storage", async () => {
  const result = await signAuthorizedLegacyOrderPhotos({
    order,
    sessions: [sessions[0]],
    photoRows: [{ id: 7, sender_id: "sender-a", order_id: "session-a", file_path: "private/photo.jpg" }]
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, "signed_url_callback_required");
  assert.deepEqual(result.photos, []);
});


test("member access accepts only the authenticated admin or employee record", () => {
  assert.deepEqual(resolveLegacyPhotoMemberAccess({
    userId: "admin-1",
    member: { user_id: "admin-1", role: "admin", owner_user_id: null }
  }), {
    ok: true,
    ownerUserId: "admin-1",
    role: "admin",
    canViewAllOrders: false
  });

  assert.equal(resolveLegacyPhotoMemberAccess({
    userId: "employee-1",
    member: { user_id: "someone-else", role: "admin" }
  }).ok, false);
  assert.equal(resolveLegacyPhotoMemberAccess({
    userId: "user-1",
    member: { user_id: "user-1", role: "viewer" }
  }).ok, false);
});

test("member access preserves the legacy owner scope for employees", () => {
  const result = resolveLegacyPhotoMemberAccess({
    userId: "employee-1",
    member: {
      user_id: "employee-1",
      role: "employee",
      owner_user_id: "company-owner",
      can_view_all_orders: false
    }
  });
  assert.deepEqual(result, {
    ok: true,
    ownerUserId: "company-owner",
    role: "employee",
    canViewAllOrders: false
  });
});

test("admin can read an owner-scoped order regardless of assignment", () => {
  const memberAccess = resolveLegacyPhotoMemberAccess({
    userId: "admin-1",
    member: { user_id: "admin-1", role: "admin" }
  });
  assert.deepEqual(resolveLegacyPhotoOrderAccess({
    userId: "admin-1",
    memberAccess,
    order: { id: 10, assigned_to: "employee-2" }
  }), { ok: true });
});

test("employee can read assigned order but cannot read unassigned order", () => {
  const memberAccess = resolveLegacyPhotoMemberAccess({
    userId: "employee-1",
    member: {
      user_id: "employee-1",
      role: "employee",
      can_view_all_orders: false
    }
  });
  assert.deepEqual(resolveLegacyPhotoOrderAccess({
    userId: "employee-1",
    memberAccess,
    order: { id: 11, assigned_to: "employee-1" }
  }), { ok: true });
  assert.deepEqual(resolveLegacyPhotoOrderAccess({
    userId: "employee-1",
    memberAccess,
    order: { id: 12, assigned_to: "employee-2" }
  }), { ok: false, reason: "legacy_photo_order_not_assigned" });
});

test("employee read-all permission is honored only when exactly true", () => {
  const memberAccess = resolveLegacyPhotoMemberAccess({
    userId: "employee-1",
    member: {
      user_id: "employee-1",
      role: "employee",
      can_view_all_orders: true
    }
  });
  assert.deepEqual(resolveLegacyPhotoOrderAccess({
    userId: "employee-1",
    memberAccess,
    order: { id: 13, assigned_to: "employee-2" }
  }), { ok: true });

  const untrustedGrant = resolveLegacyPhotoMemberAccess({
    userId: "employee-1",
    member: {
      user_id: "employee-1",
      role: "employee",
      can_view_all_orders: "true"
    }
  });
  assert.deepEqual(resolveLegacyPhotoOrderAccess({
    userId: "employee-1",
    memberAccess: untrustedGrant,
    order: { id: 14, assigned_to: "employee-2" }
  }), { ok: false, reason: "legacy_photo_order_not_assigned" });
});


test("foreign sender session with a colliding order number cannot authorize photo signing", async () => {
  let signedCount = 0;
  const result = await signAuthorizedLegacyOrderPhotos({
    order,
    sessions: [{ sender_id: "sender-b", order_id: "foreign-session", order_number: "MP-101" }],
    photoRows: [{ id: 99, sender_id: "sender-b", order_id: "foreign-session", file_path: "foreign/photo.jpg" }],
    createSignedUrl: async () => {
      signedCount += 1;
      return { data: { signedUrl: "signed" }, error: null };
    }
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.photos, []);
  assert.equal(signedCount, 0);
});

test("batch photo status ignores colliding order number rows owned by another sender", () => {
  const result = resolveAuthorizedLegacyPhotoStatuses({
    visibleOrders: [order],
    sessions: [{ sender_id: "sender-b", order_id: "foreign-session", order_number: "MP-101" }],
    photos: [{ sender_id: "sender-b", order_id: "foreign-session" }]
  });
  assert.deepEqual(result, { ok: true, photoOrderIds: [] });
});

test("single photo signing fails closed when the order has no sender identity", async () => {
  let signedCount = 0;
  const result = await signAuthorizedLegacyOrderPhotos({
    order: { id: 101, messenger_order_number: "MP-101" },
    sessions,
    photoRows: [{ id: 1, sender_id: "sender-a", order_id: "session-a", file_path: "private/photo.jpg" }],
    createSignedUrl: async () => {
      signedCount += 1;
      return { data: { signedUrl: "signed" }, error: null };
    }
  });
  assert.deepEqual(result, {
    ok: false,
    reason: "legacy_photo_sender_identity_missing",
    photos: []
  });
  assert.equal(signedCount, 0);
});
