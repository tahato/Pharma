-- Tests for the saved order list (ordered / manual / ignored lines). Always rolls back.
--   npx supabase db query --linked -f supabase/tests/orders.sql

do $$
declare
  a uuid := gen_random_uuid();   -- owner
  b uuid := gen_random_uuid();   -- staff
  p1 uuid;
  p2 uuid;
  p3 uuid;
  sup uuid;
  m1 uuid;
  m2 uuid;
  i1 uuid;
  i2 uuid;
  row_ record;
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

  insert into public.suppliers (name) values ('Zed Orders') returning id into sup;
  -- three low products (min 10, stock 2)
  insert into public.products (name, barcode, price_ppa, min_stock) values ('Zed O1', 'ZZ-O1', 100, 10) returning id into p1;
  insert into public.products (name, barcode, price_ppa, min_stock) values ('Zed O2', 'ZZ-O2', 100, 10) returning id into p2;
  insert into public.products (name, barcode, price_ppa, min_stock) values ('Zed O3', 'ZZ-O3', 100, 10) returning id into p3;
  perform public.adjust_stock(p1, 2, 'purchase', current_date + 90);
  perform public.adjust_stock(p2, 2, 'purchase', current_date + 90);
  perform public.adjust_stock(p3, 2, 'purchase', current_date + 90);
  assert (select count(*) from public.reorder_list() where product_id in (p1, p2, p3)) = 3, 'three suggestions';
  checks := checks + 1;

  -- ---- manual items
  m1 := public.reorder_add_manual('  New Drug X ', 12, sup, 'ask the rep');
  select * into row_ from public.reorder_lines where id = m1;
  assert row_.name = 'New Drug X' and row_.is_manual and row_.status = 'to_order', 'manual line saved';
  assert row_.supplier_name = 'Zed Orders' and row_.created_by_name = 'Owner Zed', 'supplier and author';
  perform public.reorder_update_quantity(m1, 20);
  assert (select quantity from public.reorder_lines where id = m1) = 20, 'quantity edited';
  begin
    perform public.reorder_add_manual('  ', 1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'invalid_name', format('got: %s', msg);
  end;
  begin
    perform public.reorder_add_manual('X', 0);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'invalid_quantity', format('got: %s', msg);
  end;
  begin
    perform public.reorder_add_manual('X', 1, gen_random_uuid());
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'supplier_not_found', format('got: %s', msg);
  end;
  checks := checks + 5;

  -- tick and untick a manual item
  perform public.reorder_set_ordered(m1, null, null, null, true);
  select * into row_ from public.reorder_lines where id = m1;
  assert row_.status = 'ordered' and row_.ordered_at is not null and row_.ordered_by_name = 'Owner Zed', 'manual ticked';
  perform public.reorder_set_ordered(m1, null, null, null, false);
  select * into row_ from public.reorder_lines where id = m1;
  assert row_.status = 'to_order' and row_.ordered_at is null and row_.closed_at is null, 'manual unticked goes back to to_order';
  checks := checks + 2;

  -- ---- a suggested product ticked as ordered leaves the suggestions
  i1 := public.reorder_set_ordered(null, p1, 16, sup, true);
  select * into row_ from public.reorder_lines where id = i1;
  assert row_.status = 'ordered' and row_.quantity = 16 and row_.supplier_id = sup and not row_.is_manual, 'product line ordered';
  assert not exists (select 1 from public.reorder_list() where product_id = p1), 'ordered product no longer suggested';
  assert public.reorder_set_ordered(null, p1, 99, null, true) = i1, 'ticking twice is idempotent';
  assert (select quantity from public.reorder_lines where id = i1) = 16, 'second tick changes nothing';
  checks := checks + 4;

  -- unticking cancels the line and the suggestion comes back
  perform public.reorder_set_ordered(i1, null, null, null, false);
  assert (select status from public.reorder_lines where id = i1) = 'cancelled', 'unticked product line is cancelled';
  assert (select closed_at from public.reorder_lines where id = i1) is not null, 'and closed (kept in history)';
  assert exists (select 1 from public.reorder_list() where product_id = p1), 'suggestion is back';
  checks := checks + 3;

  -- ---- delete: ignoring a suggestion
  perform public.reorder_remove(null, p2);
  assert not exists (select 1 from public.reorder_list() where product_id = p2), 'ignored product is hidden';
  assert (select status from public.reorder_lines where product_id = p2 and closed_at is null) = 'dismissed', 'dismissed line is open';
  checks := checks + 2;

  -- delete: a manual item and an ordered line are cancelled and kept
  perform public.reorder_remove(m1);
  assert (select status from public.reorder_lines where id = m1) = 'cancelled', 'manual item deleted = cancelled';
  i2 := public.reorder_set_ordered(null, p3, 10, null, true);
  perform public.reorder_remove(i2);
  assert (select status from public.reorder_lines where id = i2) = 'cancelled', 'ordered line deleted = cancelled';
  assert exists (select 1 from public.reorder_list() where product_id = p3), 'its suggestion is back';
  begin
    perform public.reorder_remove(m1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'item_not_found', format('got: %s', msg);
  end;
  checks := checks + 4;

  -- ---- delivery: ordered -> received, ignored -> cleared
  i1 := public.reorder_set_ordered(null, p1, 16, sup, true);
  perform public.adjust_stock(p1, 20, 'purchase', current_date + 90);
  select * into row_ from public.reorder_lines where id = i1;
  assert row_.status = 'received' and row_.closed_at is not null and row_.closed_by_name = 'Owner Zed', 'delivery marks the line received';
  assert not exists (select 1 from public.reorder_lines where product_id = p1 and closed_at is null), 'no open line left';

  perform public.adjust_stock(p2, 20, 'purchase', current_date + 90);
  assert not exists (select 1 from public.reorder_lines where product_id = p2 and closed_at is null), 'delivery clears an ignored suggestion';
  assert (select status from public.reorder_lines where product_id = p2) = 'dismissed', 'and keeps it out of the received history';

  -- a stock removal does not count as a delivery
  i2 := public.reorder_set_ordered(null, p3, 10, null, true);
  perform public.adjust_stock(p3, -1, 'adjustment');
  assert (select status from public.reorder_lines where id = i2) = 'ordered', 'only purchases close an order';
  checks := checks + 5;

  -- ---- creating a product with the manual name marks the ordered manual item received
  m2 := public.reorder_add_manual('Brand New Drug', 5, null);
  perform public.reorder_set_ordered(m2, null, null, null, true);
  perform public.create_product('brand NEW drug ', 'ZZ-NEW', null, 10, 20, 5, null, 0, null);
  assert (select status from public.reorder_lines where id = m2) = 'received', 'matching new product closes the manual item';
  -- a manual item not ordered yet is left alone
  m1 := public.reorder_add_manual('Other Drug', 3, null);
  perform public.create_product('Other Drug', 'ZZ-OTH', null, 10, 20, 5, null, 0, null);
  assert (select status from public.reorder_lines where id = m1) = 'to_order', 'unordered manual item is untouched';
  checks := checks + 2;

  -- ---- staff can work the list; nobody writes the table directly
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  execute 'set local role authenticated';
  m2 := public.reorder_add_manual('Staff Drug', 2, sup);
  assert (select created_by_name from public.reorder_lines where id = m2) = 'Staff Zed', 'staff can add';
  perform public.reorder_set_ordered(m2, null, null, null, true);
  assert (select ordered_by_name from public.reorder_lines where id = m2) = 'Staff Zed', 'staff can tick; the line keeps who did it';
  begin
    insert into public.reorder_items (manual_name, quantity, status) values ('Direct', 1, 'to_order');
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%row-level security%' or msg like '%permission denied%', format('direct insert: %s', msg);
  end;
  update public.reorder_items set quantity = 99 where id = m2;
  get diagnostics n = row_count;
  assert n = 0, 'direct update changes nothing';
  checks := checks + 4;

  -- ---- visitors
  execute 'reset role';
  execute 'set local role anon';
  begin
    perform public.reorder_add_manual('X', 1);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%permission denied%', format('anon: %s', msg);
  end;
  checks := checks + 1;

  execute 'reset role';
  raise exception 'TESTS_PASSED % checks (rolled back, nothing was kept)', checks;
end $$;
