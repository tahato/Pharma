import {
  daysUntil,
  formatDA,
  formatExpiry,
  formatPriceInput,
  isExpiringSoon,
  localDateString,
  parseDecimal,
  stockStatus,
} from "@/tools/stock";

describe("stockStatus", () => {
  test("out when nothing is sellable", () => {
    expect(stockStatus({ qty: 0, min_stock: 5 })).toBe("out");
  });
  test("low at or under the minimum", () => {
    expect(stockStatus({ qty: 5, min_stock: 5 })).toBe("low");
    expect(stockStatus({ qty: 1, min_stock: 5 })).toBe("low");
  });
  test("ok above the minimum", () => {
    expect(stockStatus({ qty: 6, min_stock: 5 })).toBe("ok");
  });
});

describe("formatDA", () => {
  test("always shows two decimals with a comma", () => {
    expect(formatDA(100)).toBe("100,00 DA");
    expect(formatDA(0)).toBe("0,00 DA");
    expect(formatDA("12.5")).toBe("12,50 DA");
    expect(formatDA(0.1 + 0.2)).toBe("0,30 DA");
  });
  test("groups thousands with a space", () => {
    expect(formatDA(2720)).toBe("2 720,00 DA");
    expect(formatDA("1234567.4")).toBe("1 234 567,40 DA");
    expect(formatDA(999.999)).toBe("1 000,00 DA");
    expect(formatDA(-1500)).toBe("-1 500,00 DA");
  });
});

describe("price input", () => {
  test("parseDecimal accepts a comma or a dot", () => {
    expect(parseDecimal("100,50")).toBe(100.5);
    expect(parseDecimal("100.50")).toBe(100.5);
    expect(parseDecimal(" 7 ")).toBe(7);
    expect(parseDecimal("0")).toBe(0);
  });
  test("parseDecimal rejects empty and invalid text", () => {
    expect(parseDecimal("")).toBeNaN();
    expect(parseDecimal("   ")).toBeNaN();
    expect(parseDecimal("abc")).toBeNaN();
    expect(parseDecimal(undefined)).toBeNaN();
  });
  test("formatPriceInput shows a stored price the way it is typed", () => {
    expect(formatPriceInput(100)).toBe("100,00");
    expect(formatPriceInput("12.5")).toBe("12,50");
  });
});

describe("dates", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 9, 31, 10, 0, 0)); // 31 Oct 2026, local
  });
  afterEach(() => jest.useRealTimers());

  test("localDateString uses the local calendar day", () => {
    expect(localDateString(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
  test("formatExpiry shows MM/YYYY without shifting the month", () => {
    expect(formatExpiry("2027-03-31")).toBe("03/2027");
    expect(formatExpiry("2027-01-01")).toBe("01/2027");
  });
  test("daysUntil counts calendar days from now", () => {
    expect(daysUntil("2026-11-30")).toBe(30);
    expect(daysUntil("2026-10-30")).toBe(-1);
  });
  test("isExpiringSoon covers soon and already expired, not far dates", () => {
    expect(isExpiringSoon({ earliest_expiry: "2026-11-20" }, 30)).toBe(true);
    expect(isExpiringSoon({ earliest_expiry: "2026-10-01" }, 30)).toBe(true);
    expect(isExpiringSoon({ earliest_expiry: "2027-06-30" }, 30)).toBe(false);
    expect(isExpiringSoon({ earliest_expiry: null }, 30)).toBe(false);
  });
  test("the alert window is respected", () => {
    expect(isExpiringSoon({ earliest_expiry: "2027-01-15" }, 30)).toBe(false);
    expect(isExpiringSoon({ earliest_expiry: "2027-01-15" }, 90)).toBe(true);
  });
});
