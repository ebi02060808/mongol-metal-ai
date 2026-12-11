import test from "node:test";
import assert from "node:assert/strict";
import { buildMessengerOrderInsertRecord } from "../lib/messenger-order-confirmation.js";

const base = {
  session: { customer_name: "Бат", phone: "99112233", order_number: "MP-20261211-1234" },
  items: [{ product_type: "Металл цонх", width: 1.5, height: 1.2, quantity: 2, area: 1.8, unit_price: 420000, total_price: 1512000 }],
  adminUserId: "admin-uuid",
  senderId: "psid-123",
  totalArea: 3.6,
  totalPrice: 1512000,
  orderProduct: "Металл цонх",
  orderSize: "1. 1.5 × 1.2 м, 2 ш",
  orderStatus: "Шинэ захиалга - MP-20261211-1234"
};

test("maps a fixed-price Messenger order to the legacy orders row shape", () => {
  const row = buildMessengerOrderInsertRecord(base);
  assert.deepEqual(row, {
    customer_name: "Бат", phone: "99112233", product: "Металл цонх",
    size: "1. 1.5 × 1.2 м, 2 ш", price: 1512000, area_per_unit: 3.6,
    quantity: 1, unit_price: 420000,
    status: "Шинэ захиалга - MP-20261211-1234", user_id: "admin-uuid",
    order_source: "messenger", messenger_sender_id: "psid-123",
    messenger_order_number: "MP-20261211-1234",
    quote_items: [{ product_type: "Металл цонх", width: 1.5, height: 1.2, quantity: 2, area: 1.8, unit_price: 420000, total_price: 1512000, pricing_mode: "materials_included" }]
  });
});

test("preserves negotiated labor pricing as null order price and unit price", () => {
  const row = buildMessengerOrderInsertRecord({
    ...base,
    items: [...base.items, { product_type: "Металл фасад", width: null, height: null, quantity: 1, area: 25, unit_price: null, total_price: null, pricing_mode: "labor_only" }],
    totalArea: 28.6,
    totalPrice: 1512000
  });
  assert.equal(row.price, null);
  assert.equal(row.unit_price, null);
  assert.equal(row.quote_items[1].pricing_mode, "labor_only");
});

test("uses the existing default pricing mode when an item omits it", () => {
  const row = buildMessengerOrderInsertRecord({ ...base, items: [{ ...base.items[0], pricing_mode: undefined }] });
  assert.equal(row.quote_items[0].pricing_mode, "materials_included");
});

test("rejects incomplete or invalid confirmation input", () => {
  assert.throws(() => buildMessengerOrderInsertRecord(), /session/);
  assert.throws(() => buildMessengerOrderInsertRecord({ ...base, items: [] }), /non-empty/);
  assert.throws(() => buildMessengerOrderInsertRecord({ ...base, adminUserId: "" }), /adminUserId/);
  assert.throws(() => buildMessengerOrderInsertRecord({ ...base, totalPrice: NaN }), /totalPrice/);
});
