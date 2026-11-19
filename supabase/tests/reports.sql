-- Tests for the owner reports: best sellers, losses, returns summary.
-- Always rolls back.
--   npx supabase db query --linked -f supabase/tests/reports.sql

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
  s1 uuid := gen_random_uuid();
  s2 uuid := gen_random_uuid();
  i1 uuid;
  top_row record;
  base_l record;
  now_l record;
  base_r record;
  now_r record;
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

  insert into public.products (name, barcode, price_ppa) values ('Zed T1', 'ZZ-T1', 100) returning id into p1;
  insert into public.products (name, barcode, price_ppa) values ('Zed T2', 'ZZ-T2', 40) returning id into p2;
  r := public.adjust_stock(p1, 20, 'purchase', current_date + 90, null, null, null, 60);  b1 := (r ->> 'batch_id')::uuid;
  r := public.adjust_stock(p2, 20, 'purchase', current_date + 90);                        b2 := (r ->> 'batch_id')::uuid;
  r := public.adjust_stock(p1, 10, 'purchase', current_date + 90, null, null, null, 50);  b3 := (r ->> 'batch_id')::uuid;

  select * into base_l from public.losses_report(now() - interval '1 day') where kind = 'expired';
  select * into base_r from public.returns_summary(now() - interval '1 day');

  -- ---- best sellers: 5 x T1 (cost 60) and 2 x T2 (no cost); one T1 box returned
  perform public.create_sale(jsonb_build_array(
    jsonb_build_object('product_id', p1, 'batch_id', b1, 'quantity', 5),
    jsonb_build_object('product_id', p2, 'quantity', 2)), s1);
  select id into i1 from public.sale_items where sale_id = s1 and product_id = p1;
  perform public.return_sale(s1, jsonb_build_array(
    jsonb_build_object('sale_item_id', i1, 'quantity', 1, 'restock', true)));

  select * into top_row from public.top_products(now() - interval '1 day', 1000) where product_id = p1;
  assert top_row.units = 4, 'units are net of returns';
  assert top_row.revenue = 400, 'revenue is net of returns';
  assert top_row.margin = 160, 'margin = 4 x (100 - 60)';
  select * into top_row from public.top_products(now() - interval '1 day', 1000) where product_id = p2;
  assert top_row.units = 2 and top_row.margin = 0, 'a product without cost has no margin';
  assert (select count(*) from public.top_products(now() - interval '1 day', 1)) = 1, 'limit applies';
  checks := checks + 5;

  -- a fully returned line disappears from the list
  perform public.create_sale(jsonb_build_array(
    jsonb_build_object('product_id', p1, 'batch_id', b3, 'quantity', 2)), s2);
  perform public.return_sale(s2, jsonb_build_array(
    jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = s2),
                       'quantity', 2, 'restock', false)));
  select * into top_row from public.top_products(now() - interval '1 day', 1000) where product_id = p1;
  assert top_row.units = 4, 'a fully returned sale adds nothing';
  checks := checks + 1;

  -- ---- losses
  perform public.adjust_stock(p1, -3, 'expired', null, null, b1);
  perform public.adjust_stock(p2, -2, 'expired', null, null, b2);
  perform public.adjust_stock(p1, -1, 'adjustment', null, null, b3);
  select * into now_l from public.losses_report(now() - interval '1 day') where kind = 'expired';
  assert now_l.units - base_l.units = 5, 'expired units';
  assert now_l.cost_value - base_l.cost_value = 180, 'expired cost value (3 x 60, the T2 boxes have no cost)';
  assert now_l.lines_without_cost - base_l.lines_without_cost = 1, 'expired line without a cost';
  assert (select count(*) from public.losses_report(now() - interval '1 day')) = 4, 'always four rows';
  assert (select units from public.losses_report(now() - interval '1 day') where kind = 'damaged_return') >= 2,
    'returned boxes not restocked are losses';
  assert (select cost_value from public.losses_report(now() - interval '1 day') where kind = 'damaged_return') >= 100,
    'their cost (2 x 50)';
  checks := checks + 6;

  -- ---- returns summary
  select * into now_r from public.returns_summary(now() - interval '1 day');
  assert now_r.returns_count - base_r.returns_count = 2, 'two returns';
  assert now_r.refunded - base_r.refunded = 300, 'refunded: 100 + 200';
  checks := checks + 2;

  -- ---- staff and visitors
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  execute 'set local role authenticated';
  begin
    perform * from public.top_products(now());
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'forbidden', format('top: %s', msg);
  end;
  begin
    perform * from public.losses_report(now());
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'forbidden', format('losses: %s', msg);
  end;
  begin
    perform * from public.returns_summary(now());
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'forbidden', format('returns: %s', msg);
  end;
  checks := checks + 3;

  execute 'reset role';
  execute 'set local role anon';
  begin
    perform * from public.top_products(now());
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%permission denied%', format('anon: %s', msg);
  end;
  checks := checks + 1;

  execute 'reset role';
  raise exception 'TESTS_PASSED % checks (rolled back, nothing was kept)', checks;
end $$;
