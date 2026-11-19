import { supabase } from "@/lib/supabase";
import { fetchProfit, fetchSalesSummary } from "@/services/sales";
import { periodStart } from "@/tools/period";

export const TOP_PRODUCTS_LIMIT = 10;
const PAGE = 1000;

const one = async (name, from) => {
  const { data, error } = await supabase.rpc(name, { p_from: from }).single();
  if (error) throw error;
  return data;
};

// Owner only. Everything the reports screen shows for a period (days = 0 is
// today only). Sales figures are net of returns.
export async function fetchReport(days) {
  const from = periodStart(days);
  const [sales, profit, returns, purchases, top, losses] = await Promise.all([
    fetchSalesSummary(days),
    fetchProfit(days),
    one("returns_summary", from),
    one("purchases_summary", from),
    supabase.rpc("top_products", { p_from: from, p_limit: TOP_PRODUCTS_LIMIT }),
    supabase.rpc("losses_report", { p_from: from }),
  ]);
  if (top.error) throw top.error;
  if (losses.error) throw losses.error;
  return {
    sales, // { count, total }
    profit, // { revenue, cost, margin, linesWithoutCost }
    returnsCount: Number(returns.returns_count),
    refunded: Number(returns.refunded),
    deliveries: Number(purchases.deliveries),
    purchasesCost: Number(purchases.total_cost),
    top: top.data.map((r) => ({
      id: r.product_id,
      name: r.product_name,
      units: Number(r.units),
      revenue: Number(r.revenue),
      margin: Number(r.margin),
    })),
    losses: losses.data.map((r) => ({
      kind: r.kind,
      units: Number(r.units),
      costValue: Number(r.cost_value),
      linesWithoutCost: Number(r.lines_without_cost),
    })),
  };
}

// Every sale of the period (not only the latest ones), oldest first, for the CSV.
export async function fetchSalesForExport(days) {
  const from = periodStart(days);
  const rows = [];
  for (let page = 0; ; page += 1) {
    const { data, error } = await supabase
      .from("sales")
      .select("number, created_at, seller_name, payment_method, total, returned_total")
      .gte("created_at", from)
      .order("created_at")
      .order("number")
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return rows;
}
