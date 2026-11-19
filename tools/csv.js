// A spreadsheet-friendly CSV. French spreadsheets expect ";" as the separator and
// "," as the decimal sign; English ones "," ... so the separator follows the
// decimal sign: decimal "," -> ";" separator, decimal "." -> "," separator.
// Cells starting with = + - @ are prefixed with ' so a spreadsheet never runs
// them as a formula.
function cell(value, decimal, separator) {
  if (value === null || value === undefined) return "";
  let text = typeof value === "number" ? String(value).replace(".", decimal) : String(value);
  if (typeof value === "string" && /^[=+\-@]/.test(text)) text = `'${text}`;
  if (text.includes(separator) || /["\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

// columns: [{ header, value: (row) => cell value }]
export function toCsv(rows, columns, decimal = ",") {
  const separator = decimal === "," ? ";" : ",";
  const lines = [columns.map((c) => cell(c.header, decimal, separator)).join(separator)];
  for (const row of rows) {
    lines.push(columns.map((c) => cell(c.value(row), decimal, separator)).join(separator));
  }
  return lines.join("\r\n") + "\r\n";
}
