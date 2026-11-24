jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

const {
  getServerUrl, loadServerUrl, normalizeServerUrl, saveServerUrl, testServer,
} = require("@/lib/serverUrl");

describe("normalizeServerUrl", () => {
  test.each([
    ["192.168.1.20", "http://192.168.1.20:3000"],
    ["  192.168.1.20  ", "http://192.168.1.20:3000"],
    ["192.168.1.20:3000", "http://192.168.1.20:3000"],
    ["http://192.168.1.20:8080/", "http://192.168.1.20:8080"],
    ["HTTP://Pharmacie-PC:3000", "http://pharmacie-pc:3000"],
    ["pharmacie.local", "http://pharmacie.local:3000"],
    ["https://pharma.example.com", "https://pharma.example.com"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeServerUrl(input)).toBe(expected);
  });

  test.each([
    [""], ["   "], [null], [undefined],
    ["http://"], ["192.168.1.20:99999"], ["192.168.1.20:0"],
    ["http://host/path"], ["host?x=1"], ["ftp://host"], ["bad host"], ["-host"],
  ])("%j is refused", (input) => {
    expect(normalizeServerUrl(input)).toBeNull();
  });
});

describe("saving the address", () => {
  test("is kept and read back, normalised", async () => {
    await saveServerUrl("192.168.1.50");
    expect(getServerUrl()).toBe("http://192.168.1.50:3000");
    await loadServerUrl(); // as after an app restart
    expect(getServerUrl()).toBe("http://192.168.1.50:3000");
  });

  test("an invalid address is refused and the old one stays", async () => {
    await saveServerUrl("192.168.1.50");
    await expect(saveServerUrl("not valid!")).rejects.toThrow("invalid_server_url");
    expect(getServerUrl()).toBe("http://192.168.1.50:3000");
  });
});

describe("testServer", () => {
  afterEach(() => {
    delete global.fetch;
  });

  test("true when /health answers ok", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true });
    expect(await testServer("192.168.1.50")).toBe(true);
    expect(global.fetch.mock.calls[0][0]).toBe("http://192.168.1.50:3000/health");
  });

  test("false when the server is down or the address is invalid", async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError("Network request failed"));
    expect(await testServer("192.168.1.50")).toBe(false);
    expect(await testServer("bad address!")).toBe(false);
  });
});
