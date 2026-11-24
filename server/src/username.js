// Accounts sign in with a unique user name. The database keeps a private
// address derived from it, never used for mail: "Taha" -> "taha@users.pharmacie.app".
// Same rules as lib/username.js in the app and the profiles_username_format
// check in the schema: change all three together.
export const AUTH_EMAIL_DOMAIN = 'users.pharmacie.app';
const USERNAME_PATTERN = /^[a-z0-9._-]{3,30}$/;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;

export const normalizeUsername = (name) => String(name ?? '').trim().toLowerCase();
export const isValidUsername = (name) => USERNAME_PATTERN.test(normalizeUsername(name));
export const usernameToEmail = (name) => `${normalizeUsername(name)}@${AUTH_EMAIL_DOMAIN}`;

export function isValidPassword(password) {
  return typeof password === 'string'
    && password.length >= MIN_PASSWORD_LENGTH
    && password.length <= MAX_PASSWORD_LENGTH;
}
