# Reports and export

Context file for the reports screen (added 2026-11-19). Owner only.

## What it shows (Settings -> Rapports, period: today / 7 days / month)
- **Net sales** (count and total), **margin**, **refunds** (count and amount), **purchases** (deliveries and what they cost).
- **Best sellers**: the 10 products with the most units sold, with revenue and margin.
- **Losses**: units and cost value for four kinds: `expired` (written off as expired), `adjustment` and `inventory` (negative corrections), `damaged_return` (returned boxes not put back in stock).
- **Export sales (CSV)**: every sale of the period (not only the latest 200), through the system share sheet.
- **Print report (PDF)**: A4 HTML through `expo-print`; choose "Save as PDF" in the print dialog.

## Rules
- Everything is net of returns, by the date of the SALE (same as `sales_summary`). Losses and refunds are by the date they happened.
- Costs come from the owner-only cost tables (`batch_costs`, `sale_item_costs`). Lines or boxes without a known cost are never valued: they are counted apart (`linesWithoutCost`) and shown as a note.
- Database functions (all owner only, `forbidden` for staff): `top_products(p_from, p_limit)`, `losses_report(p_from)` (always four rows), `returns_summary(p_from)`. They reuse `profit_summary`, `purchases_summary`, `sales_summary`. Test: `supabase/tests/reports.sql` (18 checks).
- CSV: separator and decimal sign follow the language (fr: `;` and `,`; en: `,` and `.`), UTF-8 with a BOM so spreadsheets read accents; text cells starting with `= + - @` are prefixed with `'` (no spreadsheet formula injection). Helper `tools/csv.js`.
- `expo-sharing` is a native module: rebuild the app after pulling (`npx expo run:android`).

## Files
`app/reports.jsx`, `services/reports.js` (`fetchReport`, `fetchSalesForExport`), `services/exportFile.js` (`shareCsv`), `tools/csv.js`, `tools/reportHtml.js`, `tools/period.js` (`periodStart`, shared by the services).

## Not done
Charts, custom date ranges, profit by product category, scheduled/e-mailed reports, export of purchases or losses lists.
