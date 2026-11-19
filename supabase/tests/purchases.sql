-- Tests for suppliers, batch costs and margins. Always rolls back.
--   npx supabase db query --linked -f supabase/tests/purchases.sql

do $$
declare
  a uuid := gen_random_uuid();   -- owner
  b uuid := gen_random_uuid();   -- staff
  p1 uuid;
  p2 uuid;
  sup uuid;
  r jsonb;
  b1 uuid;
  b2 uuid;
  b3 uuid;
  s1 uuid := gen_random_uuid();
  i1 uuid;
  rep record;
  base_p record;
  msg text;
  n integer;
  checks integer := 0;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (a, 'zz-owner@example.invalid', '{"username":"zz-owner","full_name":"Owner Zed"}'),
         (b, 'zz-staff@example.invalid', '{"username":"zz-staff","full_name":"Staff Zed"}');
  update public.profiles set role = 'owner' where id = a;
  update public.profiles set role = 'staff' where id = b;

  -- ---- suppliers: everyone reads, only the owner writes
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  execute 'set local role authenticated';
  insert into public.suppliers (name, phone) values ('Zed Pharma', '0555') returning id into sup;
  begin
    insert into public.suppliers (name) values (' zed PHARMA ');
    raise exception 'expected failure';
  exception when others then
    assert sqlstate = '23505', format('unique name, case-insensitive: %s', sqlstate);
  end;
  checks := checks + 2;

  insert into public.products (name, barcode, price_ppa, price_ht) values ('Zed M1', 'ZZ-M1', 100, 60) returning id into p1;
  insert into public.products (name, barcode, price_ppa) values ('Zed M2', 'ZZ-M2', 50) returning id into p2;

  -- ---- a delivery with cost and supplier; another without cost
  r := public.adjust_stock(p1, 10, 'purchase', current_date + 90, null, null, 'L1', 40, sup);
  b1 := (r ->> 'batch_id')::uuid;
  r := public.adjust_stock(p1, 10, 'purchase', current_date + 90, null, null, 'L2', 55);
  b2 := (r ->> 'batch_id')::uuid;
  r := public.adjust_stock(p2, 10, 'purchase', current_date + 90);
  b3 := (r ->> 'batch_id')::uuid;
  assert (select supplier_id from public.batches where id = b1) = sup, 'supplier saved on the batch';
  assert (select unit_cost from public.batch_costs where batch_id = b1) = 40, 'cost saved';
  assert not exists (select 1 from public.batch_costs where batch_id = b3), 'no cost, no row';
  checks := checks + 3;

  -- create_product: the first batch costs the purchase price
  perform public.create_product('Zed M3', 'ZZ-M3', null, 25, 80, 5, null, 4, current_date + 90);
  assert (select c.unit_cost from public.batch_costs c join public.batches bb on bb.id = c.batch_id
          join public.products pp on pp.id = bb.product_id where pp.barcode = 'ZZ-M3') = 25,
    'first batch of a new product costs its purchase price';
  checks := checks + 1;

  -- topping up a batch does not change its cost
  perform public.adjust_stock(p1, 5, 'purchase', null, null, b1, null, 999, null);
  assert (select unit_cost from public.batch_costs where batch_id = b1) = 40, 'top-up keeps the cost';
  checks := checks + 1;

  begin
    perform public.adjust_stock(p1, 1, 'purchase', current_date + 90, null, null, null, -1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'invalid_amount', format('got: %s', msg);
  end;
  begin
    perform public.adjust_stock(p1, 1, 'purchase', current_date + 90, null, null, null, 1, gen_random_uuid());
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'supplier_not_found', format('got: %s', msg);
  end;
  checks := checks + 2;

  -- ---- sale lines copy the batch cost (4 from batch 1 at 40, 3 from batch 3 without cost)
  select * into base_p from public.profit_summary(now() - interval '1 day');
  perform public.create_sale(jsonb_build_array(
    jsonb_build_object('product_id', p1, 'batch_id', b1, 'quantity', 4),
    jsonb_build_object('product_id', p2, 'quantity', 3)), s1);
  select id into i1 from public.sale_items where sale_id = s1 and product_id = p1;
  assert (select unit_cost from public.sale_item_costs where sale_item_id = i1) = 40, 'cost copied to the line';
  assert (select count(*) from public.sale_item_costs
          where sale_item_id in (select id from public.sale_items where sale_id = s1)) = 1,
    'a line without a known cost has no cost row';
  checks := checks + 2;

  -- the cost on the line survives a later change of the batch cost
  execute 'reset role';
  update public.batch_costs set unit_cost = 70 where batch_id = b1;
  execute 'set local role authenticated';
  assert (select unit_cost from public.sale_item_costs where sale_item_id = i1) = 40, 'old sale keeps its cost';
  checks := checks + 1;

  -- ---- profit: 4 x (100 - 40) = 240 on the known line; 1 line without cost
  select * into rep from public.profit_summary(now() - interval '1 day');
  assert rep.revenue - base_p.revenue = 400, 'revenue of known lines';
  assert rep.cost - base_p.cost = 160, 'cost of known lines';
  assert rep.margin - base_p.margin = 240, 'margin';
  assert rep.lines_without_cost - base_p.lines_without_cost = 1, 'line without cost reported apart';
  checks := checks + 4;

  -- a return lowers revenue, cost and margin
  perform public.return_sale(s1, jsonb_build_array(
    jsonb_build_object('sale_item_id', i1, 'quantity', 1, 'restock', true)));
  select * into rep from public.profit_summary(now() - interval '1 day');
  assert rep.margin - base_p.margin = 180, 'margin after returning one box';
  checks := checks + 1;

  -- ---- reports for the owner
  select * into rep from public.purchases_summary(now() - interval '1 day');
  assert rep.deliveries >= 4, 'deliveries counted';
  assert (select unit_cost from public.purchase_log where id = b2) = 55, 'owner sees costs in the log';
  assert (select supplier_name from public.purchase_log where id = b1) = 'Zed Pharma', 'supplier in the log';
  checks := checks + 3;

  -- ---- staff: can receive stock with a supplier, cannot see or write any cost
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  execute 'set local role authenticated';
  perform public.adjust_stock(p2, 5, 'purchase', current_date + 90, null, null, null, 12, sup);
  assert (select count(*) from public.batches where supplier_id = sup and product_id = p2) = 1,
    'staff can receive stock with a supplier';
  select count(*) into n from public.batch_costs;
  assert n = 0, 'staff cannot read batch costs';
  select count(*) into n from public.sale_item_costs;
  assert n = 0, 'staff cannot read sale costs';
  assert (select unit_cost from public.purchase_log where product_id = p2 and quantity = 5) is null,
    'cost hidden in the log';
  begin
    perform * from public.profit_summary(now());
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'forbidden', format('profit: %s', msg);
  end;
  begin
    perform * from public.purchases_summary(now());
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'forbidden', format('purchases: %s', msg);
  end;
  begin
    insert into public.suppliers (name) values ('Staff supplier');
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%row-level security%' or msg like '%permission denied%', format('suppliers: %s', msg);
  end;
  begin
    insert into public.batch_costs (batch_id, unit_cost) values (b3, 1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%row-level security%' or msg like '%permission denied%', format('costs: %s', msg);
  end;
  checks := checks + 7;

  -- ---- visitors
  execute 'reset role';
  execute 'set local role anon';
  begin
    perform 1 from public.suppliers;
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%permission denied%', format('anon: %s', msg);
  end;
  checks := checks + 1;

  execute 'reset role';
  raise exception 'TESTS_PASSED % checks (rolled back, nothing was kept)', checks;
end $$;
