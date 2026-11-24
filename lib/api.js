import { clearSession, getSession, saveSession } from "@/lib/session";
import { getServerUrl } from "@/lib/serverUrl";

// Talking to the pharmacy server: plain calls (api), calls with the signed-in
// session (authFetch, used by the data client), and token refresh.

const TIMEOUT_MS = 20000;
// Matches the network wording errorKey() already understands.
const timeoutError = () => new Error("Network request failed (timed out)");

function baseUrl() {
  const url = getServerUrl();
  if (!url) throw new Error("server_not_set");
  return url;
}

async function fetchWithTimeout(url, init = {}) {
  if (init.signal) return fetch(url, init); // the caller controls cancellation
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e) {
    if (e?.name === "AbortError") throw timeoutError();
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function errorFromResponse(res) {
  let code = "server_error";
  try {
    code = (await res.json()).error ?? code;
  } catch {
    // not JSON: keep the generic code
  }
  const error = new Error(code);
  error.status = res.status;
  return error;
}

// JSON call without a session (sign-in, register, refresh).
async function post(path, body) {
  const res = await fetchWithTimeout(`${baseUrl()}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await errorFromResponse(res);
  return res.json();
}

let refreshing = null;

// Exchanges the refresh token for a new session. A rejected token means the
// login is over (signed out); a network failure keeps the session untouched.
export function refreshSession() {
  refreshing ??= (async () => {
    const session = getSession();
    if (!session) return null;
    try {
      const next = await post("/auth/refresh", { refresh_token: session.refresh_token });
      await saveSession(next);
      return next;
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        await clearSession();
        return null;
      }
      throw e;
    }
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function accessToken() {
  let session = getSession();
  if (!session) return null;
  if (session.expires_at - 60 < Date.now() / 1000) session = await refreshSession();
  return session?.access_token ?? null;
}

// fetch with the session token. Used by the data client for every .from() / .rpc().
export async function authFetch(input, init = {}) {
  const send = (token) => {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetchWithTimeout(input, { ...init, headers });
  };
  const token = await accessToken();
  let res = await send(token);
  if (res.status === 401 && token) {
    // A deactivated account is refused at once: end the session.
    if (/account_disabled/.test(await res.clone().text())) {
      await clearSession();
      return res;
    }
    // Otherwise the token may just have expired (clock drift): refresh once.
    const next = await refreshSession().catch(() => null);
    if (next) res = await send(next.access_token);
  }
  return res;
}

// JSON call with the session (team management, photos). Throws Error(code).
export async function api(path, { method = "POST", body } = {}) {
  const res = await authFetch(`${baseUrl()}${path}`, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw await errorFromResponse(res);
  return res.json();
}

// Sign-in and registration: both return a session and store it.
export async function startSession(path, username, password) {
  const session = await post(path, { username, password });
  await saveSession(session);
  return session;
}

export async function endSession() {
  const session = getSession();
  await clearSession();
  if (session) {
    // best effort: revoke the login on the server
    post("/auth/logout", { refresh_token: session.refresh_token }).catch(() => {});
  }
}

export async function uploadProductImage(uri) {
  const ext = (uri.split("?")[0].split(".").pop() ?? "").toLowerCase();
  const type = ext === "png" ? "png" : ext === "webp" ? "webp" : "jpeg";
  const bytes = await (await fetch(uri)).arrayBuffer();
  const res = await authFetch(`${baseUrl()}/files/product-images`, {
    method: "POST",
    headers: { "Content-Type": `image/${type}` },
    body: bytes,
  });
  if (!res.ok) throw await errorFromResponse(res);
  return (await res.json()).path;
}

export async function deleteProductImage(path) {
  await authFetch(`${baseUrl()}/files/product-images/${encodeURIComponent(path)}`, { method: "DELETE" });
}

export function productImageUrl(path) {
  const url = getServerUrl();
  if (!path || !url) return null;
  return `${url}/files/product-images/${encodeURIComponent(path)}`;
}
