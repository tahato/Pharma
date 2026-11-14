import { isLotCode, normalizeCode } from "@/tools/batch";
import { barcodeSvg, buildLabelsHtml, code128Modules } from "@/tools/labels";

describe("lot codes", () => {
  test("are recognised in any case and with spaces", () => {
    expect(isLotCode("L7K2M9QXZ")).toBe(true);
    expect(isLotCode(" l7k2m9qxz ")).toBe(true);
    expect(normalizeCode(" l7k2m9qxz ")).toBe("L7K2M9QXZ");
  });
  test.each(["", "6191234567890", "L7K2M9QX", "L7K2M9QXZZ", "LOK2M9QXZ", "L7K2M9Q1Z"])(
    "%j is not a lot code",
    (text) => {
      expect(isLotCode(text)).toBe(false);
    },
  );
});

describe("labels", () => {
  const batch = {
    code: "L7K2M9QXZ",
    name: "Doliprane <500>",
    expiry_date: "2027-08-31",
    lot_number: "A&1",
    price_ppa: 120,
  };

  test("Code 128 modules start with the start pattern and end with the stop bar", () => {
    const bits = code128Modules("L7K2M9QXZ");
    expect(bits).toMatch(/^[01]+$/);
    expect(bits.startsWith("11010010000")).toBe(true); // start code B
    expect(bits.endsWith("1100011101011")).toBe(true); // stop
  });

  test("the svg holds one rect per bar", () => {
    const svg = barcodeSvg("L7K2M9QXZ");
    expect(svg).toContain("<svg");
    expect((svg.match(/<rect /g) ?? []).length).toBeGreaterThan(10);
  });

  test("html repeats the label per copy and escapes text", () => {
    const html = buildLabelsHtml(batch, 3);
    expect((html.match(/class="label"/g) ?? []).length).toBe(3);
    expect(html).toContain("Doliprane &#60;500&#62;");
    expect(html).toContain("A&#38;1");
    expect(html).toContain("L7K2M9QXZ");
    expect(html).toContain("120,00 DA");
  });
});
