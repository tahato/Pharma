import { supabase } from "@/lib/supabase";

// items: [{ productId, qty, batchId? }]. With a batchId the units come from that
// batch only; without one, earliest expiry first. saleId makes a retry safe:
// the same id never creates a second sale.
export async function createSale(items, saleId) {
  const { data, error } = await supabase.rpc("create_sale", {
    p_items: items.map((i) => ({
      product_id: i.productId,
      quantity: i.qty,
      batch_id: i.batchId ?? null,
    })),
    p_sale_id: saleId,
  });
  if (error) throw error;
  return data;
}

function periodStart(days) {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - days);
  return from.toISOString();
}

// Totals are computed by the database, so they are right even when there are
// more sales than the list below loads.
export async function fetchSalesSummary(days) {
  const { data, error } = await supabase
    .rpc("sales_summary", { p_from: periodStart(days) })
    .single();
  if (error) throw error;
  return { count: Number(data.sales_count), total: Number(data.total) };
}

// Owner only: sales count and total per seller for the period.
export async function fetchSalesBySeller(days) {
  const { data, error } = await supabase.rpc("sales_by_seller", { p_from: periodStart(days) });
  if (error) throw error;
  return data.map((r) => ({
    name: r.seller_name ?? "",
    count: Number(r.sales_count),
    total: Number(r.total),
  }));
}

async function fetchSellerSummary(days, seller) {
  const rows = await fetchSalesBySeller(days);
  const row = rows.find((r) => r.name === seller);
  return { count: row?.count ?? 0, total: row?.total ?? 0 };
}

export const SALES_LIST_LIMIT = 200;

// days = 0 means today only; 6 = the last 7 days including today.
// The list shows the latest SALES_LIST_LIMIT sales of the period; seller (owner
// only) limits it to one employee.
export async function fetchSales(days, seller = null) {
  let req = supabase
    .from("sales")
    .select("id, number, total, created_at, seller_name, sale_items(quantity)")
    .gte("created_at", periodStart(days))
    .order("created_at", { ascending: false })
    .limit(SALES_LIST_LIMIT);
  if (seller) req = req.eq("seller_name", seller);
  const [summary, list] = await Promise.all([
    seller ? fetchSellerSummary(days, seller) : fetchSalesSummary(days),
    req,
  ]);
  if (list.error) throw list.error;
  return {
    summary,
    sales: list.data.map((s) => ({
      ...s,
      itemCount: s.sale_items.reduce((sum, i) => sum + i.quantity, 0),
    })),
  };
}

export async function fetchSale(id) {
  const { data, error } = await supabase
    .from("sales")
    .select(
      "id, number, total, created_at, seller_name, sale_items(quantity, unit_price, products(name))",
    )
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}
