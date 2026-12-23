import { createClient } from "@supabase/supabase-js";
import { normalizePositiveBigintId } from "../lib/positive-bigint-id.js";
import { validateMarkUnpaidBalancePaidRequest, createMarkUnpaidBalancePaidRpcArgs, normalizeMarkUnpaidBalancePaidResult } from "../lib/order-unpaid-balance-contract.js";

export function isValidCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function money(value) {
  return Number(value || 0).toLocaleString("mn-MN") + " ₮";
}

function parseAreaFromSize(size) {
  // Жишээ: "1. 1.5 × 2.2 м, 1 ш" эсвэл "1.5x2.2"
  const match = String(size || "").match(/(\d+(?:[.,]\d+)?)\s*[×xX*]\s*(\d+(?:[.,]\d+)?)/);
  if (!match) return null;
  const width = Number(match[1].replace(",", "."));
  const height = Number(match[2].replace(",", "."));
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  return width * height;
}

export function createUpdateOrderStatusHandler({ supabaseClient, fetchImpl = fetch, logger = console } = {}) {
  if (!supabaseClient) throw new Error("supabaseClient is required");
  const supabase = supabaseClient;

  return async function updateOrderStatusHandler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "POST хүсэлт шаардлагатай." });
  }

  try {
    const accessToken = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!accessToken) return res.status(401).json({ error: "Нэвтрэх эрх олдсонгүй." });

    const { data: { user }, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !user) return res.status(401).json({ error: "Нэвтрэлт хүчингүй байна." });

    const { data: admin, error: adminError } = await supabase
      .from("admin_users").select("role, owner_user_id, can_confirm_orders, can_receive_payments, can_close_orders").eq("user_id", user.id).maybeSingle();
    if (adminError || !admin || !["admin", "employee"].includes(admin.role)) {
      return res.status(403).json({ error: "Ажилтны эсвэл админы эрх шаардлагатай." });
    }

    const ownerUserId = admin.owner_user_id || user.id;
    const isAdmin = admin.role === "admin";
    const { orderId: rawOrderId, newStatus, confirmationIncome, remainingIncome, unpaidBalance } = req.body || {};
    const normalizedOrderId = normalizePositiveBigintId(rawOrderId);
    const allowedStatuses = ["Шинэ", "Холбогдсон", "Үнийн санал", "Баталгаажсан", "Дууссан"];
    if (!normalizedOrderId || !allowedStatuses.includes(newStatus)) {
      return res.status(400).json({ error: "Захиалга эсвэл төлөв буруу байна." });
    }

    const { data: order, error: fetchError } = await supabase
      .from("orders")
      .select("*")
      .eq("id", normalizedOrderId)
      .eq("user_id", ownerUserId)
      .maybeSingle();

    if (fetchError) return res.status(500).json({ error: "Захиалгын мэдээллийг шалгахад серверийн алдаа гарлаа." });
    if (!order) return res.status(404).json({ error: "Захиалга олдсонгүй." });

    const workPending = "Хүлээгдэж байна";
    const productionStatus = order.production_status || workPending;
    const installationStatus = order.installation_status || workPending;
    // Одоогийн ажлын явц нь зөвхөн үйлдвэрлэл + суурилуулалт гэсэн хоёр шаттай.
    // Хуучин site_installation_status багана нь өмнөх гурван шаттай хувилбарын үлдэгдэл тул
    // захиалгыг дуусгах нөхцөлд тооцохгүй.
    if (newStatus === "Дууссан" && String(order.status || "") !== "Дууссан" &&
        [productionStatus, installationStatus].some(value => value !== "Дууссан")) {
      return res.status(409).json({
        error: "Захиалгыг дуусгахын өмнө үйлдвэрлэл болон суурилуулалтын хоёр шат хоёулаа Дууссан байх шаардлагатай."
      });
    }
    if (["Шинэ", "Холбогдсон", "Үнийн санал"].includes(newStatus) &&
        [productionStatus, installationStatus].some(value => value !== workPending && value !== "Эхлээгүй" && value !== "Төлөвлөсөн")) {
      return res.status(409).json({
        error: "Ажлын явц эхэлсэн тул захиалгын төлөвийг буцаах боломжгүй. Админ ажлын дарааллыг шалгана уу."
      });
    }

    // Ижил төлөвийг дахин сонгоход Messenger-т давхар мэдэгдэл/үнийн санал илгээхгүй.
    const currentStatus = String(order.status || "Шинэ").startsWith("Шинэ захиалга")
      ? "Шинэ"
      : String(order.status || "Шинэ");

    // Ажилтан зөвхөн өөрт хариуцуулсан захиалгын төлөвийг өөрчилнө.
    // Админ батлах шаардлагагүй; сервер дээр тухайн ажилтны тусгай эрхийг шалгана.
    if (!isAdmin) {
      if (order.assigned_to !== user.id) {
        return res.status(403).json({ error: "Зөвхөн өөрт хариуцуулсан захиалгын төлөвийг өөрчлөх боломжтой." });
      }
      if (currentStatus === "Дууссан") {
        return res.status(403).json({ error: "Дууссан захиалгын төлөвийг ажилтан дахин өөрчлөх боломжгүй." });
      }
      if (currentStatus === "Баталгаажсан" && newStatus !== "Дууссан") {
        return res.status(403).json({ error: "Баталгаажсан захиалгыг зөвхөн дуусгах шатанд шилжүүлж болно." });
      }
      const canConfirm = admin.can_confirm_orders === true;
      const canReceivePayments = admin.can_receive_payments === true;
      const canClose = admin.can_close_orders === true;
      if (newStatus === "Баталгаажсан" && (!canConfirm || !canReceivePayments)) {
        return res.status(403).json({ error: "Баталгаажуулахын тулд захиалга баталгаажуулах болон төлбөр хүлээн авах эрх шаардлагатай." });
      }
      if (newStatus === "Дууссан" && (!canClose || !canReceivePayments)) {
        return res.status(403).json({ error: "Захиалга дуусгахын тулд дуусгах болон төлбөр хүлээн авах эрх шаардлагатай." });
      }
      if (!["Баталгаажсан", "Дууссан"].includes(newStatus) && !canConfirm) {
        return res.status(403).json({ error: "Захиалгын төлөв өөрчлөх эрх олгогдоогүй байна." });
      }
    }
    if (req.body?.updateUnpaidBalanceOnly === true) {
      const amount = Number(unpaidBalance);
      if (!isAdmin) return res.status(403).json({ error: "Үлдэгдэл засах эрх зөвхөн админд байна." });
      if (newStatus !== "Дууссан" || currentStatus !== "Дууссан" ||
          !Number.isFinite(amount) || amount < 0 || amount > 100000000000) {
        return res.status(400).json({ error: "Дууссан захиалгын төлөгдөөгүй үлдэгдлийн дүн буруу байна." });
      }
      const { error: balanceUpdateError } = await supabase.from("orders")
        .update({ unpaid_balance: amount })
        .eq("id", normalizedOrderId)
        .eq("user_id", ownerUserId);
      if (balanceUpdateError) return res.status(500).json({ error: "Үлдэгдлийг хадгалахад серверийн алдаа гарлаа." });
      return res.status(200).json({ success: true, message: "Төлөгдөөгүй үлдэгдэл шинэчлэгдлээ." });
    }

    if (req.body?.markUnpaidBalancePaid === true) {
      const validation = validateMarkUnpaidBalancePaidRequest({
        isAdmin, newStatus, currentStatus, entryDate: req.body?.entryDate
      });
      if (!validation.ok) return res.status(validation.status).json({ error: validation.error });
      const entryDate = validation.entryDate;
      const { data: paymentResult, error: paymentError } = await supabase.rpc(
        "mark_order_unpaid_balance_paid",
        createMarkUnpaidBalancePaidRpcArgs({
          orderId: normalizedOrderId, ownerUserId, actorUserId: user.id, entryDate
        })
      );
      if (paymentError) return res.status(500).json({ error: "Үлдэгдэл төлбөрийг бүртгэхэд серверийн алдаа гарлаа." });
      const normalizedPaymentResult = normalizeMarkUnpaidBalancePaidResult(paymentResult);
      return res.status(200).json({
        success: true,
        amount: normalizedPaymentResult.amount,
        alreadyPaid: normalizedPaymentResult.alreadyPaid,
        incomeRecorded: normalizedPaymentResult.incomeRecorded,
        message: normalizedPaymentResult.alreadyPaid
          ? "Энэ захиалгын үлдэгдэл өмнө нь төлөгдсөн байна."
          : "Үлдэгдэл төлбөр орлогод бүртгэгдэж, захиалгын үлдэгдэл 0 боллоо."
      });
    }

    if (currentStatus === newStatus) {
      return res.status(409).json({
        error: newStatus === "Үнийн санал"
          ? "Энэ захиалгад үнийн санал өмнө нь илгээгдсэн байна. Давхар илгээхээс хамгааллаа."
          : "Захиалга аль хэдийн энэ төлөвтэй байна."
      });
    }

    if (newStatus === "Дууссан" && (!Number.isFinite(Number(unpaidBalance)) || Number(unpaidBalance) < 0 || Number(unpaidBalance) > 100000000000)) {
      return res.status(400).json({ error: "Гараар оруулсан төлөгдөөгүй үлдэгдлийн дүн буруу байна." });
    }

    const pageToken = process.env.PAGE_ACCESS_TOKEN;

    // Үнийн санал төлөв сонгоход эхлээд харилцагчаас Messenger-ээр авах эсэхийг асууна.
    if (newStatus === "Үнийн санал") {
      if (!order.messenger_sender_id) {
        return res.status(400).json({
          error: "Энэ захиалгад Messenger хэрэглэгчийн ID байхгүй тул үнийн саналын асуулт илгээх боломжгүй."
        });
      }
      if (!pageToken) {
        return res.status(500).json({ error: "Messenger-ийн Page тохиргоо олдсонгүй." });
      }

      const messengerResponse = await fetchImpl("https://graph.facebook.com/v26.0/me/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient: { id: order.messenger_sender_id },
          message: {
            text: "Сайн байна уу, " + (order.customer_name || "хүндэт харилцагч") +
              " аа. 😊\\n\\nТаны захиалгын үнийн санал бэлэн боллоо. Messenger-ээр үнийн саналаа авах уу?",
            quick_replies: [
              { content_type: "text", title: "Тийм, авъя", payload: "SEND_ORDER_QUOTE:" + order.id },
              { content_type: "text", title: "Үгүй, баярлалаа", payload: "DECLINE_ORDER_QUOTE:" + order.id }
            ]
          },
          access_token: pageToken
        })
      });
      const messengerResult = await messengerResponse.json();
      if (!messengerResponse.ok || messengerResult.error) {
        logger.error("Messenger quote question send error:", messengerResult);
        return res.status(502).json({
          error: "Үнийн санал авах эсэх асуулт Messenger-ээр илгээгдсэнгүй. Захиалгын төлөв өөрчлөгдөөгүй."
        });
      }
    }

    // Баталгаажсан үед урьдчилгаа эсвэл бүтэн төлбөрийг тусдаа ангиллаар бүртгэнэ.
    let confirmationIncomeEntryId = null;
    let confirmationIncomeUpdatedId = null;
    let confirmationIncomePrevious = null;
    let confirmationIncomeAlreadyRecorded = false;
    let confirmationPaymentSummary = null;
    if (newStatus === "Баталгаажсан") {
      const amount = Number(confirmationIncome?.amount);
      const paymentType = confirmationIncome?.paymentType === "full" ? "full" : confirmationIncome?.paymentType === "deposit" ? "deposit" : "";
      const entryDate = String(confirmationIncome?.entryDate || "").trim();
      const paymentMethod = ["Бэлэн","Банк","Карт","Бусад"].includes(confirmationIncome?.paymentMethod) ? confirmationIncome.paymentMethod : "";
      if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000000 || !paymentType || !paymentMethod ||
          !isValidCalendarDate(entryDate)) {
        return res.status(400).json({ error: "Төлбөрийн төрөл, бодитоор авсан орлогын дүн эсвэл огноо буруу байна." });
      }
      const category = paymentType === "deposit" ? "Урьдчилгаа орлого" : "Бүтэн төлбөрийн орлого";
      const incomeDescription = category + ": " + (confirmationIncome.description || "Бодитоор хүлээн авсан төлбөр");
      const { data: priorIncomeRows, error: priorIncomeError } = await supabase
        .from("finance_entries")
        .select("id, amount, category, description, entry_date, payment_method")
        .eq("user_id", ownerUserId)
        .eq("order_id", normalizedOrderId)
        .eq("entry_type", "income")
        .in("category", ["Урьдчилгаа орлого", "Бүтэн төлбөрийн орлого"]);
      if (priorIncomeError) return res.status(500).json({ error: "Өмнөх орлогын бүртгэлийг шалгахад серверийн алдаа гарлаа." });
      if (!isAdmin && (priorIncomeRows || []).length > 0) {
        return res.status(409).json({ error: "Энэ захиалгад баталгаажуулах төлбөр өмнө бүртгэгдсэн байна. Давхар өөрчлөлтөөс хамгаалж, админ санхүүгийн бүртгэлийг шалгана уу." });
      }
      if ((priorIncomeRows || []).length > 1) {
        return res.status(409).json({ error: "Энэ захиалгад урьдчилгаа болон бүтэн төлбөрийн хоёр бүртгэл хоёулаа байна. Давхар тооцоо үүсгэхгүйн тулд админ санхүүгийн бүртгэлийг шалгана уу." });
      }
      if (priorIncomeRows?.[0]) {
        const priorIncome = priorIncomeRows[0];
        confirmationIncomePrevious = {
          id: priorIncome.id,
          amount: priorIncome.amount,
          category: priorIncome.category,
          description: priorIncome.description,
          entry_date: priorIncome.entry_date,
          payment_method: priorIncome.payment_method
        };
        const { data: updatedIncome, error: incomeUpdateError } = await supabase
          .from("finance_entries")
          .update({ amount, category, description: incomeDescription, entry_date: entryDate, payment_method: paymentMethod })
          .eq("id", priorIncome.id)
          .eq("user_id", ownerUserId)
          .select("id")
          .single();
        if (incomeUpdateError || !updatedIncome) {
          return res.status(500).json({ error: "Өмнөх орлогын бүртгэлийг шинэчилж чадсангүй. Админ шалгана уу." });
        }
        confirmationIncomeUpdatedId = updatedIncome.id;
        confirmationIncomeAlreadyRecorded = true;
      } else {
        const { data: insertedIncome, error: incomeInsertError } = await supabase
          .from("finance_entries").insert({
            user_id: ownerUserId, created_by: user.id, order_id: normalizedOrderId, entry_type: "income",
            amount, category, description: incomeDescription, entry_date: entryDate, payment_method: paymentMethod
          }).select("id").single();
        if (incomeInsertError) return res.status(500).json({ error: "Орлого бүртгэж чадсангүй. Захиалгын төлөв өөрчлөгдөөгүй." });
        confirmationIncomeEntryId = insertedIncome.id;
      }

      // Баталгаажсан үеийн төлсөн дүн, үлдэгдлийг тухайн захиалгад бүртгэсэн бүх бодит орлогоос тооцно.
      const { data: confirmationIncomeRows, error: confirmationRowsError } = await supabase
        .from("finance_entries")
        .select("amount")
        .eq("user_id", ownerUserId)
        .eq("order_id", normalizedOrderId)
        .eq("entry_type", "income");
      if (confirmationRowsError) {
        if (confirmationIncomeEntryId) {
          await supabase.from("finance_entries").delete().eq("id", confirmationIncomeEntryId).eq("user_id", ownerUserId);
        }
        if (confirmationIncomeUpdatedId && confirmationIncomePrevious) {
          await supabase.from("finance_entries")
            .update({
              amount: confirmationIncomePrevious.amount,
              category: confirmationIncomePrevious.category,
              description: confirmationIncomePrevious.description,
              entry_date: confirmationIncomePrevious.entry_date,
              payment_method: confirmationIncomePrevious.payment_method
            })
            .eq("id", confirmationIncomeUpdatedId)
            .eq("user_id", ownerUserId);
        }
        return res.status(500).json({ error: "Баталгаажсан төлбөрийн мэдээллийг тооцоход серверийн алдаа гарлаа." });
      }
      const confirmedPaidAmount = (confirmationIncomeRows || []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const confirmationTotalPrice = Number(order.price);
      if (!Number.isFinite(confirmationTotalPrice) || confirmationTotalPrice < 0) {
        if (confirmationIncomeEntryId) {
          await supabase.from("finance_entries").delete().eq("id", confirmationIncomeEntryId).eq("user_id", ownerUserId);
        }
        if (confirmationIncomeUpdatedId && confirmationIncomePrevious) {
          await supabase.from("finance_entries")
            .update({
              amount: confirmationIncomePrevious.amount,
              category: confirmationIncomePrevious.category,
              description: confirmationIncomePrevious.description,
              entry_date: confirmationIncomePrevious.entry_date
            })
            .eq("id", confirmationIncomeUpdatedId)
            .eq("user_id", ownerUserId);
        }
        return res.status(400).json({ error: "Захиалгын нийт үнэ буруу тул төлбөрийн үлдэгдэл тооцож чадсангүй." });
      }
      confirmationPaymentSummary = {
        unpaid_balance: Math.max(0, confirmationTotalPrice - confirmedPaidAmount)
      };
    }

    // Дуусгах үеийн үлдэгдлийг захиалгын нийт үнэ болон өмнө бүртгэсэн бүх орлогоос сервер дээр дахин тооцно.
    if (newStatus === "Дууссан") {
      const totalPrice = Number(order.price);
      if (!Number.isFinite(totalPrice) || totalPrice < 0) {
        return res.status(400).json({ error: "Захиалгын нийт үнэ буруу тул үлдэгдэл тооцож чадсангүй." });
      }
      const { data: priorIncomeRows, error: priorIncomeRowsError } = await supabase
        .from("finance_entries")
        .select("amount")
        .eq("user_id", ownerUserId)
        .eq("order_id", normalizedOrderId)
        .eq("entry_type", "income");
      if (priorIncomeRowsError) {
        return res.status(500).json({ error: "Өмнөх орлогын бүртгэлийг шалгахад серверийн алдаа гарлаа." });
      }
      const totalReceivedBeforeCompletion = (priorIncomeRows || []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const expectedOutstanding = Math.max(0, totalPrice - totalReceivedBeforeCompletion);
      const receivedNow = Number(remainingIncome?.amount ?? 0);
      const unpaidNow = Number(unpaidBalance);
      if (totalReceivedBeforeCompletion > totalPrice ||
          !Number.isFinite(receivedNow) || receivedNow < 0 ||
          !Number.isFinite(unpaidNow) || unpaidNow < 0 ||
          Math.abs((receivedNow + unpaidNow) - expectedOutstanding) > 0.01) {
        return res.status(400).json({
          error: "Үлдэгдлийн тооцоо зөрүүтэй байна. Захиалгын үнэ болон өмнө бүртгэсэн орлогыг шалгаад дахин оролдоно уу.",
          expectedOutstanding
        });
      }
    }

    // Дууссан үед бодитоор авсан үлдэгдэл төлбөрийг тусдаа орлогоор бүртгэнэ.
    let remainingIncomeEntryId = null;
    let remainingIncomeAlreadyRecorded = false;
    if (newStatus === "Дууссан" && remainingIncome) {
      const amount = Number(String(remainingIncome.amount ?? "").replace(/,/g, "").trim());
      const entryDate = String(remainingIncome.entryDate || "").trim().slice(0, 10);
      const rawPaymentMethod = String(remainingIncome.paymentMethod || "").trim();
      const paymentMethodAliases = {
        "Бэлэн": "Бэлэн",
        "Бэлэн мөнгө": "Бэлэн",
        "Банк": "Банк",
        "Банкны шилжүүлэг": "Банк",
        "Карт": "Карт",
        "Бусад": "Бусад"
      };
      const paymentMethod = paymentMethodAliases[rawPaymentMethod] || "";
      const validEntryDate = /^\d{4}-\d{2}-\d{2}$/.test(entryDate) &&
        !Number.isNaN(Date.parse(entryDate + "T00:00:00"));
      if (!Number.isFinite(amount) || amount < 0 || amount > 100000000000 ||
          (amount > 0 && (!paymentMethod || !validEntryDate))) {
        return res.status(400).json({
          error: !Number.isFinite(amount) || amount < 0 || amount > 100000000000
            ? "Үлдэгдэл орлогын дүн буруу байна."
            : !paymentMethod
              ? "Төлбөрийн хэлбэрээ дахин сонгоно уу."
              : "Төлбөрийн огноо буруу байна."
        });
      }
      if (amount > 0) {
        const { data: priorRemaining, error: priorRemainingError } = await supabase
          .from("finance_entries").select("id").eq("user_id", ownerUserId).eq("order_id", normalizedOrderId)
          .eq("entry_type", "income").eq("category", "Үлдэгдэл орлого").limit(1).maybeSingle();
        if (priorRemainingError) return res.status(500).json({ error: "Өмнөх үлдэгдэл орлогыг шалгахад серверийн алдаа гарлаа." });
        if (priorRemaining) {
          remainingIncomeAlreadyRecorded = true;
        } else {
          const { data: insertedRemaining, error: remainingInsertError } = await supabase
            .from("finance_entries").insert({
              user_id: ownerUserId, created_by: user.id, order_id: normalizedOrderId, entry_type: "income",
              amount, category: "Үлдэгдэл орлого", payment_method: paymentMethod,
              description: "Захиалгын үлдэгдэл төлбөр: " + String(remainingIncome.description || "").slice(0, 500),
              entry_date: entryDate
            }).select("id").single();
          if (remainingInsertError) return res.status(500).json({ error: "Үлдэгдэл орлого бүртгэж чадсангүй. Захиалгын төлөв өөрчлөгдөөгүй." });
          remainingIncomeEntryId = insertedRemaining.id;
        }
      }
    }

    const statusChangeStartedAt = new Date().toISOString();
    const { data: updatedOrder, error: updateError } = await supabase
      .from("orders")
      .update(newStatus === "Дууссан"
        ? { status: newStatus, unpaid_balance: Number(unpaidBalance) }
        : newStatus === "Баталгаажсан"
          ? { status: newStatus, unpaid_balance: confirmationPaymentSummary.unpaid_balance }
          : { status: newStatus })
      .eq("id", normalizedOrderId)
      .eq("user_id", ownerUserId)
      .select("id, status, messenger_sender_id, messenger_order_number")
      .maybeSingle();

    if (updateError || !updatedOrder) {
      if (confirmationIncomeEntryId) {
        await supabase.from("finance_entries").delete().eq("id", confirmationIncomeEntryId).eq("user_id", ownerUserId);
      }
      if (confirmationIncomeUpdatedId && confirmationIncomePrevious) {
        await supabase.from("finance_entries")
          .update({
            amount: confirmationIncomePrevious.amount,
            category: confirmationIncomePrevious.category,
            description: confirmationIncomePrevious.description,
            entry_date: confirmationIncomePrevious.entry_date,
            payment_method: confirmationIncomePrevious.payment_method
          })
          .eq("id", confirmationIncomeUpdatedId)
          .eq("user_id", ownerUserId);
      }
      if (remainingIncomeEntryId) {
        await supabase.from("finance_entries").delete().eq("id", remainingIncomeEntryId).eq("user_id", ownerUserId);
      }
      if (updateError) return res.status(500).json({ error: "Захиалгын төлөвийг хадгалахад серверийн алдаа гарлаа." });
      return res.status(404).json({ error: "Захиалга олдсонгүй." });
    }

    // Service-key update нь trigger дотор auth.uid()-г хоосон болгодог тул
    // яг энэ хүсэлтээр үүссэн түүхийн мөрөнд баталгаажсан нэвтэрсэн хэрэглэгчийг холбоно.
    const { data: statusHistoryRows, error: statusHistoryLookupError } = await supabase
      .from("order_history")
      .select("id")
      .eq("order_id", normalizedOrderId)
      .eq("user_id", ownerUserId)
      .eq("event_type", "updated")
      .is("actor_user_id", null)
      .eq("old_values->>status", String(order.status || "Шинэ"))
      .eq("new_values->>status", newStatus)
      .gte("created_at", statusChangeStartedAt)
      .order("created_at", { ascending: false })
      .limit(1);

    if (statusHistoryLookupError) {
      logger.error("Order history actor lookup error:", statusHistoryLookupError);
    } else if (statusHistoryRows?.[0]?.id) {
      const { error: actorUpdateError } = await supabase
        .from("order_history")
        .update({ actor_user_id: user.id })
        .eq("id", statusHistoryRows[0].id)
        .eq("user_id", ownerUserId)
        .is("actor_user_id", null);
      if (actorUpdateError) logger.error("Order history actor update error:", actorUpdateError);
    }

    // Өмнө бүртгэсэн орлогын дүн/төрөл өөрчлөгдсөн бол төлбөрийн түүхэнд тусад нь тэмдэглэнэ.
    if (confirmationIncomeUpdatedId && confirmationIncomePrevious) {
      const { error: paymentHistoryError } = await supabase.from("order_history").insert({
        order_id: normalizedOrderId,
        user_id: ownerUserId,
        actor_user_id: user.id,
        event_type: "payment_received",
        old_values: {
          amount: Number(confirmationIncomePrevious.amount),
          category: confirmationIncomePrevious.category,
          entry_date: confirmationIncomePrevious.entry_date,
          payment_method: confirmationIncomePrevious.payment_method
        },
        new_values: {
          amount: Number(confirmationIncome?.amount),
          category: confirmationIncome?.paymentType === "full" ? "Бүтэн төлбөрийн орлого" : "Урьдчилгаа орлого",
          entry_date: confirmationIncome?.entryDate,
          payment_method: confirmationIncome?.paymentMethod || ""
        }
      });
      if (paymentHistoryError) logger.error("Payment update history insert error:", paymentHistoryError);
    }

    // Шинээр хүлээн авсан урьдчилгаа эсвэл бүтэн төлбөрийг захиалгын түүхэнд бүртгэнэ.
    if (confirmationIncomeEntryId) {
      const paymentCategory = confirmationIncome?.paymentType === "full" ? "Бүтэн төлбөрийн орлого" : "Урьдчилгаа орлого";
      const { error: newPaymentHistoryError } = await supabase.from("order_history").insert({
        order_id: normalizedOrderId,
        user_id: ownerUserId,
        actor_user_id: user.id,
        event_type: "payment_received",
        new_values: {
          amount: Number(confirmationIncome?.amount),
          category: paymentCategory,
          entry_date: confirmationIncome?.entryDate,
          payment_method: confirmationIncome?.paymentMethod || "",
          description: confirmationIncome?.description || ""
        }
      });
      if (newPaymentHistoryError) logger.error("New confirmation payment history insert error:", newPaymentHistoryError);
    }

    // Дуусгах үед авсан үлдэгдэл төлбөрийг мөн тусдаа түүхийн үйл явдал болгоно.
    if (remainingIncomeEntryId) {
      const { error: remainingPaymentHistoryError } = await supabase.from("order_history").insert({
        order_id: normalizedOrderId,
        user_id: ownerUserId,
        actor_user_id: user.id,
        event_type: "payment_received",
        new_values: {
          amount: Number(remainingIncome?.amount),
          category: "Үлдэгдэл орлого",
          entry_date: remainingIncome?.entryDate,
          payment_method: remainingIncome?.paymentMethod || "",
          description: remainingIncome?.description || ""
        }
      });
      if (remainingPaymentHistoryError) logger.error("Remaining payment history insert error:", remainingPaymentHistoryError);
    }

    if (newStatus !== "Үнийн санал" && updatedOrder.messenger_sender_id && pageToken) {
      const orderNumber = updatedOrder.messenger_order_number || "";
      const message = newStatus === "Баталгаажсан"
        ? "✅ Таны " + orderNumber + " дугаартай захиалгын төлбөр бүртгэгдэж, захиалга баталгаажлаа. Баярлалаа!"
        : "Таны " + orderNumber + " дугаартай захиалгын төлөв шинэчлэгдлээ: " + newStatus + ".";

      try {
        const notifyResponse = await fetchImpl("https://graph.facebook.com/v26.0/me/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            recipient: { id: updatedOrder.messenger_sender_id },
            message: { text: message },
            access_token: pageToken
          })
        });
        const notifyResult = await notifyResponse.json();
        if (!notifyResponse.ok || notifyResult.error) {
          logger.error("Messenger status notification error:", notifyResult);
        }
      } catch (notifyError) {
        logger.error("Messenger status notification error:", notifyError);
      }
    }

    const completionMessage = newStatus === "Баталгаажсан"
      ? (confirmationIncomeUpdatedId
          ? "Захиалга баталгаажлаа. Өмнө бүртгэсэн урьдчилгаа/бүтэн төлбөрийн орлогын дүн шинэчлэгдлээ."
          : confirmationIncomeEntryId
            ? "Захиалга баталгаажлаа. Урьдчилгаа/бүтэн төлбөрийн орлого тайланд бүртгэгдлээ."
            : confirmationIncomeAlreadyRecorded
              ? "Захиалга баталгаажлаа. Энэ захиалгын орлого өмнө бүртгэгдсэн тул давхар нэмсэнгүй."
              : "Захиалга баталгаажлаа.")
      : newStatus === "Дууссан"
        ? "Захиалга дууслаа. ＋ Зардал хэсгээр бүртгэсэн зардал, бодитоор авсан төлбөр болон гараар оруулсан төлөгдөөгүй авлагыг хадгаллаа."
        : "Захиалгын төлөв шинэчлэгдлээ.";

    return res.status(200).json({
      success: true,
      notificationSent: newStatus === "Үнийн санал" || Boolean(updatedOrder.messenger_sender_id && pageToken),
      incomeRecorded: Boolean(confirmationIncomeEntryId),
      incomeUpdated: Boolean(confirmationIncomeUpdatedId),
      incomeAlreadyRecorded: confirmationIncomeAlreadyRecorded,
      remainingIncomeRecorded: Boolean(remainingIncomeEntryId),
      remainingIncomeAlreadyRecorded,
      message: newStatus === "Үнийн санал"
        ? "Үнийн санал авах эсэх асуулт харилцагчийн Messenger рүү илгээгдэж, төлөв шинэчлэгдлээ."
        : completionMessage
    });
  } catch (error) {
    logger.error("Update order status error:", error);
    return res.status(500).json({ error: "Серверийн алдаа гарлаа." });
  }
  };
}

export default async function handler(req, res) {
  const supabaseClient = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SECRET_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  return createUpdateOrderStatusHandler({ supabaseClient })(req, res);
}
