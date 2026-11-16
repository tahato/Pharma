const { buildReceiptHtml } = require("@/tools/receipt");

const labels = {
  header: "Pharmacie",
  sale: "Vente 0012",
  total: "Total",
  refunded: "Remboursé",
  net: "Net après retours",
  payment: "Paiement",
  method: "Carte",
  thanks: "Merci",
};

const sale = {
  number: 12,
  total: "300.00",
  returned_total: "0",
  created_at: "2026-11-16T10:00:00Z",
  seller_name: "Owner <Zed>",
  sale_items: [
    { quantity: 2, unit_price: "100.00", products: { name: "Doliprane" } },
    { quantity: 1, unit_price: "100.00", products: { name: "Doliprane" } },
  ],
};

describe("buildReceiptHtml", () => {
  it("groups batches of the same product and shows the total and payment", () => {
    const html = buildReceiptHtml(sale, labels, "fr");
    expect(html).toContain("3 x 100,00 DA");
    expect(html).toContain("300,00 DA");
    expect(html).toContain("Carte");
    expect(html).not.toContain("Remboursé");
  });

  it("escapes names", () => {
    expect(buildReceiptHtml(sale, labels, "fr")).not.toContain("<Zed>");
  });

  it("shows the refund and the net amount after a return", () => {
    const html = buildReceiptHtml({ ...sale, returned_total: "100.00" }, labels, "fr");
    expect(html).toContain("Remboursé");
    expect(html).toContain("- 100,00 DA");
    expect(html).toContain("200,00 DA");
  });
});
