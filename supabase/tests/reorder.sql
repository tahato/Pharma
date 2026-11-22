-- Tests for the reorder list. Always rolls back.
--   npx supabase db query --linked -f supabase/tests/reorder.sql

do $$
declare
  a uuid := gen_random_uuid();   -- owner
  b uuid := gen_random_uuid();   -- staff
  p_low uuid;
  p_busy uuid;
  p_ok uuid;
  p_zero uuid;
  sup1 uuid;
  sup2 uuid;
  r jsonb;
  bb uuid;
  row_ record;
  msg text;
  checks integer := 0;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (a, 'zz-owner@example.invalid', '{"username":"zz-owner","full_name":"Owner Zed"}'),
         (b, 'zz-staff@example.invalid', '{"username":"zz-staff","full_name":"Staff Zed"}');
  update public.profiles set role = 'owner' where id = a;
  update public.profiles set role = 'staff' where id = b;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  execute 'set local role authenticated';

  insert into public.suppliers (name) values ('Zed Alpha') returning id into sup1;
  insert into public.suppliers (name) values ('Zed Beta') returning id into sup2;

  -- low: min 10, stock 4, nothing sold -> target 20 -> order 16
  insert into public.products (name, barcode, price_ppa, min_stock) values ('Zed R-low', 'ZZ-RL', 100, 10) returning id into p_low;
  r := public.adjust_stock(p_low, 4, 'purchase', current_date + 90, null, null, null, 30, sup1);
  execute 'reset role';
  update public.batches set received_at = now() - interval '10 days' where id = (r ->> 'batch_id')::uuid;
  execute 'set local role authenticated';
  -- busy: min 5, stock 3, sold 40 in the last 30 days -> target 40 -> order 37
  insert into public.products (name, barcode, price_ppa, min_stock) values ('Zed R-busy', 'ZZ-RB', 100, 5) returning id into p_busy;
  perform public.adjust_stock(p_busy, 43, 'purchase', current_date + 90, null, null, null, 20, sup2);
  perform public.create_sale(jsonb_build_array(jsonb_build_object('product_id', p_busy, 'quantity', 40)), gen_random_uuid());
  -- fine: stock above the minimum -> not listed
  insert into public.products (name, barcode, price_ppa, min_stock) values ('Zed R-ok', 'ZZ-RO', 100, 5) returning id into p_ok;
  perform public.adjust_stock(p_ok, 50, 'purchase', current_date + 90);
  -- zero stock, no delivery ever, min 0 -> listed, at least 1, no supplier
  insert into public.products (name, barcode, price_ppa, min_stock) values ('Zed R-zero', 'ZZ-RZ', 100, 0) returning id into p_zero;

  -- ---- who is listed and how much is suggested
  select * into row_ from public.reorder_list() where product_id = p_low;
  assert row_.suggested_qty = 16, format('low suggestion: %s', row_.suggested_qty);
  assert row_.supplier_name = 'Zed Alpha' and row_.unit_cost = 30, 'supplier and cost of the latest delivery';
  select * into row_ from public.reorder_list() where product_id = p_busy;
  assert row_.sold_30d = 40, 'units sold in 30 days';
  assert row_.suggested_qty = 37, format('busy suggestion: %s', row_.suggested_qty);
  assert not exists (select 1 from public.reorder_list() where product_id = p_ok), 'products above the minimum are not listed';
  select * into row_ from public.reorder_list() where product_id = p_zero;
  assert row_.suggested_qty = 1 and row_.supplier_id is null, 'at least one, no supplier when unknown';
  checks := checks + 6;

  -- a return lowers the units sold: 2 of the 40 come back and go back on the shelf (stock 3 -> 5, still low)
  perform public.return_sale(
    (select sale_id from public.sale_items where product_id = p_busy),
    jsonb_build_array(jsonb_build_object(
      'sale_item_id', (select id from public.sale_items where product_id = p_busy),
      'quantity', 2, 'restock', true)));
  select * into row_ from public.reorder_list() where product_id = p_busy;
  assert row_.sold_30d = 38, 'sold units are net of returns';
  assert row_.qty = 5, 'restocked units count';
  assert row_.suggested_qty = 33, format('suggestion after the return: %s', row_.suggested_qty);
  checks := checks + 3;

  -- order: grouped by supplier name (Alpha before Beta), products without supplier last
  assert (select array_position(array_agg(product_id), p_low) < array_position(array_agg(product_id), p_busy)
          from public.reorder_list()), 'sorted by supplier';
  assert (select array_position(array_agg(product_id), p_zero) > array_position(array_agg(product_id), p_busy)
          from public.reorder_list()), 'no supplier last';
  checks := checks + 2;

  -- the supplier of the LATEST delivery that had one wins
  r := public.adjust_stock(p_low, 1, 'purchase', current_date + 90, null, null, null, 45, sup2);
  execute 'reset role';
  update public.batches set received_at = now() - interval '5 days' where id = (r ->> 'batch_id')::uuid;
  execute 'set local role authenticated';
  select * into row_ from public.reorder_list() where product_id = p_low;
  assert row_.supplier_name = 'Zed Beta' and row_.unit_cost = 45, 'latest supplier and cost';
  perform public.adjust_stock(p_low, 1, 'purchase', current_date + 90);  -- newer delivery without supplier
  select * into row_ from public.reorder_list() where product_id = p_low;
  assert row_.supplier_name = 'Zed Beta', 'a delivery without a supplier does not erase the last supplier';
  checks := checks + 2;

  -- ---- staff see the list but never the cost
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  execute 'set local role authenticated';
  select * into row_ from public.reorder_list() where product_id = p_low;
  assert row_.product_id is not null and row_.supplier_name = 'Zed Beta', 'staff can read the list';
  assert row_.unit_cost is null, 'staff never see the cost';
  checks := checks + 2;

  -- ---- visitors
  execute 'reset role';
  execute 'set local role anon';
  begin
    perform * from public.reorder_list();
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%permission denied%', format('anon: %s', msg);
  end;
  checks := checks + 1;

  execute 'reset role';
  raise exception 'TESTS_PASSED % checks (rolled back, nothing was kept)', checks;
end $$;
