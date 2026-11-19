import { formatDA } from "@/tools/stock";

const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const row = (cells, tag = "td") =>
  `<tr>${cells
    .map((c, i) => `<${tag}${i > 0 ? ' class="r"' : ""}>${escapeHtml(c)}</${tag}>`)
    .join("")}</tr>`;

// The report as an A4 page; print it and choose "Save as PDF" in the print dialog.
// report: the result of fetchReport; L: translated labels (see the reports screen).
export function buildReportHtml(report, L) {
  const summary = [
    [L.netSales, `${L.salesCount} · ${formatDA(report.sales.total)}`],
    [L.margin, formatDA(report.profit.margin)],
    [L.refunds, `${L.returnsCount} · ${formatDA(report.refunded)}`],
    [L.purchases, `${L.deliveriesCount} · ${formatDA(report.purchasesCost)}`],
  ];
  const top = report.top.map((p) => [p.name, String(p.units), formatDA(p.revenue), formatDA(p.margin)]);
  const losses = report.losses.map((l) => [
    L.lossKinds[l.kind] ?? l.kind,
    String(l.units),
    formatDA(l.costValue),
  ]);
  return `<!doctype html>
<html><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 15mm; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11pt; color: #000; }
  h1 { font-size: 18pt; margin: 0; }
  h2 { font-size: 13pt; margin: 8mm 0 2mm; }
  .sub { color: #555; margin-bottom: 4mm; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 2mm 1mm; border-bottom: 1px solid #ccc; }
  .r { text-align: right; }
</style></head>
<body>
  <h1>${escapeHtml(L.title)}</h1>
  <div class="sub">${escapeHtml(L.period)}</div>
  <table>${summary.map((r) => row(r)).join("")}</table>
  <h2>${escapeHtml(L.topProducts)}</h2>
  <table>${row([L.product, L.units, L.revenue, L.margin], "th")}${top.map((r) => row(r)).join("")}</table>
  <h2>${escapeHtml(L.losses)}</h2>
  <table>${row([L.lossKind, L.units, L.costValue], "th")}${losses.map((r) => row(r)).join("")}</table>
</body></html>`;
}
