import { supabase } from "@/lib/supabase";

// The till of one day ("YYYY-MM-DD", pharmacy time). Sales count on the day they
// were made, refunds on the day they were paid out. closing is null until the
// owner closes the day.
export async function fetchDayReport(day) {
  const { data, error } = await supabase.rpc("day_report", { p_day: day }).single();
  if (error) throw error;
  const n = (v) => Number(v ?? 0);
  return {
    salesCount: n(data.sales_count),
    cashSales: n(data.cash_sales),
    cardSales: n(data.card_sales),
    returnsCount: n(data.returns_count),
    cashRefunds: n(data.cash_refunds),
    cardRefunds: n(data.card_refunds),
    expectedCash: n(data.cash_sales) - n(data.cash_refunds),
    closing: data.closing_id
      ? {
          id: data.closing_id,
          countedCash: n(data.counted_cash),
          expectedCash: n(data.expected_cash),
          closedAt: data.closed_at,
          closedBy: data.closed_by_name,
          note: data.note,
        }
      : null,
  };
}

// Owner only. Closes the day once, with the cash really counted in the till.
export async function closeDay({ day, countedCash, note }) {
  const { data, error } = await supabase.rpc("close_day", {
    p_day: day,
    p_counted_cash: countedCash,
    p_note: note?.trim() || null,
  });
  if (error) throw error;
  return data;
}
