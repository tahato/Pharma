const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// items: rows of the reorder list (product_name, supplier_name, ...). quantities:
// { [product_id]: number } chosen by the user; a quantity of 0 leaves the product out.
// Returns [{ name, lines: [{ name, qty }] }] in list order, one group per supplier
// (products without a supplier go in a last group called noSupplier).
export function groupByOrder(items, quantities, noSupplier) {
  const groups = [];
  for (const item of items) {
    const qty = quantities[item.product_id] ?? item.suggested_qty;
    if (!(qty > 0)) continue;
    const name = item.supplier_name || noSupplier;
    let group = groups.find((g) => g.name === name);
    if (!group) {
      group = { name, lines: [] };
      groups.push(group);
    }
    group.lines.push({ name: item.product_name, qty });
  }
  // products without a supplier last
  return [...groups.filter((g) => g.name !== noSupplier), ...groups.filter((g) => g.name === noSupplier)];
}

// Plain text to paste into a message or an e-mail.
export function buildReorderText(groups, title) {
  const body = groups
    .map((g) => `${g.name}\n${g.lines.map((l) => `- ${l.name} x ${l.qty}`).join("\n")}`)
    .join("\n\n");
  return `${title}\n\n${body}`;
}

// A4 page to print or save as PDF.
export function buildReorderHtml(groups, title) {
  const sections = groups
    .map(
      (g) => `<h2>${escapeHtml(g.name)}</h2>
  <table>${g.lines
    .map((l) => `<tr><td>${escapeHtml(l.name)}</td><td class="r">${l.qty}</td></tr>`)
    .join("")}</table>`,
    )
    .join("");
  return `<!doctype html>
<html><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 15mm; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11pt; color: #000; }
  h1 { font-size: 18pt; margin: 0 0 4mm; }
  h2 { font-size: 13pt; margin: 6mm 0 2mm; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 2mm 1mm; border-bottom: 1px solid #ccc; }
  .r { text-align: right; width: 20mm; font-weight: bold; }
</style></head>
<body><h1>${escapeHtml(title)}</h1>${sections}</body></html>`;
}
