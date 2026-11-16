-- Cancel a sale or take back some of its items (customer return).
-- A sale is never edited: a return is a new record linked to it. A cancellation is
-- a return of every remaining line. Written ONLY through return_sale().

alter table public.sales
  add column returned_total numeric(12, 2) not null default 0
    check (returned_total >= 0 and returned_total <= total);

create table public.sale_returns (
  id           uuid primary key default gen_random_uuid(),
  sale_id      uuid not null references public.sales (id) on delete cascade,
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  seller_name  text,
  created_at   timestamptz not null default now(),
  reason       text not null
    check (reason in ('cashier_error', 'customer_return', 'damaged', 'other')),
  note         text,
  refund_total numeric(12, 2) not null default 0 check (refund_total >= 0)
);

-- restock = true: the units went back on the shelf (into their original batch).
-- restock = false: damaged, opened or expired boxes; stock is not changed.
create table public.sale_return_items (
  id           uuid primary key default gen_random_uuid(),
  return_id    uuid not null references public.sale_returns (id) on delete cascade,
  sale_item_id uuid not null references public.sale_items (id) on delete cascade,
  product_id   uuid not null references public.products (id) on delete restrict,
  batch_id     uuid not null references public.batches (id) on delete restrict,
  quantity     integer not null check (quantity > 0),
  unit_price   numeric(12, 2) not null check (unit_price >= 0),
  restock      boolean not null
);

create index sale_returns_sale on public.sale_returns (sale_id);
create index sale_return_items_return on public.sale_return_items (return_id);
create index sale_return_items_sale_item on public.sale_return_items (sale_item_id);

alter table public.sale_returns      enable row level security;
alter table public.sale_return_items enable row level security;
revoke all on public.sale_returns, public.sale_return_items from anon;
create policy sale_returns_select on public.sale_returns
  for select to authenticated using (true);
create policy sale_return_items_select on public.sale_return_items
  for select to authenticated using (true);

-- p_items: [{ sale_item_id, quantity, restock }]. Idempotent on p_return_id.
-- The refund uses the price saved on the sale line. Staff can only return sales
-- made today (pharmacy time); the owner can return any sale.
create function public.return_sale(
  p_sale_id   uuid,
  p_items     jsonb,
  p_reason    text,
  p_note      text default null,
  p_return_id uuid default gen_random_uuid()
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_sale    record;
  v_line    record;
  v_item    record;
  v_name    text;
  v_already integer;
  v_refund  numeric(12, 2) := 0;
  v_seller  text := public.current_seller_name();
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if exists (select 1 from public.sale_returns where id = p_return_id) then
    return p_return_id;
  end if;
  if p_reason is null
     or p_reason not in ('cashier_error', 'customer_return', 'damaged', 'other') then
    raise exception 'invalid_reason';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'empty_return';
  end if;

  select id, created_at into v_sale from public.sales where id = p_sale_id for update;
  if not found then
    raise exception 'sale_not_found';
  end if;
  if not public.is_owner()
     and (v_sale.created_at at time zone 'Africa/Algiers')::date
         <> (now() at time zone 'Africa/Algiers')::date then
    raise exception 'return_not_allowed' using errcode = '42501';
  end if;

  insert into public.sale_returns (id, sale_id, seller_name, reason, note)
  values (p_return_id, p_sale_id, v_seller, p_reason, nullif(btrim(p_note), ''));

  for v_line in
    select * from jsonb_to_recordset(p_items)
      as x(sale_item_id uuid, quantity integer, restock boolean)
  loop
    if v_line.quantity is null or v_line.quantity <= 0 then
      raise exception 'invalid_quantity';
    end if;
    select si.id, si.product_id, si.batch_id, si.quantity, si.unit_price into v_item
    from public.sale_items si
    where si.id = v_line.sale_item_id and si.sale_id = p_sale_id;
    if not found then
      raise exception 'sale_item_not_found';
    end if;

    select coalesce(sum(quantity), 0) into v_already
    from public.sale_return_items where sale_item_id = v_item.id;
    if v_already + v_line.quantity > v_item.quantity then
      select name into v_name from public.products where id = v_item.product_id;
      raise exception 'return_exceeds_sold' using detail = v_name;
    end if;

    insert into public.sale_return_items
      (return_id, sale_item_id, product_id, batch_id, quantity, unit_price, restock)
    values (p_return_id, v_item.id, v_item.product_id, v_item.batch_id,
            v_line.quantity, v_item.unit_price, coalesce(v_line.restock, true));

    if coalesce(v_line.restock, true) then
      update public.batches set quantity = quantity + v_line.quantity where id = v_item.batch_id;
      insert into public.stock_movements
        (product_id, batch_id, delta, reason, sale_id, note, seller_name)
      values (v_item.product_id, v_item.batch_id, v_line.quantity, 'return', p_sale_id,
              p_reason, v_seller);
    end if;
    v_refund := v_refund + v_line.quantity * v_item.unit_price;
  end loop;

  update public.sale_returns set refund_total = v_refund where id = p_return_id;
  update public.sales set returned_total = returned_total + v_refund where id = p_sale_id;
  return p_return_id;
end $$;

revoke all on function public.return_sale(uuid, jsonb, text, text, uuid) from public, anon;
grant execute on function public.return_sale(uuid, jsonb, text, text, uuid) to authenticated;

-- Totals are now net of returns, by the date of the SALE: a cancelled sale counts
-- for nothing, a partial return lowers its amount.
create or replace function public.sales_summary(p_from timestamptz)
returns table (sales_count bigint, total numeric)
language sql stable set search_path = '' as $$
  select count(*) filter (where s.returned_total < s.total),
         coalesce(sum(s.total - s.returned_total), 0)
  from public.sales s
  where s.created_at >= p_from
$$;

create or replace function public.sales_by_seller(p_from timestamptz)
returns table (seller_id uuid, seller_name text, sales_count bigint, total numeric)
language plpgsql stable set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select s.created_by, s.seller_name,
           count(*) filter (where s.returned_total < s.total),
           coalesce(sum(s.total - s.returned_total), 0)
    from public.sales s
    where s.created_at >= p_from
    group by s.created_by, s.seller_name
    order by 4 desc;
end $$;
