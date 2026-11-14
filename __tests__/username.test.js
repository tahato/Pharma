import { isValidUsername, normalizeUsername, usernameToEmail } from "@/lib/username";

describe("username", () => {
  test("is case-insensitive and trimmed", () => {
    expect(normalizeUsername("  Taha.Nad ")).toBe("taha.nad");
    expect(usernameToEmail("Taha")).toBe("taha@users.pharmacie.app");
  });

  test.each(["abc", "Taha", "a.b-c_d", "user123", "x".repeat(30)])("accepts %s", (name) => {
    expect(isValidUsername(name)).toBe(true);
  });

  test.each(["", "ab", "has space", "a@b.com", "é-accent", "x".repeat(31), "semi;colon"])(
    "rejects %j",
    (name) => {
      expect(isValidUsername(name)).toBe(false);
    },
  );
});
