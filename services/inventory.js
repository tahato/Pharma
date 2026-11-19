import { supabase } from "@/lib/supabase";

// The count being made, with its lines (newest first), or null when none is open.
export async function fetchOpenCount() {
  const { data: count, error } = await supabase
    .from("stock_counts")
    .select("id, note, seller_name, created_at")
    .eq("status", "open")
    .maybeSingle();
  if (error) throw error;
  if (!count) return null;
  const { data: lines, error: linesError } = await supabase
    .from("stock_count_lines")
    .select(
      "id, batch_id, product_id, product_name, code, expiry_date, is_expired, expected_qty, counted_qty, difference",
    )
    .eq("count_id", count.id)
    .order("updated_at", { ascending: false });
  if (linesError) throw linesError;
  return { ...count, lines };
}

// Past counts (applied or cancelled), newest first.
export async function fetchCountHistory(limit = 20) {
  const { data, error } = await supabase
    .from("stock_counts")
    .select(
      "id, status, note, seller_name, created_at, closed_at, closed_by_name, stock_count_items(expected_qty, counted_qty)",
    )
    .neq("status", "open")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data.map((c) => ({
    ...c,
    lineCount: c.stock_count_items.length,
    differenceCount: c.stock_count_items.filter((i) => i.counted_qty !== i.expected_qty).length,
  }));
}

export async function startCount(note) {
  const { data, error } = await supabase.rpc("start_count", { p_note: note?.trim() || null });
  if (error) throw error;
  return data;
}

// Counts (or recounts) one batch. Stock does not change until the count is applied.
export async function setCountLine({ countId, batchId, counted }) {
  const { error } = await supabase.rpc("set_count_line", {
    p_count_id: countId,
    p_batch_id: batchId,
    p_counted_qty: counted,
  });
  if (error) throw error;
}

// Owner only. Returns the number of batches corrected.
export async function applyCount(countId) {
  const { data, error } = await supabase.rpc("apply_count", { p_count_id: countId });
  if (error) throw error;
  return data;
}

export async function cancelCount(countId) {
  const { error } = await supabase.rpc("cancel_count", { p_count_id: countId });
  if (error) throw error;
}
