const { toCsv } = require("@/tools/csv");
const { buildReportHtml } = require("@/tools/reportHtml");

const cols = [
  { header: "Name", value: (r) => r.name },
  { header: "Total", value: (r) => r.total },
];

describe("toCsv", () => {
  it("uses ; and a decimal comma for French", () => {
    expect(toCsv([{ name: "A", total: 12.5 }], cols, ",")).toBe("Name;Total\r\nA;12,5\r\n");
  });

  it("uses , and a decimal point for English", () => {
    expect(toCsv([{ name: "A", total: 12.5 }], cols, ".")).toBe("Name,Total\r\nA,12.5\r\n");
  });

  it("quotes cells that hold the separator, quotes or new lines", () => {
    const csv = toCsv([{ name: 'Say "hi"; ok', total: 1 }], cols, ",");
    expect(csv).toContain('"Say ""hi""; ok";1');
  });

  it("never lets a text cell start a spreadsheet formula, but keeps negative numbers", () => {
    const csv = toCsv([{ name: "=SUM(A1)", total: -5 }], cols, ",");
    expect(csv).toContain("'=SUM(A1);-5");
  });

  it("writes empty cells for missing values", () => {
    expect(toCsv([{ name: null, total: undefined }], cols, ",")).toBe("Name;Total\r\n;\r\n");
  });
});

describe("buildReportHtml", () => {
  const report = {
    sales: { count: 3, total: 900 },
    profit: { margin: 250 },
    refunded: 100,
    purchasesCost: 400,
    top: [{ name: "Dol <b>", units: 4, revenue: 400, margin: 160 }],
    losses: [{ kind: "expired", units: 2, costValue: 120 }],
  };
  const L = {
    title: "Rapports", period: "01/11 - 16/11", netSales: "Ventes nettes", salesCount: "3 ventes",
    margin: "Marge", refunds: "Remboursé", returnsCount: "1 retour", purchases: "Achats",
    deliveriesCount: "2 livraisons", topProducts: "Top", product: "Produit", units: "Unités",
    revenue: "CA", losses: "Pertes", lossKind: "Type", costValue: "Valeur",
    lossKinds: { expired: "Périmés" },
  };

  it("shows the figures and escapes names", () => {
    const html = buildReportHtml(report, L);
    expect(html).toContain("900,00 DA");
    expect(html).toContain("250,00 DA");
    expect(html).toContain("Périmés");
    expect(html).not.toContain("<b>");
  });
});
