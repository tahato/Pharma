-- Tests for the inventory count. Always rolls back.
--   npx supabase db query --linked -f supabase/tests/inventory.sql

do $$
declare
  a uuid := gen_random_uuid();   -- owner
  b uuid := gen_random_uuid();   -- staff
  p1 uuid;
  p2 uuid;
  r jsonb;
  b1 uuid;
  b2 uuid;
  b3 uuid;
  c1 uuid;
  c2 uuid;
  n integer;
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

  insert into public.products (name, barcode, price_ppa) values ('Zed I1', 'ZZ-I1', 100) returning id into p1;
  insert into public.products (name, barcode, price_ppa) values ('Zed I2', 'ZZ-I2', 50) returning id into p2;
  r := public.adjust_stock(p1, 10, 'purchase', current_date + 90);  b1 := (r ->> 'batch_id')::uuid;
  r := public.adjust_stock(p1, 6, 'purchase', current_date - 5);    b2 := (r ->> 'batch_id')::uuid;  -- expired
  r := public.adjust_stock(p2, 8, 'purchase', current_date + 90);   b3 := (r ->> 'batch_id')::uuid;

  -- a count that may be left open by a real user must not break the test
  update public.stock_counts set status = 'cancelled' where status = 'open';

  -- ---- staff start and fill a count
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  execute 'set local role authenticated';
  c1 := public.start_count('Shelf A');
  assert (select status from public.stock_counts where id = c1) = 'open', 'count is open';
  assert (select seller_name from public.stock_counts where id = c1) = 'Staff Zed', 'who started it';
  begin
    perform public.start_count();
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'count_already_open', format('got: %s', msg);
  end;
  checks := checks + 3;

  perform public.set_count_line(c1, b1, 8);     -- 2 missing
  perform public.set_count_line(c1, b2, 6);     -- expired batch, no difference
  perform public.set_count_line(c1, b3, 11);    -- 3 found
  assert (select count(*) from public.stock_count_lines where count_id = c1) = 3, 'three lines';
  assert (select difference from public.stock_count_lines where batch_id = b1) = -2, 'difference shown';
  assert (select is_expired from public.stock_count_lines where batch_id = b2), 'expired batches can be counted';
  checks := checks + 3;

  -- counting changes nothing in stock yet
  assert (select quantity from public.batches where id = b1) = 10, 'stock untouched while counting';

  -- recounting a batch replaces the line
  perform public.set_count_line(c1, b1, 9);
  assert (select count(*) from public.stock_count_lines where count_id = c1) = 3, 'recount replaces the line';
  assert (select counted_qty from public.stock_count_lines where batch_id = b1) = 9, 'new counted quantity';
  checks := checks + 3;

  begin
    perform public.set_count_line(c1, b1, -1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'invalid_quantity', format('got: %s', msg);
  end;
  begin
    perform public.set_count_line(c1, gen_random_uuid(), 1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'batch_not_found', format('got: %s', msg);
  end;
  checks := checks + 2;

  -- ---- staff cannot apply; no direct writes
  begin
    perform public.apply_count(c1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'forbidden', format('got: %s', msg);
  end;
  begin
    insert into public.stock_count_items (count_id, batch_id, product_id, expected_qty, counted_qty)
    values (c1, b3, p2, 1, 1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%row-level security%' or msg like '%permission denied%', format('direct: %s', msg);
  end;
  checks := checks + 2;

  -- a sale happens while counting: 1 box of b1 sold (10 -> 9)
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  execute 'set local role authenticated';
  perform public.create_sale(jsonb_build_array(
    jsonb_build_object('product_id', p1, 'batch_id', b1, 'quantity', 1)), gen_random_uuid());
  assert (select quantity from public.batches where id = b1) = 9, 'sold meanwhile';

  -- ---- the owner applies: b1 expected 10 counted 9 -> diff -1 on top of 9 = 8
  n := public.apply_count(c1);
  assert n = 2, format('two batches corrected, got %s', n);
  assert (select quantity from public.batches where id = b1) = 8, 'sales made while counting are kept';
  assert (select quantity from public.batches where id = b3) = 11, 'found boxes added';
  assert (select quantity from public.batches where id = b2) = 6, 'no difference, no change';
  assert (select count(*) from public.stock_movements where reason = 'inventory' and note = 'inventory'
          and batch_id in (b1, b2, b3)) = 2, 'one movement per correction';
  assert (select delta from public.stock_movements where reason = 'inventory' and batch_id = b3) = 3, 'movement delta';
  assert (select status from public.stock_counts where id = c1) = 'applied', 'count applied';
  assert (select closed_by_name from public.stock_counts where id = c1) = 'Owner Zed', 'who applied it';
  checks := checks + 7;

  begin
    perform public.apply_count(c1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'count_not_open', format('got: %s', msg);
  end;
  begin
    perform public.set_count_line(c1, b1, 1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'count_not_open', format('got: %s', msg);
  end;
  checks := checks + 2;

  -- ---- a conflict applies nothing: counted 0 of a batch that was expected 8 but now holds 2
  c2 := public.start_count();
  perform public.set_count_line(c2, b3, 0);             -- expected 11, counted 0 -> diff -11
  perform public.adjust_stock(p2, -9, 'adjustment', null, null, b3);   -- 11 -> 2
  begin
    perform public.apply_count(c2);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'count_conflict', format('got: %s', msg);
  end;
  assert (select status from public.stock_counts where id = c2) = 'open', 'count stays open after a conflict';
  assert (select quantity from public.batches where id = b3) = 2, 'nothing applied';
  checks := checks + 3;

  -- ---- cancelling: the starter or the owner; the count is then closed
  perform public.cancel_count(c2);
  assert (select status from public.stock_counts where id = c2) = 'cancelled', 'cancelled';
  assert (select quantity from public.batches where id = b3) = 2, 'cancelling changes no stock';
  begin
    perform public.cancel_count(c2);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'count_not_open', format('got: %s', msg);
  end;
  checks := checks + 3;

  -- another staff member cannot cancel someone else's count
  c2 := public.start_count();
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  execute 'set local role authenticated';
  begin
    perform public.cancel_count(c2);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'forbidden', format('got: %s', msg);
  end;
  checks := checks + 1;

  -- ---- visitors
  execute 'reset role';
  execute 'set local role anon';
  begin
    perform public.start_count();
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%permission denied%', format('anon: %s', msg);
  end;
  checks := checks + 1;

  execute 'reset role';
  raise exception 'TESTS_PASSED % checks (rolled back, nothing was kept)', checks;
end $$;
