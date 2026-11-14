-- Tests for batch codes, targeted sales/removals and seller tracking.
-- Always rolls back.
--   npx supabase db query --linked -f supabase/tests/batches.sql

do $$
declare
  a uuid := gen_random_uuid();   -- owner
  b uuid := gen_random_uuid();   -- staff
  p1 uuid;
  p2 uuid;
  r jsonb;
  b1 uuid;  c1 text;
  b2 uuid;  c2 text;
  b3 uuid;
  sale uuid := gen_random_uuid();
  msg text;
  checks integer := 0;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (a, 'zz-owner@example.invalid', '{"username":"zz-owner","full_name":"Owner Zed"}'),
         (b, 'zz-staff@example.invalid', '{"username":"zz-staff","full_name":"Staff Zed"}');
  -- independent of real accounts: a is the owner, b is staff
  update public.profiles set role = 'owner' where id = a;
  update public.profiles set role = 'staff' where id = b;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  execute 'set local role authenticated';

  insert into public.products (name, barcode, price_ppa) values ('Zed P1', 'ZZ-P1', 100) returning id into p1;
  insert into public.products (name, barcode, price_ppa) values ('Zed P2', 'ZZ-P2', 50) returning id into p2;

  -- ---- two deliveries with the SAME expiry are two batches, each with a code
  r := public.adjust_stock(p1, 10, 'purchase', current_date + 60, null, null, 'LOT-A');
  b1 := (r ->> 'batch_id')::uuid;  c1 := r ->> 'code';
  r := public.adjust_stock(p1, 6, 'purchase', current_date + 60, null, null, 'LOT-B');
  b2 := (r ->> 'batch_id')::uuid;  c2 := r ->> 'code';
  assert b1 <> b2 and c1 <> c2, 'two batches, two codes';
  assert c1 ~ '^L[2-9A-HJKMNP-Z]{8}$', format('code format: %s', c1);
  assert (select lot_number from public.batches where id = b1) = 'LOT-A', 'lot number stored';
  assert (select initial_quantity from public.batches where id = b1) = 10, 'initial quantity stored';
  checks := checks + 4;

  -- a later batch for the same product
  r := public.adjust_stock(p1, 20, 'purchase', current_date + 300);
  b3 := (r ->> 'batch_id')::uuid;

  -- ---- lookup by code goes through the view
  assert (select product_id from public.batch_stock where code = c1) = p1, 'scan resolves the product';
  assert (select quantity from public.batch_stock where code = c2) = 6, 'scan resolves the batch';
  checks := checks + 2;

  -- ---- top up an existing batch (reprint case)
  perform public.adjust_stock(p1, 4, 'purchase', null, null, b2);
  assert (select quantity from public.batches where id = b2) = 10, 'top-up goes into the chosen batch';
  assert (select count(*) from public.batches where product_id = p1) = 3, 'top-up creates no batch';
  checks := checks + 2;

  -- ---- remove from a chosen batch only
  perform public.adjust_stock(p1, -3, 'adjustment', null, null, b3);
  assert (select quantity from public.batches where id = b3) = 17, 'removed from the chosen batch';
  assert (select quantity from public.batches where id = b1) = 10, 'other batches untouched';
  begin
    perform public.adjust_stock(p1, -50, 'adjustment', null, null, b1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'batch_insufficient', format('got: %s', msg);
  end;
  begin
    perform public.adjust_stock(p2, -1, 'adjustment', null, null, b1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'batch_not_found', format('wrong product: %s', msg);
  end;
  checks := checks + 4;

  -- ---- sale from a chosen (not the earliest) batch
  perform public.create_sale(
    jsonb_build_array(jsonb_build_object('product_id', p1, 'quantity', 5, 'batch_id', b3)), sale);
  assert (select quantity from public.batches where id = b3) = 12, 'sale took the chosen batch';
  assert (select quantity from public.batches where id = b1) = 10, 'earliest batch not touched';
  assert (select batch_id from public.sale_items where sale_id = sale) = b3, 'sale item points to the batch';
  assert (select total from public.sales where id = sale) = 500, 'price from the server';
  checks := checks + 4;

  -- ---- sale without a batch still takes the earliest expiry first
  perform public.create_sale(jsonb_build_array(jsonb_build_object('product_id', p1, 'quantity', 3)));
  assert (select quantity from public.batches where id = b1) + (select quantity from public.batches where id = b2) = 17,
    'earliest expiry first (the two earliest batches share 20, minus 3)';
  checks := checks + 1;

  -- ---- sale errors
  begin
    perform public.create_sale(
      jsonb_build_array(jsonb_build_object('product_id', p1, 'quantity', 99, 'batch_id', b3)));
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'batch_insufficient', format('got: %s', msg);
  end;
  begin
    perform public.create_sale(
      jsonb_build_array(jsonb_build_object('product_id', p2, 'quantity', 1, 'batch_id', b3)));
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'batch_wrong_product', format('got: %s', msg);
  end;
  begin
    perform public.create_sale(
      jsonb_build_array(jsonb_build_object('product_id', p1, 'quantity', 1, 'batch_id', gen_random_uuid())));
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'batch_not_found', format('got: %s', msg);
  end;
  checks := checks + 3;

  -- ---- an expired batch cannot be sold or topped up, but can be written off
  execute 'reset role';
  insert into public.batches (product_id, quantity, initial_quantity, expiry_date)
  values (p2, 5, 5, current_date - 2) returning id into b1;
  execute 'set local role authenticated';
  begin
    perform public.create_sale(
      jsonb_build_array(jsonb_build_object('product_id', p2, 'quantity', 1, 'batch_id', b1)));
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'batch_expired', format('got: %s', msg);
  end;
  begin
    perform public.adjust_stock(p2, 1, 'purchase', null, null, b1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'batch_expired', format('got: %s', msg);
  end;
  perform public.adjust_stock(p2, -5, 'expired', null, null, b1);
  assert (select quantity from public.batches where id = b1) = 0, 'expired stock can be written off';
  checks := checks + 3;

  -- ---- seller tracking
  assert (select seller_name from public.sales where id = sale) = 'Owner Zed', 'sale keeps the seller';
  assert (select seller_name from public.stock_movements where sale_id = sale limit 1) = 'Owner Zed', 'movement keeps the seller';
  assert (select count(*) from public.stock_movement_log where product_id = p1 and batch_code = c1) >= 1, 'movement log shows the batch code';
  checks := checks + 3;

  -- staff sells; only the owner may read the split per seller
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  execute 'set local role authenticated';
  perform public.create_sale(jsonb_build_array(jsonb_build_object('product_id', p1, 'quantity', 2)));
  begin
    perform * from public.sales_by_seller(now() - interval '1 day');
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'forbidden', format('staff: %s', msg);
  end;
  checks := checks + 1;

  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  execute 'set local role authenticated';
  assert (select sales_count from public.sales_by_seller(now() - interval '1 day') where seller_name = 'Staff Zed') = 1, 'staff row';
  assert (select total from public.sales_by_seller(now() - interval '1 day') where seller_name = 'Owner Zed') >= 500, 'owner row';
  checks := checks + 2;

  -- the name survives a deleted account
  execute 'reset role';
  delete from auth.users where id = b;
  assert (select seller_name from public.sales where seller_name = 'Staff Zed' limit 1) = 'Staff Zed', 'name kept after account deletion';
  assert (select created_by from public.sales where seller_name = 'Staff Zed' limit 1) is null, 'link cleared';
  checks := checks + 2;

  -- visitors cannot read the new views
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
  begin
    perform 1 from public.batch_stock;
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%permission denied%', format('anon: %s', msg);
  end;
  checks := checks + 1;

  execute 'reset role';
  raise exception 'TESTS_PASSED % checks (rolled back, nothing was kept)', checks;
end $$;
