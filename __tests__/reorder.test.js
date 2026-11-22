const { buildReorderHtml, buildReorderText, groupByOrder } = require("@/tools/reorder");

const items = [
  { product_id: "a", product_name: "Alpha 1", supplier_name: "Zed", suggested_qty: 10 },
  { product_id: "b", product_name: "Beta <b>", supplier_name: null, suggested_qty: 4 },
  { product_id: "c", product_name: "Gamma", supplier_name: "Zed", suggested_qty: 6 },
  { product_id: "d", product_name: "Delta", supplier_name: "Acme", suggested_qty: 2 },
];

describe("groupByOrder", () => {
  it("groups by supplier, keeps list order and puts no-supplier products last", () => {
    const groups = groupByOrder(items, {}, "No supplier");
    expect(groups.map((g) => g.name)).toEqual(["Zed", "Acme", "No supplier"]);
    expect(groups[0].lines).toEqual([
      { name: "Alpha 1", qty: 10 },
      { name: "Gamma", qty: 6 },
    ]);
  });

  it("uses the chosen quantity and drops products set to 0", () => {
    const groups = groupByOrder(items, { a: 3, c: 0 }, "No supplier");
    expect(groups[0].lines).toEqual([{ name: "Alpha 1", qty: 3 }]);
  });

  it("returns nothing when every product is set to 0", () => {
    expect(groupByOrder(items, { a: 0, b: 0, c: 0, d: 0 }, "x")).toEqual([]);
  });
});

describe("order text and page", () => {
  const groups = groupByOrder(items, {}, "No supplier");

  it("writes a plain text list", () => {
    expect(buildReorderText(groups, "To order")).toBe(
      "To order\n\nZed\n- Alpha 1 x 10\n- Gamma x 6\n\nAcme\n- Delta x 2\n\nNo supplier\n- Beta <b> x 4",
    );
  });

  it("escapes names in the printable page", () => {
    const html = buildReorderHtml(groups, "To order");
    expect(html).toContain("Alpha 1");
    expect(html).not.toContain("<b>");
  });
});
