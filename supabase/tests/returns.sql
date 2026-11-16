-- Tests for cancelling a sale and customer returns. Always rolls back.
--   npx supabase db query --linked -f supabase/tests/returns.sql

do $$
declare
  a uuid := gen_random_uuid();   -- owner
  b uuid := gen_random_uuid();   -- staff
  p1 uuid;
  p2 uuid;
  r jsonb;
  b1 uuid;
  b2 uuid;
  s1 uuid := gen_random_uuid();
  s2 uuid := gen_random_uuid();
  s3 uuid := gen_random_uuid();
  s4 uuid := gen_random_uuid();
  ret uuid := gen_random_uuid();
  i1 uuid;
  i2 uuid;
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

  insert into public.products (name, barcode, price_ppa) values ('Zed R1', 'ZZ-R1', 100) returning id into p1;
  insert into public.products (name, barcode, price_ppa) values ('Zed R2', 'ZZ-R2', 50) returning id into p2;
  r := public.adjust_stock(p1, 10, 'purchase', current_date + 60);
  b1 := (r ->> 'batch_id')::uuid;
  r := public.adjust_stock(p2, 10, 'purchase', current_date + 60);
  b2 := (r ->> 'batch_id')::uuid;

  -- sale 1: 4 x R1 (400) + 2 x R2 (100) = 500
  perform public.create_sale(jsonb_build_array(
    jsonb_build_object('product_id', p1, 'quantity', 4),
    jsonb_build_object('product_id', p2, 'quantity', 2)), s1);
  select id into i1 from public.sale_items where sale_id = s1 and product_id = p1;
  select id into i2 from public.sale_items where sale_id = s1 and product_id = p2;
  assert (select quantity from public.batches where id = b1) = 6, 'stock after sale';

  -- ---- partial return, back on the shelf
  perform public.return_sale(s1, jsonb_build_array(
    jsonb_build_object('sale_item_id', i1, 'quantity', 1, 'restock', true)), 'customer_return');
  assert (select quantity from public.batches where id = b1) = 7, 'restocked into the original batch';
  assert (select returned_total from public.sales where id = s1) = 100, 'returned total uses the sale price';
  assert (select count(*) from public.stock_movements
          where sale_id = s1 and reason = 'return' and delta = 1 and seller_name = 'Owner Zed') = 1,
    'return movement logged with the seller';
  checks := checks + 3;

  -- the price at the time of sale is refunded, not today's price
  update public.products set price_ppa = 999 where id = p1;
  ret := gen_random_uuid();
  perform public.return_sale(s1, jsonb_build_array(
    jsonb_build_object('sale_item_id', i1, 'quantity', 1, 'restock', true)), 'cashier_error', 'oops', ret);
  assert (select refund_total from public.sale_returns where id = ret) = 100, 'old price refunded';
  assert (select returned_total from public.sales where id = s1) = 200, 'returned total adds up';
  checks := checks + 2;

  -- ---- retry with the same return id changes nothing
  perform public.return_sale(s1, jsonb_build_array(
    jsonb_build_object('sale_item_id', i1, 'quantity', 1, 'restock', true)), 'cashier_error', 'oops', ret);
  assert (select returned_total from public.sales where id = s1) = 200, 'idempotent retry';
  assert (select quantity from public.batches where id = b1) = 8, 'retry restocks nothing more';
  checks := checks + 2;

  -- ---- cannot return more than was sold (4 sold, 2 back already)
  begin
    perform public.return_sale(s1, jsonb_build_array(
      jsonb_build_object('sale_item_id', i1, 'quantity', 3, 'restock', true)), 'other');
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'return_exceeds_sold', format('got: %s', msg);
  end;
  assert (select returned_total from public.sales where id = s1) = 200, 'failed return changes nothing';
  assert (select quantity from public.batches where id = b1) = 8, 'failed return restocks nothing';
  checks := checks + 3;

  -- ---- damaged units: refunded but not restocked, no movement
  perform public.return_sale(s1, jsonb_build_array(
    jsonb_build_object('sale_item_id', i2, 'quantity', 1, 'restock', false)), 'damaged');
  assert (select quantity from public.batches where id = b2) = 8, 'not restocked';
  assert (select returned_total from public.sales where id = s1) = 250, 'still refunded';
  assert (select count(*) from public.stock_movements where sale_id = s1 and reason = 'return') = 2,
    'no movement for a non restocked line';
  checks := checks + 3;

  -- ---- totals are net of returns
  assert (select total from public.sales_summary(now() - interval '1 day')) >= 250, 'net total';
  perform public.return_sale(s1, jsonb_build_array(
    jsonb_build_object('sale_item_id', i1, 'quantity', 2, 'restock', true),
    jsonb_build_object('sale_item_id', i2, 'quantity', 1, 'restock', true)), 'cashier_error');
  assert (select returned_total from public.sales where id = s1) = 500, 'full cancellation';
  assert (select quantity from public.batches where id = b1) = 10, 'stock back to the start';
  checks := checks + 3;

  -- ---- bad input
  begin
    perform public.return_sale(s1, jsonb_build_array(
      jsonb_build_object('sale_item_id', i1, 'quantity', 1)), 'nonsense');
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'invalid_reason', format('got: %s', msg);
  end;
  begin
    perform public.return_sale(s1, '[]'::jsonb, 'other');
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'empty_return', format('got: %s', msg);
  end;
  -- the reason is optional
  perform public.create_sale(jsonb_build_array(
    jsonb_build_object('product_id', p2, 'quantity', 1)), s4);
  ret := gen_random_uuid();
  perform public.return_sale(s4, jsonb_build_array(
    jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = s4),
                       'quantity', 1, 'restock', true)), null, null, ret);
  assert (select reason from public.sale_returns where id = ret) is null, 'no reason is fine';
  assert (select returned_total from public.sales where id = s4) = 50, 'refunded without a reason';
  checks := checks + 2;
  begin
    perform public.return_sale(gen_random_uuid(), jsonb_build_array(
      jsonb_build_object('sale_item_id', i1, 'quantity', 1)), 'other');
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'sale_not_found', format('got: %s', msg);
  end;
  checks := checks + 3;

  -- ---- staff: today's sale yes, an older sale no; direct writes never
  perform public.create_sale(jsonb_build_array(
    jsonb_build_object('product_id', p1, 'quantity', 2)), s2);
  perform public.create_sale(jsonb_build_array(
    jsonb_build_object('product_id', p1, 'quantity', 1)), s3);
  execute 'reset role';
  update public.sales set created_at = now() - interval '3 days' where id = s3;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  execute 'set local role authenticated';

  perform public.return_sale(s2, jsonb_build_array(
    jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = s2),
                       'quantity', 2, 'restock', true)), 'customer_return');
  assert (select returned_total from public.sales where id = s2) = (select total from public.sales where id = s2),
    'staff cancels a sale of today';
  begin
    perform public.return_sale(s3, jsonb_build_array(
      jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = s3),
                         'quantity', 1, 'restock', true)), 'customer_return');
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'return_not_allowed', format('got: %s', msg);
  end;
  begin
    insert into public.sale_returns (sale_id, reason) values (s2, 'other');
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%permission denied%' or msg like '%row-level security%',
      format('direct insert: %s', msg);
  end;
  checks := checks + 3;

  -- owner can return the old sale
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  execute 'set local role authenticated';
  perform public.return_sale(s3, jsonb_build_array(
    jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = s3),
                       'quantity', 1, 'restock', true)), 'customer_return');
  assert (select returned_total from public.sales where id = s3) = 999, 'owner returns an old sale';
  checks := checks + 1;

  -- visitors cannot call it
  execute 'reset role';
  execute 'set local role anon';
  begin
    perform public.return_sale(s1, '[]'::jsonb, 'other');
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%permission denied%', format('anon: %s', msg);
  end;
  checks := checks + 1;

  execute 'reset role';
  raise exception 'TESTS_PASSED % checks (rolled back, nothing was kept)', checks;
end $$;
