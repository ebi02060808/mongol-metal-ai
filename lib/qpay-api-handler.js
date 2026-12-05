import {
  buildAuthenticatedQPayCreateRequest,
  readBearerToken
} from "./qpay-server-boundary.js";
import { compareQPayInvoiceReplay } from "./qpay-invoice-contract.js";

function reply(res, status, body) {
  return res.status(status).json(body);
}

function safePublicIntent(intent) {
  return {
    requestId: intent.requestId,
    orderId: intent.orderId,
    amountMnt: intent.amountMnt,
    status: intent.status,
    invoiceId: intent.qpayInvoiceId || null,
    qrText: intent.qrText || null,
    qrImage: intent.qrImage || null,
    shortUrl: intent.shortUrl || null,
    urls: Array.isArray(intent.urls) ? intent.urls : []
  };
}

/**
 * Dependency-injected QPay invoice route orchestration.
 *
 * Required adapters:
 * - supabase.auth.getUser(accessToken): validates the token with Supabase Auth.
 * - loadMembership(userId): reads admin_users on the server.
 * - loadOrderForPayment({orderId, ownerUserId}): reads the owned order and
 *   computes its current outstanding balance on the server.
 * - intentStore.createOrGetWithReservation(intent, order): atomically locks the
 *   order, checks unreserved balance, and persists/loads the intent BEFORE QPay.
 * - intentStore.saveInvoice(requestId, invoice): persists the provider invoice.
 * - intentStore.markReviewRequired(requestId, reasonCode): best-effort review.
 * - buildProviderInvoicePayload({intent, order, membership}): uses server config.
 * - qpayClient.createInvoice(payload): injected Merchant V2 client.
 *
 * No Supabase credentials, database writes, or live network transport are
 * created here. The production adapter must implement atomic storage semantics.
 */
export function createQPayInvoiceHandler({
  supabase,
  loadMembership,
  loadOrderForPayment,
  intentStore,
  buildProviderInvoicePayload,
  qpayClient
}) {
  const dependencies = [
    supabase?.auth?.getUser,
    loadMembership,
    loadOrderForPayment,
    intentStore?.createOrGetWithReservation,
    intentStore?.saveInvoice,
    intentStore?.markReviewRequired,
    buildProviderInvoicePayload,
    qpayClient?.createInvoice
  ];
  if (dependencies.some(value => typeof value !== "function")) {
    throw new TypeError("QPay handler dependencies are incomplete.");
  }

  return async function handler(req, res) {
    if (req.method !== "POST") {
      return reply(res, 405, { success: false, error: "POST хүсэлт шаардлагатай." });
    }

    const accessToken = readBearerToken(req.headers?.authorization);
    if (!accessToken) {
      return reply(res, 401, { success: false, error: "Нэвтрэх эрх олдсонгүй." });
    }

    let user;
    try {
      const authResult = await supabase.auth.getUser(accessToken);
      user = authResult?.data?.user;
      if (authResult?.error || !user?.id) {
        return reply(res, 401, { success: false, error: "Нэвтрэлт хүчингүй байна." });
      }
    } catch {
      return reply(res, 401, { success: false, error: "Нэвтрэлт баталгаажсангүй." });
    }

    let membership;
    try {
      membership = await loadMembership(user.id);
    } catch {
      return reply(res, 503, { success: false, error: "Эрхийн мэдээллийг шалгаж чадсангүй." });
    }

    const effectiveMembership = membership?.role === "admin" &&
      (!membership.owner_user_id || !String(membership.owner_user_id).trim())
      ? { ...membership, owner_user_id: user.id }
      : membership;

    const boundary = buildAuthenticatedQPayCreateRequest({
      authenticatedUserId: user.id,
      body: req.body,
      membership: effectiveMembership
    });
    if (!boundary.ok) {
      const forbidden = boundary.reason === "payment_permission_denied";
      return reply(res, forbidden ? 403 : 400, {
        success: false,
        error: forbidden
          ? "QPay төлбөр хүлээн авах эрх олгогдоогүй байна."
          : "Захиалга эсвэл хүсэлтийн мэдээлэл буруу байна."
      });
    }

    let order;
    try {
      order = await loadOrderForPayment({
        orderId: boundary.intent.orderId,
        ownerUserId: boundary.ownerUserId
      });
    } catch {
      return reply(res, 503, { success: false, error: "Захиалгын төлбөрийн үлдэгдлийг шалгаж чадсангүй." });
    }
    if (!order || String(order.id) !== boundary.intent.orderId ||
        order.ownerUserId !== boundary.ownerUserId) {
      return reply(res, 404, { success: false, error: "Захиалга олдсонгүй." });
    }
    if (boundary.role === "employee" && order.assignedTo !== user.id) {
      return reply(res, 403, { success: false, error: "Зөвхөн өөрт хариуцуулсан захиалгад QPay нэхэмжлэл үүсгэнэ." });
    }
    if (!["Баталгаажсан", "Дууссан"].includes(order.status)) {
      return reply(res, 409, { success: false, error: "QPay төлбөрийг зөвхөн баталгаажсан захиалгад авна." });
    }
    let stored;
    try {
      stored = await intentStore.createOrGetWithReservation({
        ...boundary.intent,
        ownerUserId: boundary.ownerUserId
      }, order);
    } catch {
      return reply(res, 503, { success: false, error: "Төлбөрийн хүсэлтийг найдвартай хадгалж чадсангүй." });
    }
    if (!stored?.ok || !stored.intent) {
      const conflict = ["idempotency_conflict", "insufficient_available_balance"].includes(stored?.reason);
      return reply(res, conflict ? 409 : 503, {
        success: false,
        error: stored?.reason === "idempotency_conflict"
          ? "Энэ хүсэлтийн дугаарыг өөр дүн эсвэл захиалгад ашигласан байна."
          : stored?.reason === "insufficient_available_balance"
            ? "Өмнөх идэвхтэй QPay нэхэмжлэлүүдийг тооцоход үлдэгдэл хүрэлцэхгүй байна."
            : "Төлбөрийн хүсэлтийг хадгалж чадсангүй."
      });
    }

    const replay = compareQPayInvoiceReplay(stored.intent, boundary.intent);
    if (!replay.ok) {
      return reply(res, 409, { success: false, error: "Төлбөрийн хүсэлтийн мэдээлэл зөрж байна." });
    }
    if (!stored.created) {
      if (stored.intent.status === "pending" && stored.intent.qpayInvoiceId) {
        return reply(res, 200, {
          success: true,
          replay: true,
          invoice: safePublicIntent(stored.intent)
        });
      }
      return reply(res, 409, {
        success: false,
        reviewRequired: stored.intent.status === "review_required",
        error: stored.intent.status === "review_required"
          ? "Энэ хүсэлт шалгалтад шилжсэн. Давхар нэхэмжлэл үүсгэхгүй."
          : "Энэ хүсэлт боловсруулагдаж байна. Давхар нэхэмжлэл үүсгэхгүй."
      });
    }

    let providerPayload;
    try {
      providerPayload = await buildProviderInvoicePayload({
        intent: boundary.intent,
        order,
        membership
      });
    } catch {
      await intentStore.markReviewRequired(boundary.intent.requestId, "invoice_payload_build_failed").catch(() => {});
      return reply(res, 503, { success: false, reviewRequired: true, error: "Нэхэмжлэлийн тохиргоог шалгах шаардлагатай." });
    }

    let providerResult;
    try {
      if (!providerPayload || typeof providerPayload !== "object" ||
          Array.isArray(providerPayload)) {
        throw new Error("invalid_provider_payload");
      }
      providerResult = await qpayClient.createInvoice(providerPayload);
    } catch {
      providerResult = { ok: false, error: { code: "provider_response_uncertain" } };
    }
    if (!providerResult?.ok || !providerResult.invoice?.invoiceId) {
      const reasonCode = providerResult?.error?.code === "provider_timeout"
        ? "provider_timeout_uncertain"
        : "provider_invoice_create_failed";
      await intentStore.markReviewRequired(boundary.intent.requestId, reasonCode).catch(() => {});
      return reply(res, 202, {
        success: false,
        reviewRequired: true,
        error: "QPay нэхэмжлэлийн хариу тодорхойгүй байна. Давхар үүсгэхгүйгээр шалгана уу."
      });
    }

    try {
      const saved = await intentStore.saveInvoice(boundary.intent.requestId, providerResult.invoice);
      if (!saved?.ok || !saved.intent) throw new Error("invoice_persist_failed");
      return reply(res, 201, {
        success: true,
        replay: false,
        invoice: safePublicIntent(saved.intent)
      });
    } catch {
      await intentStore.markReviewRequired(boundary.intent.requestId, "invoice_persist_uncertain").catch(() => {});
      return reply(res, 503, {
        success: false,
        reviewRequired: true,
        error: "QPay нэхэмжлэл үүссэн байж болзошгүй. Давхар нэхэмжлэл үүсгэхгүйгээр шалгана уу."
      });
    }
  };
}
