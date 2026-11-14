import JsBarcode from "jsbarcode";
import { formatDA, formatExpiry } from "@/tools/stock";

// Label size in millimetres (thermal label rolls). Pick the same paper size in
// the print dialog.
const LABEL_MM = { width: 50, height: 30 };

const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Code 128 bars as a string of "1" (bar) and "0" (space), one character per module.
export function code128Modules(text) {
  const out = {};
  JsBarcode(out, text, { format: "CODE128" });
  return out.encodings[0].data;
}

// The bars as an SVG that stretches to the width of its box.
export function barcodeSvg(text) {
  const bits = code128Modules(text);
  let rects = "";
  for (let i = 0; i < bits.length; ) {
    if (bits[i] === "1") {
      let j = i;
      while (bits[j] === "1") j += 1;
      rects += `<rect x="${i}" y="0" width="${j - i}" height="1"/>`;
      i = j;
    } else {
      i += 1;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${bits.length} 1" preserveAspectRatio="none" class="bars"><g fill="#000">${rects}</g></svg>`;
}

// batch: a batch_stock row (code, name, expiry_date, lot_number, price_ppa).
// One label per page, so a label printer cuts after each one.
export function buildLabelsHtml(batch, copies) {
  const { width, height } = LABEL_MM;
  const label = `
    <div class="label">
      <div class="name">${escapeHtml(batch.name)}</div>
      <div class="meta">Exp ${escapeHtml(formatExpiry(batch.expiry_date))}${
        batch.lot_number ? ` · Lot ${escapeHtml(batch.lot_number)}` : ""
      } · ${escapeHtml(formatDA(batch.price_ppa))}</div>
      ${barcodeSvg(batch.code)}
      <div class="code">${escapeHtml(batch.code)}</div>
    </div>`;
  return `<!doctype html>
<html><head><meta charset="utf-8"/>
<style>
  @page { size: ${width}mm ${height}mm; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; }
  .label { width: ${width}mm; height: ${height}mm; padding: 2mm; page-break-after: always; overflow: hidden; }
  .name { font-size: 9pt; font-weight: bold; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .meta { font-size: 7pt; margin: 0.5mm 0 1mm; white-space: nowrap; }
  .bars { display: block; width: 100%; height: ${height - 17}mm; }
  .code { font-size: 8pt; text-align: center; letter-spacing: 1px; margin-top: 0.5mm; }
</style></head>
<body>${label.repeat(Math.max(1, copies))}</body></html>`;
}
