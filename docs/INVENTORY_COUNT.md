# Inventory count

Context file for the inventory count feature (added 2026-11-19). Read this before changing it.

## Why
After a physical count, the only way to fix stock was `adjust_stock` one product at a time, with no trace that it was a count. The count is a session where batches are counted on the shelf, differences are reviewed, and the owner applies them in one go. Every correction is a stock movement with the reason `inventory`.

## How staff use it
1. Settings -> **Inventaire** -> "Démarrer un inventaire". Only ONE count can be open at a time.
2. Search or scan a product (a lot code works too: it opens that product). A sheet lists the product's batches (code, expiry, expected quantity). Type the counted quantity per batch; leave a batch empty to skip it. Expired batches are listed and can be counted.
3. The screen lists every counted batch with its difference (+ found, - missing). Tap a line to recount.
4. **Owner**: "Appliquer l'inventaire" (confirmation shows how many batches will be corrected). **Staff**: can count and cancel their own count; the owner applies.
5. "Annuler l'inventaire" abandons the count; stock never changes. The starter or the owner can cancel.

Not counted = not touched: a partial count (one shelf) is fine.

## Rules (database)
- Tables `stock_counts` (status `open | applied | cancelled`, one open at a time via a unique partial index) and `stock_count_items` (one row per count + batch: `expected_qty`, `counted_qty`). View `stock_count_lines` (adds product name, batch code, expiry, `difference`). Written ONLY by functions; read by everyone signed in.
- `start_count(p_note)`: errors `count_already_open`.
- `set_count_line(p_count_id, p_batch_id, p_counted_qty)`: upsert. `expected_qty` is the batch quantity AT THE TIME OF COUNTING; recounting reads it again. Errors `count_not_open`, `invalid_quantity`, `batch_not_found`. Counting never changes stock.
- `apply_count(p_count_id)`: OWNER ONLY (`forbidden` otherwise). For each line it adds `counted - expected` to the batch's CURRENT quantity, so sales made while counting are kept (sold 1 meanwhile: expected 10, counted 9, now 9 -> 8). Writes a `stock_movements` row (reason `inventory`, note `inventory`, the owner's name). Returns the number of batches corrected. If a batch cannot take the difference (would go below 0) NOTHING is applied and it raises `count_conflict` (detail = batch code): recount that batch. A second apply raises `count_not_open`.
- `cancel_count(p_count_id)`: the starter or the owner.
- A new batch cannot be created by a count: boxes that are not in the app must first be received with "Ajouter" so they get a code, an expiry date and a cost.

## Files
- `supabase/migrations/20261114100000_initial_schema.sql` (section "Inventory count" + enum value `inventory`), test `supabase/tests/inventory.sql` (30 checks).
- `services/inventory.js`, `app/inventory.jsx`, `components/CountSheet.jsx`; entry row in `app/settings.jsx`; movement label `reasonInventory` in `app/medicins.jsx`.
- Error keys: `errCountOpen`, `errCountClosed`, `errCountConflict(For)`.

## Not done
- No value of the differences (units only), no export of a count, no detail screen for a past count (only a summary: lines and differences).
- No blocking of sales during a count (not needed, see the apply rule above).
