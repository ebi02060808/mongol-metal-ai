import { normalizePositiveBigintId } from "../lib/positive-bigint-id.js";
import { resolveLegacyPhotoMemberAccess, resolveLegacyPhotoOrderAccess, signAuthorizedLegacyOrderPhotos } from "../lib/legacy-photo-api-policy.js";
export function createGetOrderPhotosHandler({ createClient, supabaseUrl, supabaseSecretKey } = {}) {
  if (typeof createClient !== "function") {
    throw new TypeError("createClient dependency is required");
  }
  return async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      message: "GET method required"
    });
  }

  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Нэвтрэх эрх шаардлагатай."
      });
    }

    const supabase = createClient(supabaseUrl, supabaseSecretKey);

    // Нэвтэрсэн хэрэглэгчийг шалгах
    const { data: authData, error: authError } =
      await supabase.auth.getUser(token);

    if (authError || !authData?.user) {
      return res.status(401).json({
        success: false,
        message: "Нэвтрэх эрх хүчингүй байна."
      });
    }

    const userId = authData.user.id;

    // Админ эрх шалгах
    const { data: admin, error: adminError } = await supabase
      .from("admin_users")
      .select("user_id, role, owner_user_id, can_view_all_orders")
      .eq("user_id", userId)
      .in("role", ["admin", "employee"])
      .maybeSingle();

    const memberAccess = adminError ? null : resolveLegacyPhotoMemberAccess({
      userId,
      member: admin
    });

    if (!memberAccess?.ok) {
      return res.status(403).json({
        success: false,
        message: "Ажилтны эсвэл админы эрх шаардлагатай."
      });
    }

    const ownerUserId = memberAccess.ownerUserId;
    const orderId = normalizePositiveBigintId(req.query.orderId);

    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "Захиалгын ID буруу байна."
      });
    }

    // Захиалга тухайн админд хамаарах эсэхийг шалгах
    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id, messenger_order_number, messenger_sender_id, assigned_to")
      .eq("id", orderId)
      .eq("user_id", ownerUserId)
      .maybeSingle();

    if (orderError) throw orderError;

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Захиалга олдсонгүй."
      });
    }

    // Ажилтан зөвхөн өөрт оноосон захиалга эсвэл бүх захиалга харах эрхтэй үед зураг үзнэ.
    const orderAccess = resolveLegacyPhotoOrderAccess({
      userId,
      memberAccess,
      order
    });

    if (!orderAccess.ok) {
      return res.status(403).json({
        success: false,
        message: "Энэ захиалгын зургийг үзэх эрхгүй байна."
      });
    }

    if (!order.messenger_order_number) {
      return res.status(200).json({
        success: true,
        photos: []
      });
    }

    // Messenger захиалгын session олох
    const { data: sessions, error: sessionError } = await supabase
      .from("messenger_sessions")
      .select("sender_id, order_id, order_number")
      .eq("order_number", order.messenger_order_number)
      .eq("sender_id", order.messenger_sender_id);

    if (sessionError) throw sessionError;

    if (!sessions || sessions.length === 0) {
      return res.status(200).json({
        success: true,
        photos: []
      });
    }

    const sessionIds = sessions
      .map(item => item.order_id)
      .filter(Boolean);

    if (sessionIds.length === 0) {
      return res.status(200).json({
        success: true,
        photos: []
      });
    }

    // Session-тэй холбоотой зургуудыг авах
    const { data: photoRows, error: photoError } = await supabase
      .from("messenger_order_photos")
      .select("id, order_id, sender_id, file_path, created_at")
      .in("order_id", sessionIds)
      .eq("sender_id", order.messenger_sender_id)
      .order("created_at", { ascending: false });

    if (photoError) throw photoError;

    // Auth, owner scope, and employee assignment were checked above.
    // Only database-returned photo rows are passed to the signer.
    const signing = await signAuthorizedLegacyOrderPhotos({
      order,
      sessions,
      photoRows: photoRows || [],
      createSignedUrl: filePath => supabase
        .storage
        .from("messenger-photos")
        .createSignedUrl(filePath, 300)
    });
    if (!signing.ok) {
      return res.status(409).json({
        success: false,
        message: "Зургийн захиалгатай холболт тодорхойгүй байна."
      });
    }

    const photos = signing.photos;

    return res.status(200).json({
      success: true,
      photos
    });

  } catch (error) {
    console.error("get-order-photos error:", error);

    return res.status(500).json({
      success: false,
      message: "Зураг авах үед алдаа гарлаа."
    });
  }
  };
}

export default async function handler(req, res) {
  const { createClient } = await import("@supabase/supabase-js");
  return createGetOrderPhotosHandler({
    createClient,
    supabaseUrl: process.env.SUPABASE_URL,
    supabaseSecretKey: process.env.SUPABASE_SECRET_KEY
  })(req, res);
}
