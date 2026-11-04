export const EXPIRY_ALERT_DAYS = 30;

// Date-only strings ("2027-03-31") are parsed at noon so time zones never shift the day.
const toDate = (iso) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);

const pad = (n) => String(n).padStart(2, "0");

// Local calendar date as "YYYY-MM-DD" (what the database `date` columns expect).
export function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Works on rows of the product_stock view.
export function stockStatus(product) {
  if (product.qty <= 0) return "out";
  if (product.qty <= product.min_stock) return "low";
  return "ok";
}

export function daysUntil(iso) {
  return Math.round((toDate(iso) - new Date()) / 86400000);
}

// earliest_expiry includes batches that are already expired.
export function isExpiringSoon(product, days = EXPIRY_ALERT_DAYS) {
  return !!product.earliest_expiry && daysUntil(product.earliest_expiry) <= days;
}

export function formatExpiry(iso) {
  const d = toDate(iso);
  return `${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

// Prices are always shown with two decimals and a comma: 2 720,00 DA
export function formatDA(amount) {
  const [whole, cents] = Number(amount).toFixed(2).split(".");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${cents} DA`;
}

// Reads a number typed by the user; accepts "," or "." as the decimal sign.
// Returns NaN for empty or invalid text.
export function parseDecimal(text) {
  const clean = String(text ?? "").trim().replace(",", ".");
  if (clean === "") return NaN;
  const n = Number(clean);
  return Number.isFinite(n) ? n : NaN;
}

// A stored price as it appears in an input field: 100 -> "100,00"
export function formatPriceInput(value) {
  return Number(value).toFixed(2).replace(".", ",");
}
