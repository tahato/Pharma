import AsyncStorage from "@react-native-async-storage/async-storage";

// The address of the pharmacy server (for example http://192.168.1.20:3000).
// Stored on the phone so a changed address needs no new app build; the env
// value (EXPO_PUBLIC_API_URL) is only a default.
const KEY = "pharma.serverUrl";
const DEFAULT_PORT = 3000;

let current = null;
const listeners = new Set();

// "192.168.1.20" -> "http://192.168.1.20:3000". Returns null when it cannot be an address.
export function normalizeServerUrl(input) {
  let s = String(input ?? "").trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  s = s.replace(/\/+$/, "");
  const m = s.match(/^(https?):\/\/([a-z0-9]([a-z0-9.-]*[a-z0-9])?)(:(\d{1,5}))?$/i);
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  const host = m[2].toLowerCase();
  let port = m[5] ? Number(m[5]) : null;
  if (port !== null && (port < 1 || port > 65535)) return null;
  if (port === null && scheme === "http") port = DEFAULT_PORT;
  return `${scheme}://${host}${port !== null ? `:${port}` : ""}`;
}

export async function loadServerUrl() {
  let stored = null;
  try {
    stored = await AsyncStorage.getItem(KEY);
  } catch {
    // unreadable storage: fall back to the default
  }
  current = normalizeServerUrl(stored) ?? normalizeServerUrl(process.env.EXPO_PUBLIC_API_URL);
  return current;
}

// Synchronous: valid once loadServerUrl() has run (the auth provider waits for it).
export const getServerUrl = () => current;

export async function saveServerUrl(input) {
  const url = normalizeServerUrl(input);
  if (!url) throw new Error("invalid_server_url");
  await AsyncStorage.setItem(KEY, url);
  current = url;
  listeners.forEach((fn) => fn(url));
  return url;
}

export function subscribeServerUrl(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// True when the server answers its health check.
export async function testServer(url, timeoutMs = 5000) {
  const base = normalizeServerUrl(url);
  if (!base) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/health`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
