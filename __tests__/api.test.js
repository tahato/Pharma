jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

const { authFetch, api, endSession, productImageUrl, refreshSession, startSession } = require("@/lib/api");
const { saveServerUrl } = require("@/lib/serverUrl");
const { clearSession, getSession, saveSession } = require("@/lib/session");

const NOW = () => Math.floor(Date.now() / 1000);
const session = (overrides = {}) => ({
  access_token: "access-1",
  refresh_token: "refresh-1",
  expires_at: NOW() + 3600,
  user: { id: "u1", username: "taha", role: "owner" },
  ...overrides,
});
const reply = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
  clone() {
    return this;
  },
});
const sentHeaders = (call) => new Headers(call[1].headers);

beforeEach(async () => {
  await saveServerUrl("http://10.0.0.5:3000");
  await clearSession();
  global.fetch = jest.fn();
});
afterEach(() => {
  delete global.fetch;
});

describe("authFetch", () => {
  test("sends the access token", async () => {
    await saveSession(session());
    global.fetch.mockResolvedValue(reply(200, []));
    await authFetch("http://10.0.0.5:3000/rest/v1/products");
    expect(sentHeaders(global.fetch.mock.calls[0]).get("Authorization")).toBe("Bearer access-1");
  });

  test("refreshes a token that is about to expire before sending", async () => {
    await saveSession(session({ expires_at: NOW() + 10 }));
    global.fetch
      .mockResolvedValueOnce(reply(200, session({ access_token: "access-2", refresh_token: "refresh-2" })))
      .mockResolvedValueOnce(reply(200, []));
    await authFetch("http://10.0.0.5:3000/rest/v1/products");
    expect(global.fetch.mock.calls[0][0]).toBe("http://10.0.0.5:3000/auth/refresh");
    expect(sentHeaders(global.fetch.mock.calls[1]).get("Authorization")).toBe("Bearer access-2");
    expect(getSession().refresh_token).toBe("refresh-2");
  });

  test("a 401 on a token that looked valid: refresh once, then retry", async () => {
    await saveSession(session());
    global.fetch
      .mockResolvedValueOnce(reply(401, { message: "JWT expired" }))
      .mockResolvedValueOnce(reply(200, session({ access_token: "access-2", refresh_token: "refresh-2" })))
      .mockResolvedValueOnce(reply(200, [{ id: 1 }]));
    const res = await authFetch("http://10.0.0.5:3000/rest/v1/products");
    expect(res.status).toBe(200);
    expect(sentHeaders(global.fetch.mock.calls[2]).get("Authorization")).toBe("Bearer access-2");
  });

  test("a deactivated account ends the session at once", async () => {
    await saveSession(session());
    global.fetch.mockResolvedValue(reply(401, { message: "account_disabled" }));
    const res = await authFetch("http://10.0.0.5:3000/rest/v1/products");
    expect(res.status).toBe(401);
    expect(getSession()).toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(1); // no refresh attempt
  });

  test("without a session nothing is added", async () => {
    global.fetch.mockResolvedValue(reply(200, []));
    await authFetch("http://10.0.0.5:3000/rest/v1/x");
    expect(sentHeaders(global.fetch.mock.calls[0]).has("Authorization")).toBe(false);
  });
});

describe("refreshSession", () => {
  test("a rejected refresh token signs the user out", async () => {
    await saveSession(session());
    global.fetch.mockResolvedValue(reply(401, { error: "invalid_refresh_token" }));
    expect(await refreshSession()).toBeNull();
    expect(getSession()).toBeNull();
  });

  test("a network failure keeps the session", async () => {
    await saveSession(session());
    global.fetch.mockRejectedValue(new TypeError("Network request failed"));
    await expect(refreshSession()).rejects.toThrow(/network/i);
    expect(getSession().refresh_token).toBe("refresh-1");
  });

  test("simultaneous calls share one refresh", async () => {
    await saveSession(session());
    global.fetch.mockResolvedValue(reply(200, session({ refresh_token: "refresh-2" })));
    await Promise.all([refreshSession(), refreshSession(), refreshSession()]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("sign in and out", () => {
  test("startSession stores the session the server returns", async () => {
    global.fetch.mockResolvedValue(reply(200, session()));
    await startSession("/auth/login", "taha", "password-123");
    const call = global.fetch.mock.calls[0];
    expect(call[0]).toBe("http://10.0.0.5:3000/auth/login");
    expect(JSON.parse(call[1].body)).toEqual({ username: "taha", password: "password-123" });
    expect(getSession().user.username).toBe("taha");
  });

  test("a server error code becomes the Error message", async () => {
    global.fetch.mockResolvedValue(reply(401, { error: "invalid_credentials" }));
    await expect(startSession("/auth/login", "taha", "x")).rejects.toMatchObject({
      message: "invalid_credentials",
      status: 401,
    });
    expect(getSession()).toBeNull();
  });

  test("endSession clears at once and revokes on the server", async () => {
    await saveSession(session());
    global.fetch.mockResolvedValue(reply(200, { ok: true }));
    await endSession();
    expect(getSession()).toBeNull();
    expect(global.fetch.mock.calls[0][0]).toBe("http://10.0.0.5:3000/auth/logout");
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({ refresh_token: "refresh-1" });
  });
});

describe("api (team calls)", () => {
  test("posts JSON with the token and returns the answer", async () => {
    await saveSession(session());
    global.fetch.mockResolvedValue(reply(201, { id: "new-id" }));
    const out = await api("/admin/users", { body: { username: "nadia", password: "password-123" } });
    expect(out).toEqual({ id: "new-id" });
    expect(sentHeaders(global.fetch.mock.calls[0]).get("Authorization")).toBe("Bearer access-1");
  });

  test("failures throw the server code", async () => {
    await saveSession(session());
    global.fetch.mockResolvedValue(reply(409, { error: "username_taken" }));
    await expect(api("/admin/users", { body: {} })).rejects.toThrow("username_taken");
  });
});

describe("photos", () => {
  test("the photo address is built from the server address", () => {
    expect(productImageUrl("abc.jpg")).toBe("http://10.0.0.5:3000/files/product-images/abc.jpg");
    expect(productImageUrl(null)).toBeNull();
  });
});
