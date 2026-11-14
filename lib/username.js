// Accounts sign in with a unique user name, not an e-mail address.
// Supabase Auth needs an e-mail, so each name maps to a private one that is
// never used for mail: "Taha" -> "taha@users.pharmacie.app". Names are
// case-insensitive. The same rules live in the manage-staff edge function and
// in the profiles_username_format check; change all three together.
export const AUTH_EMAIL_DOMAIN = "users.pharmacie.app";
export const USERNAME_PATTERN = /^[a-z0-9._-]{3,30}$/;

export const normalizeUsername = (name) => String(name ?? "").trim().toLowerCase();

export const isValidUsername = (name) => USERNAME_PATTERN.test(normalizeUsername(name));

export const usernameToEmail = (name) => `${normalizeUsername(name)}@${AUTH_EMAIL_DOMAIN}`;
