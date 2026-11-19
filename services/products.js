import { supabase } from "@/lib/supabase";
import { isLotCode, normalizeCode } from "@/tools/batch";
import { EXPIRY_ALERT_DAYS, localDateString, parseDecimal } from "@/tools/stock";

export const PAGE_SIZE = 30;

function soonDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localDateString(d);
}

// Characters that would break PostgREST's or() filter syntax.
const sanitize = (text) => text.replace(/[%,()*\\]/g, " ").trim();

// One page of the stock list. filter: "all" | "low" | "expiring".
export async function fetchProductPage({
  query = "",
  filter = "all",
  page = 0,
  pageSize = PAGE_SIZE,
  expiryDays = EXPIRY_ALERT_DAYS,
}) {
  let req = supabase
    .from("product_stock")
    .select("*")
    .order("name")
    .order("id")
    .range(page * pageSize, page * pageSize + pageSize - 1);

  const text = sanitize(query);
  if (text) req = req.or(`name.ilike.%${text}%,barcode.ilike.%${text}%`);
  if (filter === "low") req = req.eq("is_low", true);
  if (filter === "expiring") req = req.lte("earliest_expiry", soonDate(expiryDays));

  const { data, error } = await req;
  if (error) throw error;
  return data;
}

export function searchProducts(query, limit = 5) {
  return fetchProductPage({ query, pageSize: limit });
}

export async function fetchProduct(id) {
  const [product, batches] = await Promise.all([
    supabase.from("product_stock").select("*").eq("id", id).single(),
    supabase
      .from("batches")
      .select(
        "id, code, lot_number, quantity, initial_quantity, expiry_date, suppliers(name), batch_costs(unit_cost)",
      )
      .eq("product_id", id)
      .gt("quantity", 0)
      .order("expiry_date"),
  ]);
  if (product.error) throw product.error;
  if (batches.error) throw batches.error;
  return { ...product.data, batches: batches.data };
}

async function fetchProductByBarcode(code) {
  const { data, error } = await supabase
    .from("product_stock")
    .select("*")
    .eq("barcode", code)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// One batch with its product (view batch_stock), by its printed or typed code.
async function fetchBatchByCode(code) {
  const { data, error } = await supabase
    .from("batch_stock")
    .select("*")
    .eq("code", normalizeCode(code))
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function fetchBatchById(id) {
  const { data, error } = await supabase.from("batch_stock").select("*").eq("id", id).single();
  if (error) throw error;
  return data;
}

// The batch created last for a product (used to print its label after adding stock).
export async function fetchLatestBatch(productId) {
  const { data, error } = await supabase
    .from("batch_stock")
    .select("*")
    .eq("product_id", productId)
    .order("received_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function fetchProductRow(id) {
  const { data, error } = await supabase.from("product_stock").select("*").eq("id", id).single();
  if (error) throw error;
  return data;
}

// A scanned or typed code is either a lot code (picks one batch) or a product
// barcode (the batch is left to the earliest-expiry rule). null = unknown code.
export async function resolveScan(code) {
  const raw = String(code ?? "").trim();
  if (!raw) return null;
  if (isLotCode(raw)) {
    const batch = await fetchBatchByCode(raw);
    if (batch) return { product: await fetchProductRow(batch.product_id), batch };
  }
  const product = await fetchProductByBarcode(raw);
  return product ? { product, batch: null } : null;
}

// Latest stock movements of a product with who made them.
export async function fetchMovements(productId, limit = 20) {
  const { data, error } = await supabase
    .from("stock_movement_log")
    .select("id, created_at, delta, reason, seller_name, batch_code")
    .eq("product_id", productId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data;
}

export function productImageUrl(path) {
  if (!path) return null;
  return supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
}

async function uploadProductImage(uri) {
  const ext = (uri.split("?")[0].split(".").pop() ?? "").toLowerCase();
  const type = ext === "png" ? "png" : ext === "webp" ? "webp" : "jpeg";
  const path = `${Date.now()}-${Math.random().toString(36).slice(2)}.${type === "jpeg" ? "jpg" : type}`;
  const body = await (await fetch(uri)).arrayBuffer();
  const { error } = await supabase.storage
    .from("product-images")
    .upload(path, body, { contentType: `image/${type}` });
  if (error) throw error;
  return path;
}

// Creates the product and its first batch in one database transaction.
export async function createProduct(values, imageUri) {
  const imagePath = imageUri ? await uploadProductImage(imageUri) : null;
  const { data, error } = await supabase.rpc("create_product", {
    p_name: values.name,
    p_barcode: values.barCode || null,
    p_classe: values.classe || null,
    p_price_ht: parseDecimal(values.htPrice),
    p_price_ppa: parseDecimal(values.ppa),
    p_min_stock: Number(values.minStock || 5),
    p_image_path: imagePath,
    p_qty: Number(values.qt || 0),
    p_expiry: values.expiry || null,
    p_lot_number: values.lotNumber?.trim() || null,
  });
  if (error) throw error;
  return data;
}

// Owner only. imageUri: a newly picked photo (or undefined to keep the current one).
export async function updateProduct(id, values, { imageUri, currentImagePath }) {
  const imagePath = imageUri ? await uploadProductImage(imageUri) : currentImagePath;
  const { error } = await supabase.rpc("update_product", {
    p_id: id,
    p_name: values.name,
    p_barcode: values.barCode || null,
    p_classe: values.classe || null,
    p_price_ht: parseDecimal(values.htPrice),
    p_price_ppa: parseDecimal(values.ppa),
    p_min_stock: Number(values.minStock || 5),
    p_image_path: imagePath ?? null,
  });
  if (error) throw error;
  // Best effort: the old photo is no longer referenced.
  if (imageUri && currentImagePath) {
    await supabase.storage.from("product-images").remove([currentImagePath]);
  }
}

// Owner only. The product is hidden everywhere; past sales keep their history.
export async function archiveProduct(id) {
  const { error } = await supabase.rpc("archive_product", { p_id: id });
  if (error) throw error;
}

// delta > 0 adds a new batch (expiry required, optional manufacturer lot number);
// delta < 0 removes from batchId, or earliest expiry first without one.
// Returns { batch_id, code } of the new batch when adding. unitCost (cost of one
// box, owner-only data) and supplierId are saved on a NEW batch only.
export async function adjustStock({
  productId,
  delta,
  reason,
  expiry,
  batchId,
  lotNumber,
  unitCost,
  supplierId,
}) {
  const { data, error } = await supabase.rpc("adjust_stock", {
    p_product_id: productId,
    p_delta: delta,
    p_reason: reason,
    p_expiry: expiry ?? null,
    p_batch_id: batchId ?? null,
    p_lot_number: lotNumber?.trim() || null,
    p_unit_cost: unitCost ?? null,
    p_supplier_id: supplierId ?? null,
  });
  if (error) throw error;
  return data;
}
