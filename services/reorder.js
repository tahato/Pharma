import { supabase } from "@/lib/supabase";

// The products to order (stock at or below the minimum), grouped by the caller:
// suggested_qty brings the stock back to the larger of 2 x minimum and the units
// sold in the last 30 days. unit_cost is null for staff and when unknown.
export async function fetchReorderList() {
  const { data, error } = await supabase.rpc("reorder_list");
  if (error) throw error;
  return data.map((r) => ({
    ...r,
    qty: Number(r.qty),
    min_stock: Number(r.min_stock),
    sold_30d: Number(r.sold_30d),
    suggested_qty: Number(r.suggested_qty),
    unit_cost: r.unit_cost === null ? null : Number(r.unit_cost),
  }));
}

// The saved order lines that are still open: manual items not ordered yet
// (status "to_order") and lines ticked as ordered (status "ordered"), oldest first.
export async function fetchReorderItems() {
  const { data, error } = await supabase
    .from("reorder_lines")
    .select(
      "id, product_id, name, is_manual, quantity, supplier_id, supplier_name, status, note, created_by_name, ordered_at, ordered_by_name",
    )
    .is("closed_at", null)
    .in("status", ["to_order", "ordered"])
    .order("created_at");
  if (error) throw error;
  return data;
}

// Lines that arrived ("received") or were removed ("cancelled"), newest first.
export async function fetchReorderHistory(limit = 30) {
  const { data, error } = await supabase
    .from("reorder_lines")
    .select(
      "id, name, is_manual, quantity, supplier_name, status, ordered_at, ordered_by_name, closed_at, closed_by_name",
    )
    .in("status", ["received", "cancelled"])
    .order("closed_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data;
}

// A product that is not in the app yet (or that you want to order anyway).
export async function addManualItem({ name, quantity, supplierId, note }) {
  const { data, error } = await supabase.rpc("reorder_add_manual", {
    p_name: name,
    p_quantity: quantity,
    p_supplier_id: supplierId ?? null,
    p_note: note?.trim() || null,
  });
  if (error) throw error;
  return data;
}

// Tick (ordered = true) or untick a line. A suggested product has no itemId: pass
// its productId, quantity and supplierId to save it as ordered.
export async function setOrdered({ itemId, productId, quantity, supplierId, ordered }) {
  const { data, error } = await supabase.rpc("reorder_set_ordered", {
    p_item_id: itemId ?? null,
    p_product_id: productId ?? null,
    p_quantity: quantity ?? null,
    p_supplier_id: supplierId ?? null,
    p_ordered: ordered,
  });
  if (error) throw error;
  return data;
}

export async function updateItemQuantity({ itemId, quantity }) {
  const { error } = await supabase.rpc("reorder_update_quantity", {
    p_item_id: itemId,
    p_quantity: quantity,
  });
  if (error) throw error;
}

// Delete a line. A saved line is cancelled (kept in the history); a suggested
// product (productId only) is ignored until it receives new stock.
export async function removeItem({ itemId, productId }) {
  const { error } = await supabase.rpc("reorder_remove", {
    p_item_id: itemId ?? null,
    p_product_id: productId ?? null,
  });
  if (error) throw error;
}
