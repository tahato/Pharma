-- Tests for the payment method and the end-of-day closing. Always rolls back.
--   npx supabase db query --linked -f supabase/tests/closing.sql

do $$
declare
  a uuid := gen_random_uuid();   -- owner
  b uuid := gen_random_uuid();   -- staff
  p1 uuid;
  s_cash uuid := gen_random_uuid();
  s_card uuid := gen_random_uuid();
  s_default uuid := gen_random_uuid();
  today date := (now() at time zone 'Africa/Algiers')::date;
  before_r record;
  after_r record;
  rep record;
  id1 uuid;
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

  insert into public.products (name, barcode, price_ppa) values ('Zed C1', 'ZZ-C1', 100) returning id into p1;
  perform public.adjust_stock(p1, 50, 'purchase', current_date + 60);

  select * into before_r from public.day_report(today);

  -- ---- payment method
  perform public.create_sale(jsonb_build_array(jsonb_build_object('product_id', p1, 'quantity', 3)), s_cash, 'cash');
  perform public.create_sale(jsonb_build_array(jsonb_build_object('product_id', p1, 'quantity', 2)), s_card, 'card');
  perform public.create_sale(jsonb_build_array(jsonb_build_object('product_id', p1, 'quantity', 1)), s_default);
  assert (select payment_method from public.sales where id = s_cash) = 'cash', 'cash stored';
  assert (select payment_method from public.sales where id = s_card) = 'card', 'card stored';
  assert (select payment_method from public.sales where id = s_default) = 'cash', 'cash is the default';
  begin
    perform public.create_sale(jsonb_build_array(jsonb_build_object('product_id', p1, 'quantity', 1)),
                               gen_random_uuid(), 'cheque');
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'invalid_payment_method', format('got: %s', msg);
  end;
  checks := checks + 4;

  -- ---- the report counts sales by method
  select * into after_r from public.day_report(today);
  assert after_r.sales_count - before_r.sales_count = 3, 'three sales';
  assert after_r.cash_sales - before_r.cash_sales = 400, 'cash sales (3 + 1 boxes)';
  assert after_r.card_sales - before_r.card_sales = 200, 'card sales';
  checks := checks + 3;

  -- ---- refunds leave the till by the method of the original sale
  perform public.return_sale(s_card, jsonb_build_array(
    jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = s_card),
                       'quantity', 1, 'restock', true)));
  perform public.return_sale(s_cash, jsonb_build_array(
    jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = s_cash),
                       'quantity', 1, 'restock', true)));
  select * into after_r from public.day_report(today);
  assert after_r.returns_count - before_r.returns_count = 2, 'two returns';
  assert after_r.cash_refunds - before_r.cash_refunds = 100, 'cash refund';
  assert after_r.card_refunds - before_r.card_refunds = 100, 'card refund';
  checks := checks + 3;

  -- ---- closing a past day (no sales on it)
  select * into rep from public.day_report(date '2000-01-01');
  assert rep.sales_count = 0 and rep.closing_id is null, 'an untouched day is empty and open';
  id1 := public.close_day(date '2000-01-01', 150, ' counted ');
  select * into rep from public.day_report(date '2000-01-01');
  assert rep.closing_id = id1 and rep.counted_cash = 150 and rep.expected_cash = 0, 'closing is shown by the report';
  assert (select seller_name from public.day_closings where id = id1) = 'Owner Zed', 'who closed it';
  assert (select note from public.day_closings where id = id1) = 'counted', 'note trimmed';
  checks := checks + 3;

  begin
    perform public.close_day(date '2000-01-01', 10);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'day_already_closed', format('got: %s', msg);
  end;
  begin
    perform public.close_day(today + 1, 10);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'invalid_day', format('got: %s', msg);
  end;
  begin
    perform public.close_day(date '2000-01-02', -5);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'invalid_amount', format('got: %s', msg);
  end;
  checks := checks + 3;

  -- the expected cash is a snapshot of cash sales - cash refunds
  id1 := public.close_day(date '2000-01-03', 0);
  assert (select expected_cash from public.day_closings where id = id1) = 0, 'expected cash snapshot';
  checks := checks + 1;

  -- ---- staff can read the report but not close a day; no direct writes
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true);
  execute 'set local role authenticated';
  select * into rep from public.day_report(date '2000-01-01');
  assert rep.counted_cash = 150, 'staff can read the closing';
  begin
    perform public.close_day(date '2000-01-04', 10);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg = 'forbidden', format('got: %s', msg);
  end;
  begin
    insert into public.day_closings (day, sales_count, cash_sales, card_sales, cash_refunds,
                                     card_refunds, expected_cash, counted_cash)
    values (date '2000-01-05', 0, 0, 0, 0, 0, 0, 0);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%permission denied%' or msg like '%row-level security%', format('direct insert: %s', msg);
  end;
  checks := checks + 3;

  -- ---- visitors
  execute 'reset role';
  execute 'set local role anon';
  begin
    perform public.day_report(today);
    raise exception 'expected failure';
  exception when others then
    get stacked diagnostics msg = message_text;
    assert msg like '%permission denied%', format('anon: %s', msg);
  end;
  checks := checks + 1;

  execute 'reset role';
  raise exception 'TESTS_PASSED % checks (rolled back, nothing was kept)', checks;
end $$;
