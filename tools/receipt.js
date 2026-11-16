import { formatDA } from "@/tools/stock";

const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// A sale as a narrow (58 mm) receipt. sale: a row from fetchSale; labels: the
// translated words (see receiptLabels in services/receipt.js); locale: "fr" | "en".
export function buildReceiptHtml(sale, labels, locale = "fr") {
  const lines = [];
  for (const item of sale.sale_items ?? []) {
    const name = item.products?.name ?? "";
    const existing = lines.find((l) => l.name === name && l.unitPrice === item.unit_price);
    if (existing) existing.quantity += item.quantity;
    else lines.push({ name, quantity: item.quantity, unitPrice: item.unit_price });
  }
  const returned = Number(sale.returned_total ?? 0);
  const when = new Date(sale.created_at).toLocaleString(locale, {
    dateStyle: "short",
    timeStyle: "short",
  });

  const rows = lines
    .map(
      (l) => `
    <div class="line"><span class="n">${escapeHtml(l.name)}</span></div>
    <div class="line sub"><span>${l.quantity} x ${escapeHtml(formatDA(l.unitPrice))}</span><span>${escapeHtml(
      formatDA(l.quantity * Number(l.unitPrice)),
    )}</span></div>`,
    )
    .join("");

  const extra =
    returned > 0
      ? `<div class="line"><span>${escapeHtml(labels.refunded)}</span><span>- ${escapeHtml(formatDA(returned))}</span></div>
         <div class="line total"><span>${escapeHtml(labels.net)}</span><span>${escapeHtml(
           formatDA(Number(sale.total) - returned),
         )}</span></div>`
      : "";

  return `<!doctype html>
<html><head><meta charset="utf-8"/>
<style>
  @page { size: 58mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 3mm; width: 58mm; font-family: Arial, Helvetica, sans-serif; font-size: 9pt; color: #000; }
  h1 { font-size: 11pt; text-align: center; margin: 0 0 1mm; }
  .center { text-align: center; font-size: 8pt; }
  .line { display: flex; justify-content: space-between; gap: 2mm; }
  .sub { font-size: 8pt; margin-bottom: 1mm; }
  .n { font-weight: bold; }
  hr { border: 0; border-top: 1px dashed #000; margin: 2mm 0; }
  .total { font-size: 11pt; font-weight: bold; }
</style></head>
<body>
  <h1>${escapeHtml(labels.header)}</h1>
  <div class="center">${escapeHtml(labels.sale)}</div>
  <div class="center">${escapeHtml(when)}</div>
  ${sale.seller_name ? `<div class="center">${escapeHtml(sale.seller_name)}</div>` : ""}
  <hr/>
  ${rows}
  <hr/>
  <div class="line total"><span>${escapeHtml(labels.total)}</span><span>${escapeHtml(formatDA(sale.total))}</span></div>
  ${extra}
  <div class="line"><span>${escapeHtml(labels.payment)}</span><span>${escapeHtml(labels.method)}</span></div>
  <hr/>
  <div class="center">${escapeHtml(labels.thanks)}</div>
</body></html>`;
}
