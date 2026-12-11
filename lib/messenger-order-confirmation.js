/**
 * Pure mapping boundary for a confirmed legacy Messenger order.
 * Keeps the existing orders-table shape; performs no database or provider calls.
 */
export function buildMessengerOrderInsertRecord({
  session,
  items,
  adminUserId,
  senderId,
  totalArea,
  totalPrice,
  orderProduct,
  orderSize,
  orderStatus
} = {}) {
  if (!session || typeof session !== "object") throw new TypeError("session is required");
  if (!Array.isArray(items) || items.length === 0) throw new TypeError("items must be a non-empty array");
  if (typeof adminUserId !== "string" || !adminUserId) throw new TypeError("adminUserId is required");
  if (typeof senderId !== "string" || !senderId) throw new TypeError("senderId is required");
  if (typeof orderStatus !== "string" || !orderStatus) throw new TypeError("orderStatus is required");

  const hasLaborOnly = items.some(item => item?.pricing_mode === "labor_only");
  const normalizedTotalArea = Number(totalArea);
  const normalizedTotalPrice = Number(totalPrice);
  if (!Number.isFinite(normalizedTotalArea) || normalizedTotalArea < 0) throw new TypeError("totalArea must be a non-negative number");
  if (!Number.isFinite(normalizedTotalPrice) || normalizedTotalPrice < 0) throw new TypeError("totalPrice must be a non-negative number");

  return {
    customer_name: session.customer_name,
    phone: session.phone,
    product: orderProduct,
    size: orderSize,
    price: hasLaborOnly ? null : normalizedTotalPrice,
    area_per_unit: normalizedTotalArea || 1,
    quantity: 1,
    unit_price: hasLaborOnly || !normalizedTotalArea ? null : Math.round(normalizedTotalPrice / normalizedTotalArea),
    status: orderStatus,
    user_id: adminUserId,
    order_source: "messenger",
    messenger_sender_id: senderId,
    messenger_order_number: session.order_number,
    quote_items: items.map(item => ({
      product_type: item.product_type,
      width: item.width,
      height: item.height,
      quantity: item.quantity,
      area: item.area,
      unit_price: item.unit_price,
      total_price: item.total_price,
      pricing_mode: item.pricing_mode || "materials_included"
    }))
  };
}
