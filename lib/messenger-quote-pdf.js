export function createMessengerQuotePdfBuilder({
  fetchImpl = fetch,
  loadJsPDF = () => import("jspdf"),
  BufferCtor = Buffer,
  now = () => new Date(),
  timeoutSignalFactory = milliseconds => AbortSignal.timeout(milliseconds)
} = {}) {
  return async function buildMessengerQuotePdf(session, items, orderId) {
    if (typeof fetchImpl !== "function" || typeof loadJsPDF !== "function" ||
        !BufferCtor || typeof BufferCtor.from !== "function" ||
        typeof now !== "function" || typeof timeoutSignalFactory !== "function") {
      throw new Error("Messenger quote PDF dependencies are not configured.");
    }
    const fontUrl = "https://cdn.jsdelivr.net/gh/notofonts/noto-fonts@main/hinted/ttf/NotoSans/NotoSans-Regular.ttf";
  const fontResponse = await fetchImpl(fontUrl, { signal: timeoutSignalFactory(20000) });
  if (!fontResponse.ok) throw new Error("Монгол кирилл фонт татагдсангүй.");
  const fontBase64 = BufferCtor.from(await fontResponse.arrayBuffer()).toString("base64");
  const { jsPDF } = await loadJsPDF();
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  doc.addFileToVFS("NotoSans-Regular.ttf", fontBase64);
  doc.addFont("NotoSans-Regular.ttf", "NotoSans", "normal");
  doc.setFont("NotoSans", "normal");

  const margin = 15;
  const contentWidth = 180;
  const money = value => Math.round(Number(value || 0)).toLocaleString("mn-MN") + " ₮";
  const date = new Intl.DateTimeFormat("mn-MN", {
    timeZone: "Asia/Ulaanbaatar", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(now());
  let y = 20;
  doc.setFillColor(17, 24, 39);
  doc.rect(margin, y, contentWidth, 2, "F");
  y += 12;
  doc.setTextColor(17, 24, 39);
  doc.setFontSize(18);
  doc.text("МОНГОЛ МЕТАЛЛ ХИЙЦ", margin, y);
  y += 7;
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text("Чанартай хийц, бат бөх суурилуулалт", margin, y);
  y += 10;
  doc.setTextColor(17, 24, 39);
  doc.setFontSize(15);
  doc.text("ҮНИЙН САНАЛ", margin, y);
  y += 10;

  const details = [
    ["Захиалгын дугаар:", String(session.order_number || orderId)],
    ["Огноо:", date],
    ["Харилцагч:", String(session.customer_name || "—")],
    ["Утас:", String(session.phone || "—")],
    ["Байршил:", String(session.address || "—")]
  ];
  doc.setFontSize(9);
  for (const [label, value] of details) {
    doc.setTextColor(71, 85, 105);
    doc.text(label, margin, y);
    doc.setTextColor(17, 24, 39);
    const wrapped = doc.splitTextToSize(value, 135);
    doc.text(wrapped, margin + 32, y);
    y += Math.max(6, wrapped.length * 4.5);
  }
  y += 5;

  const cols = [
    { title: "№", x: margin, w: 8 },
    { title: "Бүтээгдэхүүн / хэмжээ", x: margin + 8, w: 82 },
    { title: "Тоо", x: margin + 90, w: 15 },
    { title: "Нэгж үнэ", x: margin + 105, w: 35 },
    { title: "Дүн", x: margin + 140, w: 40 }
  ];
  const drawHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y - 5, contentWidth, 9, "F");
    doc.setFontSize(8);
    doc.setTextColor(17, 24, 39);
    for (const col of cols) doc.text(col.title, col.x + 1, y);
    y += 8;
  };
  drawHeader();

  let total = 0;
  let totalArea = 0;
  let hasNegotiable = false;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const qty = Number(item.quantity || 1);
    const area = Number(item.area || 0) * qty;
    const negotiable = item.pricing_mode === "labor_only";
    const lineTotal = negotiable ? 0 : Number(item.total_price || 0);
    total += lineTotal;
    totalArea += area;
    hasNegotiable ||= negotiable;
    const measurement = item.width == null || item.height == null
      ? area.toFixed(2) + " м²"
      : Number(item.width) + " × " + Number(item.height) + " м";
    const productLines = doc.splitTextToSize(String(item.product_type || "Бүтээгдэхүүн") + "\n" + measurement, 78);
    const rowHeight = Math.max(10, productLines.length * 4.2 + 3);
    if (y + rowHeight > 275) {
      doc.addPage();
      y = 20;
      drawHeader();
    }
    doc.setFontSize(8);
    doc.setTextColor(17, 24, 39);
    doc.text(String(i + 1), cols[0].x + 1, y);
    doc.text(productLines, cols[1].x + 1, y);
    doc.text(String(qty), cols[2].x + 1, y);
    doc.text(negotiable ? "Тохирно" : money(item.unit_price) + "/м²", cols[3].x + 1, y);
    doc.text(negotiable ? "Тохирно" : money(lineTotal), cols[4].x + 1, y);
    y += rowHeight;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y - 2, 195, y - 2);
  }
  if (y > 265) { doc.addPage(); y = 20; }
  y += 7;
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text("Нийт талбай: " + totalArea.toFixed(2) + " м²", margin, y);
  y += 7;
  doc.setFontSize(12);
  doc.setTextColor(17, 24, 39);
  doc.text("НИЙТ ДҮН: " + (hasNegotiable ? money(total) + " + ажлын хөлс тохиролцоно" : money(total)), margin, y);
  y += 12;
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  const note = "Тайлбар: Энэхүү үнийн санал нь урьдчилсан тооцоо бөгөөд бодит хэмжилт, объектын нөхцөл, материалын сонголтоос хамаарч эцсийн үнэ өөрчлөгдөж болно.";
  doc.text(doc.splitTextToSize(note, contentWidth), margin, y);
  const pdf = BufferCtor.from(doc.output("arraybuffer"));
  if (pdf.length < 1000 || pdf.length > 3 * 1024 * 1024 || pdf.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("PDF файлын хэмжээ эсвэл бүтэц буруу байна.");
  }
  return pdf;
  };
}
