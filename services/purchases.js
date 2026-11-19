import { supabase } from "@/lib/supabase";

function periodStart(days) {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - days);
  return from.toISOString();
}

export const PURCHASES_LIST_LIMIT = 200;

// Owner only. Deliveries received in the period (days = 0 means today only) with
// what they cost. Deliveries without a known cost count as 0 in the total.
export async function fetchPurchases(days) {
  const [summary, list] = await Promise.all([
    supabase.rpc("purchases_summary", { p_from: periodStart(days) }).single(),
    supabase
      .from("purchase_log")
      .select("id, received_at, code, quantity, product_name, supplier_name, unit_cost")
      .gte("received_at", periodStart(days))
      .order("received_at", { ascending: false })
      .limit(PURCHASES_LIST_LIMIT),
  ]);
  if (summary.error) throw summary.error;
  if (list.error) throw list.error;
  return {
    deliveries: Number(summary.data.deliveries),
    totalCost: Number(summary.data.total_cost),
    list: list.data.map((r) => ({
      ...r,
      unit_cost: r.unit_cost === null ? null : Number(r.unit_cost),
    })),
  };
}
