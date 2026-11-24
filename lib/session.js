import AsyncStorage from "@react-native-async-storage/async-storage";

// The signed-in session: { access_token, refresh_token, expires_at, user }.
// Kept in memory (read by every request) and saved on the phone.
const KEY = "pharma.session";

let current = null;
const listeners = new Set();

const notify = () => listeners.forEach((fn) => fn(current));

export async function loadSession() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    current = raw ? JSON.parse(raw) : null;
  } catch {
    current = null;
  }
  return current;
}

export const getSession = () => current;

export async function saveSession(session) {
  current = session;
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // the session still works until the app closes
  }
  notify();
}

export async function clearSession() {
  current = null;
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {
    // nothing to do
  }
  notify();
}

export function subscribeSession(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
