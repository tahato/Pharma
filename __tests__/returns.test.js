jest.mock("@/lib/supabase", () => ({ supabase: {} }));

const { returnStatus } = require("@/services/sales");

describe("returnStatus", () => {
  it("is none when nothing was returned", () => {
    expect(returnStatus({ total: "500.00", returned_total: "0.00" })).toBe("none");
    expect(returnStatus({ total: 500 })).toBe("none");
  });

  it("is partial when some of the total was returned", () => {
    expect(returnStatus({ total: "500.00", returned_total: "100.00" })).toBe("partial");
  });

  it("is full when the whole total was returned", () => {
    expect(returnStatus({ total: "500.00", returned_total: "500.00" })).toBe("full");
  });
});
