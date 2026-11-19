# Pharma: project context

Mobile pharmacy management app (stock + point of sale). Expo / React Native, French-first UI (English available). The UI (blue-teal design, see `DESIGN.md`) now runs on the **real Supabase backend**: sign-in, stock, sales, history and dashboard all read and write the database. Not yet tested on a device with a real account (see Current state).

## Stack
- Expo ~54, React Native 0.81, React 19, `expo-router` ~6 (file-based routing, typed routes, React Compiler enabled)
- `react-i18next` + `i18next` (default `fr`, resources in `tools/fr.json`, `tools/en.json`)
- `expo-camera` (barcode scanning), `expo-image`, `expo-image-picker` + `expo-file-system/legacy` (product photos: camera or gallery), `@expo/vector-icons` (MaterialCommunityIcons everywhere)
- Styling: plain `StyleSheet` with tokens from `constants/theme.ts`. No NativeWind, so do not use `className`. Light mode only (`userInterfaceStyle: "light"`).
- Path alias `@/*` -> project root (`tsconfig.json`). Screens and components are `.jsx`; the tabs layout and theme are `.ts(x)`.
- Keyboard: `react-native-keyboard-controller` 1.18.5 with a patch (`patches/`, applied by `patch-package` in `postinstall`). Needs a native rebuild (not Expo Go).
- Backend: Supabase project `ljpbqmngwvsjitlfhljr` (client in `lib/supabase.js`, env vars in `.env`, template in `.env.example`), TanStack Query (`lib/queryClient.js`, provider in `app/_layout.jsx`). Migrations live in `supabase/` (CLI is a devDependency: `npx supabase ...`). Data access goes through `services/*` (screens never call Supabase directly); auth through `lib/auth.jsx`.

## Commands
```bash
npm install
npx expo start          # then a / i / w, or scan with Expo Go
npx expo lint           # must stay clean
npx tsc --noEmit        # must stay clean
npm test                # Jest (jest-expo): stock helpers, error mapping, translations
```
Database tests (rollback SQL, run after any schema change): `npx supabase db query --linked -f supabase/tests/<file>.sql` for `stock_logic`, `app_support`, `product_admin`, `team_settings`, `usernames`, `batches`, `returns`, `closing`, `purchases`, `inventory`, `reports`; each must print `TESTS_PASSED`. Security/performance check: `npx supabase db advisors --linked` (the only expected warnings are the 13 `SECURITY DEFINER` functions the app must call as a signed-in user; each checks the caller itself).

## Structure
| Path | Role |
|---|---|
| `app/_layout.jsx` | Providers (Query, Auth, Keyboard, Gesture) + route guard: `Stack.Protected` shows `(auth)` when signed out and the app when signed in |
| `app/(auth)/login.jsx`, `register.jsx` | Sign-in and registration (both render `components/Form` with `mode`). Both use a unique user name (no e-mail). Register: user name, password (8+), confirm |
| `app/(tabs)/_layout.tsx` | 4 bottom tabs: `index` (Accueil), `stock`, `vente`, `historique` |
| `app/(tabs)/index.jsx` | Dashboard from `services/dashboard.js`: today's sales, low-stock and expiring counters (tap -> filtered Stock), watch list, avatar -> settings |
| `app/(tabs)/stock.jsx` | Infinite list of `product_stock` (server-side search, filters `?filter=low\|expiring`), barcode scan, FAB -> `/addProducts` |
| `app/(tabs)/vente.jsx` | Cart (search, scan or type a code to add, swipe-to-remove, `Stepper`), confirmation sheet -> `create_sale` with one idempotent sale id per cart content. A product barcode adds a line (earliest expiry first); a lot code adds a line tied to that batch (key = product + batch), with a soft warning when an earlier batch exists; expired or empty batches are refused |
| `app/(tabs)/historique.jsx` | Sales by period (today / 7 days / month) with total and seller name; owner-only seller filter (`sales_by_seller`); row -> `/saleDetail` |
| `app/saleDetail.jsx` | One sale (`?id=`): "Sold by", lines grouped per product, total, returns list; "Retour client" / "Annuler la vente" open `components/ReturnSheet` -> `return_sale` |
| `app/medicins.jsx` | Product detail (`?id=`): stock, details, batches (each with its code and a print button), movement log (who did what); Ajouter / Déstocker open `StockAdjustSheet` -> `adjust_stock` (Ajouter takes an optional manufacturer lot number and offers to print the label; Déstocker can target one batch by chip, scan or typed code); pencil (owner only) -> edit |
| `app/labels.jsx` | Batch labels (`?batch=<id>&copies=<n>`): preview, number of copies, prints through the system print dialog (`expo-print`, HTML from `tools/labels.js`, Code 128 via `jsbarcode`) |
| `app/addProducts.jsx` | New product (validation, barcode scan, month/year expiry, photo camera/gallery) -> photo upload + `create_product`. Opened with `?id=` it edits the product (owner only: `update_product`, quantity/expiry hidden) and offers "Supprimer" (`archive_product`) |
| `app/settings.jsx` | Profile and role, language toggle (fr/en), Équipe (owner), expiry alert window (owner edits it in a sheet, staff read it), sign out |
| `app/closing.jsx` | Day closing (from Settings): today / yesterday till from `day_report` (sales and refunds by cash/card, expected cash); owner enters the counted cash and closes the day once (`close_day`), staff only read |
| `app/reports.jsx` | Owner only: net sales, margin, refunds, purchases, best sellers and losses by period; CSV of the sales (share sheet) and a printable PDF report; see `docs/REPORTS.md` |
| `app/inventory.jsx` | Inventory count (from Settings): start a count, search/scan a product and enter the counted quantity per batch (`CountSheet`), review differences, owner applies (`apply_count`); see `docs/INVENTORY_COUNT.md` |
| `app/suppliers.jsx` | Owner only: supplier list (name, phone); FAB and tap -> `SupplierSheet` (create, edit, delete) |
| `app/purchases.jsx` | Owner only: deliveries received by period (`purchase_log`) with supplier, cost per box and total spent (`purchases_summary`) |
| `app/team.jsx` | Owner only: team list; FAB creates an employee (`CreateStaffSheet`), tap a member for `MemberSheet` (reset password, owner/staff role, deactivate/reactivate) |
| `components/` | `KeyboardScrollView`, `ScreenHeader`, `Button` (has `loading`), `Card`, `Badge`, `Chip`, `TextField`, `SearchBar`, `Stepper`, `ProductRow`, `DetailField`, `EmptyState`, `LoadingState`, `ErrorState`, `BarcodeScanner`, `MonthYearPicker`, `StockAdjustSheet`, `BottomSheet` (generic keyboard-safe sheet), `CreateStaffSheet`, `MemberSheet`, `Form` (sign-in and register) |
| `services/` | `products.js`, `sales.js`, `closing.js`, `suppliers.js`, `purchases.js`, `inventory.js`, `reports.js`, `exportFile.js`, `dashboard.js`, `team.js`, `settings.js` (all Supabase calls), `receipt.js` (`printReceipt`, HTML from `tools/receipt.js`, 58 mm, system print dialog), `errors.js` (error -> translation key), `invalidate.js` (query invalidation after stock/sales changes) |
| `lib/` | `supabase.js` (client), `auth.jsx` (AuthProvider, `useAuth`: session, profile, `isOwner`), `queryClient.js`, `settings.js` (`useSettings()` -> `expiryDays`, default 30), `useDebounce.js` |
| `constants/theme.ts` | Design tokens: `colors`, `spacing`, `radius`, `font`, `hairline` |
| `tools/stock.js` | `stockStatus`, expiry helpers, `EXPIRY_ALERT_DAYS` (30), `formatDA`, `formatExpiry`, `localDateString` |
| `tools/batch.js`, `tools/labels.js` | Lot code helpers (`isLotCode`, `normalizeCode`); label HTML and Code 128 SVG (`buildLabelsHtml`, `LABEL_MM` = 50 x 30 mm) |
| `tools/i18next.js`, `fr.json`, `en.json` | i18n setup and translations |
| `supabase/` | `migrations/` (one `initial_schema` file: the complete final schema), `tests/` (rollback SQL tests), `functions/manage-staff` (Deno edge function), `config.toml` |

## Decisions
- **Sign-in by unique user name** (decided 2026-11-08): no e-mail in the UI. Supabase Auth still needs one, so `lib/username.js` maps a name to a private address `<name>@users.pharmacie.app` (never used for mail; "Confirm email" must stay OFF). `profiles.username` is unique, case-insensitive, 3-30 chars of `a-z 0-9 . _ -` (check `profiles_username_format`, unique index, cannot be edited by users). Display name = the name as typed. The rules exist in three places (`lib/username.js`, `manage-staff`, the migration): change them together. Test: `supabase/tests/usernames.sql` (7 checks).
- **Batch codes and labels** (decided 2026-11-09): the manufacturer barcode is the same on every box of a medicine, so each batch (one per delivery, even with the same expiry date) gets its own code `L` + 8 characters (`new_batch_code()`, no 0/O/1/I/L look-alikes). Labels are OPTIONAL: print them only where wanted. Scanning or typing a lot code picks that exact batch (sale or Déstocker); a product barcode keeps the earliest-expiry-first rule. Codes can always be typed by hand (scanner top field, Déstocker field, Vente search box). The boxes carry no GS1 DataMatrix, so nothing can be read from them automatically. Printing is a PDF/HTML through the system print dialog on a thermal label printer; direct Bluetooth/USB printing (TSPL/ESC-POS) is NOT done: it needs the printer model and a native library. Seller names (`seller_name`) are saved on sales and stock movements so they survive a deleted account.
- **Backend**: Supabase (Postgres) over Firebase, because stock, batches, expiry and sales are relational and need transactions and reports.
- **Open registration** (decided 2026-11, replaces the earlier plan to disable sign-ups): anyone can register from the app's register screen. The FIRST account ever created becomes the owner (trigger `handle_new_user`); every later one is an active employee with no approval step. The owner can still deactivate accounts, reset passwords and change roles in Équipe. Supabase must have "Allow new users to sign up" ON and, for instant activation, "Confirm email" OFF (the register screen also handles the confirmation case with a notice). Risk accepted by the owner: anyone with the app can create an account and see stock and sales; register the owner account BEFORE sharing the app, because the first registrant becomes owner.
- **Online-first**: every action goes through Supabase. Offline selling is deferred; see `docs/OFFLINE_SELLING.md` for the plan, conflict policy and what to prepare now (service layer, idempotent `create_sale` with a client-generated sale id).
- **One pharmacy** for now; add `pharmacy_id` to tables only if multi-pharmacy is ever needed.
- **Design**: blue-teal, light only, phone first (`DESIGN.md`). Android is edge-to-edge with the patched keyboard library (see Rules).

## Domain vocabulary (French UI terms)
- **Stock**: inventory. **Vente**: sale. **Déstocker**: remove stock. **Péremption**: expiry.
- **Prix HT**: purchase price excl. tax. **PPA**: public sale price. **Classe**: therapeutic/product class.
- Currency: **DA** (Algerian dinar). Every price on screen goes through `formatDA` and is ALWAYS shown with two decimals and a comma: "2 720,00 DA", "100,00 DA". Price inputs accept "," or "." (`parseDecimal`), use `keyboardType="decimal-pad"`, and show stored prices with `formatPriceInput` ("100,00"). Never format money by hand.
- A **product** is a kind of medicine; a **batch** is a delivery with its own quantity and expiry date. Product quantity = sum of its batches.

## Current state
- Everything is wired to Supabase: register, sign-in/out with a persisted session, stock list/search/filters, product creation (with photo), Ajouter/Déstocker, sales through `create_sale`, history, sale detail, dashboard counters.
- **Verified**: database functions and permissions (`supabase/tests/*.sql`), anonymous access refused, TypeScript, lint, Android bundle. **Not yet verified**: the app against the live database with a real signed-in account, photo upload, the keyboard fix and the barcode scanner on a device. Test these first.
- Needs the first account: register the owner from the app's register screen BEFORE sharing the app (the first account becomes the owner).
- Edit and delete (archive) product: done, owner only.
- Team management (create employees, reset passwords, change roles, deactivate) and the editable expiry window: done, owner only.
- Not done: password reset by e-mail (the sign-in screen tells users to ask the owner, who resets it in Équipe), per-product minimum is the only low-stock threshold, offline selling (deferred).

## Conventions
- Components are PascalCase function components (hooks require it; lint enforces).
- All user-facing text goes through `t('key')`; add keys to **both** `fr.json` and `en.json`. Plurals use `_one` / `_other` suffixes (e.g. `items`, `salesCount`).
- Colours, spacing, radii and font sizes come from `constants/theme.ts`; do not hard-code hex values in screens.
- One filled primary `Button` per screen; use `variant="secondary"` or `"danger"` otherwise. Touch targets at least 44px.
- Reuse the shared components before creating new ones. Screens get data only through `services/*` with TanStack Query (`useQuery`, `useInfiniteQuery`, `useMutation`); after a write call `invalidateStock` / `invalidateSales`. Show `LoadingState` / `ErrorState` / `EmptyState` for every list.
- Keep `expo lint` and `tsc --noEmit` clean before committing.

## App icon and splash
A tilted two-tone capsule (white and light blue) on the brand colour `#0E7C9B`, no plus sign. The files in `assets/images/` (`icon`, `android-icon-foreground/background/monochrome`, `splash-icon`, `favicon`) are generated by `python scripts/generate-icons.py` (needs Pillow); edit the script and rerun rather than editing the PNGs. `app.json` uses `#0E7C9B` for the adaptive-icon background and the splash background (light and dark). The `android/` folder is generated and git-ignored: after changing icons or splash, run `npx expo prebuild --platform android --clean` and rebuild, because `expo run:android` keeps the old generated resources.

## Docs
- `DESIGN.md`: visual language, tokens, screens.
- `docs/OFFLINE_SELLING.md`: deferred offline-selling plan.
- `docs/BATCH_LABELS.md`: batch codes and labels, how staff use them.
- `docs/INVENTORY_COUNT.md`: inventory count (sessions, apply rule, errors).
- `docs/REPORTS.md`: reports screen, losses, CSV/PDF export.
- `C:\workspace\Project_manager\docs\PM_KEYBOARD_CONTEXT.md`: why the keyboard setup looks the way it does (other project).

## Roadmap (Supabase backend)
0. Front-end cleanup: **done**
0b. Blue-teal redesign on mock data: **done**
1. Supabase project, `.env` (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_KEY` = publishable key), CLI + migrations: **done** (CLI logged in and linked to project `pharma`, eu-central-1, Postgres 17)
2. Schema: **done and live** on the project, as ONE migration `supabase/migrations/20261114100000_initial_schema.sql` (the database was rebuilt from it on 2026-11-14 and again on 2026-11-16 (returns folded in); every earlier migration was squashed into it): tables `profiles`, `products`, `batches`, `sales`, `sale_items`, `sale_returns`, `sale_return_items`, `stock_movements`, `app_settings`; views `product_stock`, `batch_stock`, `stock_movement_log`; RLS; functions `adjust_stock`, `create_sale` (earliest expiry first or a chosen batch, idempotent on sale id, prices from the server, expired batches never sold), `return_sale`, `create_product`, `update_product`, `archive_product`, `set_user_role`, `sales_summary`, `sales_by_seller`; public bucket `product-images`. Tested by the six files in `supabase/tests/` (115 checks), all roll back: `npx supabase db query --linked -f supabase/tests/<file>.sql` prints `TESTS_PASSED`.
3. Client, service layer, TanStack Query, loading/error states; mock data removed: **done**
4. Auth (sign-in and register, `AuthProvider`, route guard, sign out): **done**
5. Stock screens on real data (list, search, add, detail, image upload, Ajouter/Déstocker): **done** (edit and delete/archive included)
6. Sales: checkout via `create_sale`, barcode scan, sale detail: **done**
7. Dashboard on real data: **done** (counters and watch list; push notifications not planned)
8. Roles (owner/staff), team management, editable expiry window: **done**
9. Hardening and tests: **in progress** (done: advisor review and fix, sales totals fix, Jest tests for helpers/errors/translations/labels, 238 SQL checks; to do: a real-account try-out on a device; dashboard settings below). 10. optional offline; 11. EAS release
   - Supabase dashboard items to set by hand: minimum password length 8 (Authentication > Sign In / Providers > Email); consider shorter JWT expiry if instant deactivation matters; backups: the free plan has none, paid plans have daily backups, so decide before real data goes in.

## Database rules (Supabase)
- "Deleting" a product ARCHIVES it (`products.archived_at`, function `archive_product`): `product_stock`, search, scans, `create_sale` and `adjust_stock` ignore archived products, but sales and movements keep their history. A barcode is unique only among active products. `update_product` and `archive_product` are owner-only and raise `forbidden` for staff. Test: `supabase/tests/product_admin.sql` (20 checks).
- Stock and sales are written ONLY through `adjust_stock`, `create_sale` and `create_product` (`supabase.rpc`); the tables have no insert/update policies for sales, sale items or movements. The first account created becomes the owner (trigger `handle_new_user`); later ones are staff.
- Staff can create products, sell and adjust stock; only the owner edits prices, deletes products, corrects batches and changes roles (`set_user_role`).
- Error codes come back as the message of the Postgres error: `insufficient_stock` (detail = product name), `expiry_required`, `invalid_quantity`, `product_not_found`, `empty_sale`, `not_authenticated`, `forbidden`, `last_owner`.
- Change the schema only with a NEW migration file on top of `initial_schema` (`npx supabase migration new name`), then `npx supabase db push --linked`. Never edit an applied migration. To start over: squash into one file again and `npx supabase db reset --linked --yes` (wipes accounts and data; then register the owner). No Docker here: test against the linked project with the rollback test above.
- Qty in `product_stock` counts only non-expired batches; `expired_qty` is stock past its expiry date. `batches.quantity >= 0` is enforced; offline selling would need to relax this (see `docs/OFFLINE_SELLING.md`).

- Team: `profiles` also holds `username` (unique) and `active` (no e-mail column). Accounts are created, passwords reset and users (de)activated ONLY by the edge function `supabase/functions/manage-staff` (needs the service key, which exists only on the server; it first checks `is_owner()`). Deploy: `npx supabase functions deploy manage-staff --use-api --project-ref ljpbqmngwvsjitlfhljr`. Roles change through `set_user_role`. Deactivating bans the user (no new sessions); an already issued token can keep working until it expires (about 1 hour).
- `app_settings` is a single row (`expiry_alert_days`, 1 to 365): everyone reads, only the owner updates. The app reads it with `useSettings()` and passes `expiryDays` to the services; the constant `EXPIRY_ALERT_DAYS` is only the default.
- Totals (history header, dashboard today) come from `sales_summary(p_from)` so they stay right with any number of sales; the sales list loads only the latest 200 of a period (`SALES_LIST_LIMIT`).
- `handle_new_user` is a trigger function: EXECUTE is revoked from public/anon/authenticated so it is not an API endpoint. Create the very first account after any change to it and check that a profile appears (the test login cannot reproduce the auth service's own insert).
- Batches: `batches.code` (unique, generated), `lot_number` (manufacturer, optional), `initial_quantity`; no uniqueness on (product, expiry). `adjust_stock(p_product_id, p_delta, p_reason, p_expiry, p_note, p_batch_id, p_lot_number)` returns `{batch_id, code}`: adding creates a NEW batch (or tops up `p_batch_id`); removing takes `p_batch_id` only, or earliest expiry first. `create_sale` items accept an optional `batch_id` (errors `batch_not_found`, `batch_wrong_product`, `batch_expired`, `batch_insufficient`). Views: `batch_stock` (scan lookup), `stock_movement_log` (who did what). `sales_by_seller(p_from)` is owner only.
- Returns and cancellations (2026-11-16): a sale is never edited. `return_sale(p_sale_id, p_items [{sale_item_id, quantity, restock}], p_reason, p_note, p_return_id)` records a `sale_returns` row + `sale_return_items` (written ONLY by the function; idempotent on the return id), refunds at the price saved on the sale line, and with `restock` puts the units back in their original batch (movement reason `return`); without it (damaged) stock is unchanged. Reason is optional (null allowed): `cashier_error | customer_return | damaged | other`. Cancelling = returning every remaining line. Staff can only return sales of today (Africa/Algiers date); the owner any sale. `sales.returned_total` is kept up to date; `sales_summary` and `sales_by_seller` are NET of returns, by the date of the sale (a cancelled sale counts for nothing). Errors: `return_exceeds_sold`, `return_not_allowed`, `invalid_reason`, `empty_return`, `sale_not_found`, `sale_item_not_found`. Test: `supabase/tests/returns.sql`.
- Payment and closing (2026-11-16): `sales.payment_method` (`cash` | `card`, default cash), chosen in the checkout sheet and passed to `create_sale(p_items, p_sale_id, p_payment_method)`. The sale can be printed as a 58 mm receipt (offered after checkout and on the sale detail). `day_report(p_day)` gives the till of a day in Africa/Algiers time: sales counted on the day they were made, refunds on the day they were paid out, by the payment method of the original sale; expected cash = cash sales - cash refunds. `close_day(p_day, p_counted_cash, p_note)` is owner only, once per day, never a future day; it stores a snapshot in `day_closings` (written only by the function). Errors: `invalid_payment_method`, `day_already_closed`, `invalid_day`, `invalid_amount`. Test: `supabase/tests/closing.sql`. Not done: pharmacy name on the receipt (fixed word "Pharmacie"), blocking returns on a closed day.
- Suppliers, costs and margin (2026-11-19): `suppliers` (owner writes, all read). `adjust_stock(..., p_unit_cost, p_supplier_id)` saves the supplier on a NEW batch (`batches.supplier_id`) and its cost in `batch_costs` (OWNER-ONLY table: staff can receive stock with a cost but never read it); a top-up of an existing batch keeps its cost; `create_product` costs the first batch at the product's `price_ht`. `create_sale` copies the batch cost into `sale_item_costs` (owner only), so an old sale keeps its margin when costs change; lines without a known cost are reported apart. Views/functions: `purchase_log` (unit_cost is null for staff), `purchases_summary(p_from)` and `profit_summary(p_from)` (both owner only; profit is net of returns). Owner sees the cost/supplier on each batch, the margin on a sale and on the history header. Note: `products.price_ht` is still readable by staff (older decision). Errors: `supplier_not_found`, `invalid_amount`. Test: `supabase/tests/purchases.sql`. Not done: entering a whole supplier invoice with several products at once, supplier payments/credit.
- Inventory count (2026-11-19): a count is a session (`stock_counts`, `stock_count_items`, view `stock_count_lines`) written only by `start_count`, `set_count_line`, `apply_count` (owner only), `cancel_count`; one open at a time; applying adds (counted - expected) to the current batch quantity and logs `inventory` movements. Full rules in `docs/INVENTORY_COUNT.md`. Test: `supabase/tests/inventory.sql`.
- Reports (2026-11-19): owner-only functions `top_products`, `losses_report`, `returns_summary` (plus the existing `profit_summary`, `purchases_summary`, `sales_summary`); screen `app/reports.jsx`; sales CSV through `expo-sharing` (native module: rebuild) and a PDF through the print dialog. Details in `docs/REPORTS.md`. Test: `supabase/tests/reports.sql`. These three functions were applied to the live database directly AND added to `initial_schema` (no rebuild, data kept).
- Tests: `stock_logic` (27), `app_support` (15), `product_admin` (20), `team_settings` (14), `usernames` (7), `batches` (32), `returns` (26), `closing` (21), `purchases` (28), `inventory` (30), `reports` (18) = 238 checks. They create their own users and force roles inside the rolled-back run, so they pass even when real accounts exist.

## Rules
- Android is edge-to-edge, so the keyboard does not resize the window. Any screen with text fields must use `components/KeyboardScrollView` (never `ScrollView` or `KeyboardAvoidingView`); `KeyboardProvider` wraps the app in `app/_layout.jsx`. On full-screen forms without a header, put a fixed `View` of height `insets.top` above the scroll view so the content never scrolls under the status bar (see `components/Form.jsx`). Do not upgrade the keyboard library without regenerating the patch; reference: `C:\workspace\Project_manager\docs\PM_KEYBOARD_CONTEXT.md`.
- Safe areas: screens do NOT use `<SafeAreaView>`; they use `useSafeAreaInsets()`. The top inset is added by `ScreenHeader` (and by the fixed spacer in `Form`); the bottom tab bar handles its own bottom inset. Anything that can sit at the bottom of a screen without the tab bar (stack screens, fixed action bars, FABs, scroll content, every Modal sheet, the scanner) must add `insets.bottom`, because Android is edge-to-edge and the navigation bar would cover it.
- Never put the Supabase `service_role` key in the app or repo; only the anon key. Keep `.env` out of git.
- Stock changes must go through server-side functions (transactions), never client-side read-modify-write.
