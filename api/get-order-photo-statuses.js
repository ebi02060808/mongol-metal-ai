import { normalizePositiveBigintId } from "../lib/positive-bigint-id.js";
import { resolveLegacyPhotoMemberAccess, resolveAuthorizedLegacyPhotoStatuses } from "../lib/legacy-photo-api-policy.js";
export function createGetOrderPhotoStatusesHandler({ createClient, supabaseUrl, supabaseSecretKey } = {}) {
  if (typeof createClient !== "function") {
    throw new TypeError("createClient dependency is required");
  }
  return async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "POST method required" });
  }

  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) {
      return res.status(401).json({ success: false, message: "Нэвтрэх эрх шаардлагатай." });
    }

    const orderIds = req.body?.orderIds;
    const normalizedOrderIds = Array.isArray(orderIds)
      ? orderIds.map(normalizePositiveBigintId)
      : null;
    if (!normalizedOrderIds || normalizedOrderIds.length === 0 || normalizedOrderIds.length > 200 ||
        normalizedOrderIds.some(id => id === null)) {
      return res.status(400).json({ success: false, message: "Захиалгын жагсаалт буруу байна." });
    }

    const supabase = createClient(supabaseUrl, supabaseSecretKey);

    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData?.user) {
      return res.status(401).json({ success: false, message: "Нэвтрэх эрх хүчингүй байна." });
    }

    const userId = authData.user.id;
    const { data: member, error: memberError } = await supabase
      .from("admin_users")
      .select("user_id, role, owner_user_id, can_view_all_orders")
      .eq("user_id", userId)
      .in("role", ["admin", "employee"])
      .maybeSingle();

    const memberAccess = memberError ? null : resolveLegacyPhotoMemberAccess({
      userId,
      member
    });
    if (!memberAccess?.ok) {
      return res.status(403).json({ success: false, message: "Ажилтны эсвэл админы эрх шаардлагатай." });
    }

    const ownerUserId = memberAccess.ownerUserId;
    // Keep bigint IDs as canonical decimal strings; Number() can silently round them.
    // Keep PostgreSQL bigint IDs as canonical decimal strings; Number() can silently round them.
    const uniqueIds = [...new Set(normalizedOrderIds)];
    const { data: orders, error: ordersError } = await supabase
      .from("orders")
      .select("id, messenger_order_number, messenger_sender_id, assigned_to")
      .eq("user_id", ownerUserId)
      .in("id", uniqueIds);

    if (ordersError) throw ordersError;

    const visibleOrders = (orders || []).filter(order =>
      memberAccess.role === "admin" ||
      memberAccess.canViewAllOrders === true ||
      order.assigned_to === userId
    );
    const orderNumbers = [...new Set(
      visibleOrders
        .map(order => String(order.messenger_order_number || "").trim())
        .filter(Boolean)
    )];
    if (orderNumbers.length === 0) {
      return res.status(200).json({ success: true, photoOrderIds: [] });
    }

    const { data: sessions, error: sessionsError } = await supabase
      .from("messenger_sessions")
      .select("sender_id, order_id, order_number")
      .in("order_number", orderNumbers);
    if (sessionsError) throw sessionsError;

    const requestedSessionIds = (sessions || [])
      .filter(session =>
        session.order_id &&
        visibleOrders.some(order =>
          typeof order.messenger_sender_id === "string" &&
          order.messenger_sender_id.trim() &&
          String(order.messenger_order_number || "").trim() === String(session.order_number || "").trim() &&
          session.sender_id === order.messenger_sender_id
        )
      )
      .map(session => String(session.order_id));

    const sessionIds = [...new Set(requestedSessionIds)];
    if (sessionIds.length === 0) {
      return res.status(200).json({ success: true, photoOrderIds: [] });
    }

    const { data: photos, error: photosError } = await supabase
      .from("messenger_order_photos")
      .select("order_id, sender_id")
      .in("order_id", sessionIds);
    if (photosError) throw photosError;

    const mapping = resolveAuthorizedLegacyPhotoStatuses({
      visibleOrders,
      sessions: sessions || [],
      photos: photos || []
    });
    if (!mapping.ok) {
      return res.status(409).json({
        success: false,
        message: "Зургийн захиалгатай холболт тодорхойгүй байна."
      });
    }

    return res.status(200).json({
      success: true,
      photoOrderIds: mapping.photoOrderIds
    });
  } catch (error) {
    console.error("get-order-photo-statuses error:", error);
    return res.status(500).json({
      success: false,
      message: "Зурагтай захиалгын мэдээлэл авах үед алдаа гарлаа."
    });
  }
  };
}

export default async function handler(req, res) {
  const { createClient } = await import("@supabase/supabase-js");
  return createGetOrderPhotoStatusesHandler({
    createClient,
    supabaseUrl: process.env.SUPABASE_URL,
    supabaseSecretKey: process.env.SUPABASE_SECRET_KEY
  })(req, res);
}
