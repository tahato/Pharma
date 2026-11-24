/**
 * @jest-environment node
 */
// Opt-in: runs the app's own sign-in, data and photo code against a REAL server
// (API + PostgREST + PostgreSQL) started on the TEST database. It creates
// accounts and products, so never point it at real data.
//
//   cd server; $env:PHARMA_DB='pharma_test'; node scripts/db-setup.mjs --reset
//   (start PostgREST and `npm start` with PHARMA_DB=pharma_test, see docs/LOCAL_BACKEND.md)
//   cd ..; $env:INTEGRATION_URL='http://127.0.0.1:3000'; npx jest integration
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

const URL_UNDER_TEST = process.env.INTEGRATION_URL;
const run = URL_UNDER_TEST ? describe : describe.skip;

run("app code against the local server", () => {
  const { api, endSession, productImageUrl, startSession, uploadProductImage } = require("@/lib/api");
  const { backend } = require("@/lib/backend");
  const { saveServerUrl, testServer } = require("@/lib/serverUrl");
  const { clearSession, getSession } = require("@/lib/session");
  const { errorKey } = require("@/services/errors");
  const team = require("@/services/team");
  const products = require("@/services/products");
  const sales = require("@/services/sales");

  const suffix = Math.random().toString(36).slice(2, 7);
  const owner = `it-owner-${suffix}`;
  const staff = `it-staff-${suffix}`;
  let productId;

  beforeAll(async () => {
    await saveServerUrl(URL_UNDER_TEST);
    await clearSession();
  });

  test("the server answers its health check", async () => {
    expect(await testServer(URL_UNDER_TEST)).toBe(true);
  });

  test("register, then data calls work with the session", async () => {
    await startSession("/auth/register", owner, "password-123");
    expect(getSession().user.username).toBe(owner);
    const { data, error } = await backend.from("profiles").select("id, username, role").eq("id", getSession().user.id).single();
    expect(error).toBeNull();
    expect(data.username).toBe(owner);
  });

  test("create a product, sell it, history and stock follow", async () => {
    productId = await products.createProduct(
      { name: `IT Product ${suffix}`, barCode: `IT${suffix}`, classe: "Test", htPrice: "100", ppa: "150", minStock: "5", qt: "20", expiry: "2030-01-31" },
      null,
    );
    expect(typeof productId).toBe("string");
    const sale = await sales.createSale([{ productId, qty: 3 }], crypto.randomUUID(), "cash");
    expect(sale).toBeTruthy();
    const detail = await products.fetchProduct(productId);
    expect(detail.qty).toBe(17);
  });

  test("database errors reach errorKey() with the same codes as before", async () => {
    const { error } = await backend.rpc("create_sale", {
      p_items: [{ product_id: productId, quantity: 9999 }],
      p_sale_id: crypto.randomUUID(),
      p_payment_method: "cash",
    });
    expect(errorKey(error)).toBe("errInsufficientStock");
  });

  test("photo upload and public address", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(7)]);
    const path = await uploadProductImage(`data:image/jpeg;base64,${Buffer.from(jpeg).toString("base64")}`);
    expect(path).toMatch(/\.jpg$/);
    const res = await fetch(productImageUrl(path));
    expect(res.status).toBe(200);
  });

  test("team: create an employee, deactivate them, they are cut off at once", async () => {
    const { id } = await team.createStaff({ username: staff, password: "password-123" });
    // sign in as the employee in a second step, then return to the owner
    const ownerSession = getSession();
    await clearSession();
    await startSession("/auth/login", staff, "password-123");
    const staffSession = getSession();
    expect((await backend.from("product_stock").select("id").limit(1)).error).toBeNull();

    await clearSession();
    await require("@/lib/session").saveSession(ownerSession);
    await team.setActive(id, false);

    await require("@/lib/session").saveSession(staffSession);
    const refused = await backend.from("product_stock").select("id").limit(1);
    expect(refused.error).not.toBeNull();
    expect(getSession()).toBeNull(); // the app ended the session by itself
  });

  test("wrong password gives the invalid-login message", async () => {
    await expect(startSession("/auth/login", owner, "wrong-password")).rejects.toMatchObject({
      message: "invalid_credentials",
    });
  });

  test("sign out revokes the login", async () => {
    await startSession("/auth/login", owner, "password-123");
    const refreshToken = getSession().refresh_token;
    await endSession();
    expect(getSession()).toBeNull();
    const res = await fetch(`${URL_UNDER_TEST}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    expect(res.status).toBe(401);
  });

  test("api() reports a server code as the Error message", async () => {
    await expect(api("/admin/users", { body: { username: "x", password: "password-123" } })).rejects.toBeTruthy();
  });
});
