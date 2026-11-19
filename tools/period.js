// Start of a reporting period as an ISO timestamp: days = 0 means today only,
// 6 = the last 7 days including today, 29 = the last 30 days.
export function periodStart(days) {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - days);
  return from.toISOString();
}
