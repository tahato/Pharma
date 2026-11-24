-- Pharma: complete schema (tables, views, functions, security, photo bucket).
--
-- One file describing the final structure. Stock and sales only change through
-- the functions below (adjust_stock, create_sale, create_product), inside a
-- transaction. From now on, change the schema with a NEW migration file
-- (npx supabase migration new name); never edit an applied one.

create extension if not exists pg_trgm with schema extensions;

create type public.app_role as enum ('owner', 'staff');
create type public.movement_reason as enum ('purchase', 'sale', 'adjustment', 'expired', 'return', 'inventory');

-- ------------------------------------------------------------ small helpers

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- "L" + 8 characters, without the look-alikes 0 O 1 I L. Never starts like a
-- product barcode.
create function public.new_batch_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_code text;
begin
  loop
    v_code := 'L';
    for i in 1..8 loop
      v_code := v_code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.batches where code = v_code);
  end loop;
  return v_code;
end $$;
revoke all on function public.new_batch_code() from public, anon, authenticated;

-- ------------------------------------------------------------------- tables

-- Sign-in is by user name: Supabase Auth gets a private address derived from it
-- (<name>@users.pharmacie.app, see lib/username.js). username is lower case,
-- 3 to 30 characters of a-z 0-9 . _ -, unique. full_name is the name as typed.
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null constraint profiles_username_format
              check (username ~ '^[a-z0-9._-]{3,30}$'),
  full_name   text not null default '',
  role        public.app_role not null default 'staff',
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index profiles_username_key on public.profiles (username);

create table public.products (
  id          uuid primary key default gen_random_uuid(),
  barcode     text,
  name        text not null check (length(btrim(name)) > 0),
  classe      text,
  price_ht    numeric(12, 2) not null default 0 check (price_ht >= 0),
  price_ppa   numeric(12, 2) not null default 0 check (price_ppa >= 0),
  image_path  text,
  min_stock   integer not null default 5 check (min_stock >= 0),
  created_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  archived_at timestamptz
);
-- "Deleting" a product archives it. A barcode only has to be unique among
-- active products.
create unique index products_barcode_active on public.products (barcode)
  where archived_at is null;

-- Who supplies the stock. Managed by the owner; everyone can pick one when
-- receiving stock.
create table public.suppliers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) > 0),
  phone      text,
  created_at timestamptz not null default now()
);
create unique index suppliers_name_key on public.suppliers (lower(btrim(name)));

-- One batch per delivery. code is printed on optional labels and can be typed;
-- lot_number is the manufacturer's.
create table public.batches (
  id               uuid primary key default gen_random_uuid(),
  product_id       uuid not null references public.products (id) on delete cascade,
  quantity         integer not null check (quantity >= 0),
  expiry_date      date not null,
  received_at      timestamptz not null default now(),
  code             text not null default public.new_batch_code(),
  lot_number       text,
  initial_quantity integer not null default 0 check (initial_quantity >= 0),
  supplier_id      uuid references public.suppliers (id) on delete set null,
  constraint batches_code_key unique (code)
);

-- What one box of the batch cost. OWNER ONLY (staff cannot read it); written by
-- adjust_stock. A batch without a row has no known cost.
create table public.batch_costs (
  batch_id  uuid primary key references public.batches (id) on delete cascade,
  unit_cost numeric(12, 2) not null check (unit_cost >= 0)
);

-- seller_name keeps the seller's name even if the account is later deleted.
create table public.sales (
  id          uuid primary key default gen_random_uuid(),
  number      bigint generated always as identity,
  created_by  uuid references auth.users (id) on delete set null default auth.uid(),
  total       numeric(12, 2) not null default 0 check (total >= 0),
  created_at  timestamptz not null default now(),
  seller_name text,
  returned_total numeric(12, 2) not null default 0
    check (returned_total >= 0 and returned_total <= total),
  payment_method text not null default 'cash'
    check (payment_method in ('cash', 'card'))
);

create table public.sale_items (
  id          uuid primary key default gen_random_uuid(),
  sale_id     uuid not null references public.sales (id) on delete cascade,
  product_id  uuid not null references public.products (id) on delete restrict,
  batch_id    uuid not null references public.batches (id) on delete restrict,
  quantity    integer not null check (quantity > 0),
  unit_price  numeric(12, 2) not null check (unit_price >= 0)
);

-- The cost of the batch sold, copied when the sale is made, so the margin of an
-- old sale never changes. OWNER ONLY; written by create_sale.
create table public.sale_item_costs (
  sale_item_id uuid primary key references public.sale_items (id) on delete cascade,
  unit_cost    numeric(12, 2) not null check (unit_cost >= 0)
);

create table public.stock_movements (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.products (id) on delete restrict,
  batch_id    uuid references public.batches (id) on delete set null,
  delta       integer not null check (delta <> 0),
  reason      public.movement_reason not null,
  sale_id     uuid references public.sales (id) on delete set null,
  note        text,
  created_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  seller_name text
);

-- A sale is never edited: a return is a new record linked to it (a cancellation is
-- a return of every remaining line). Written ONLY through return_sale().
create table public.sale_returns (
  id           uuid primary key default gen_random_uuid(),
  sale_id      uuid not null references public.sales (id) on delete cascade,
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  seller_name  text,
  created_at   timestamptz not null default now(),
  reason       text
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

-- One row per closed day (end-of-day cash count). Written ONLY through close_day();
-- the figures are a snapshot taken when the owner closed the day.
create table public.day_closings (
  id            uuid primary key default gen_random_uuid(),
  day           date not null unique,
  sales_count   integer not null,
  cash_sales    numeric(12, 2) not null,
  card_sales    numeric(12, 2) not null,
  cash_refunds  numeric(12, 2) not null,
  card_refunds  numeric(12, 2) not null,
  expected_cash numeric(12, 2) not null,
  counted_cash  numeric(12, 2) not null check (counted_cash >= 0),
  note          text,
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  seller_name   text,
  created_at    timestamptz not null default now()
);

-- Inventory count: a session where batches are counted on the shelf. Nothing
-- changes in stock until the owner applies it. Written ONLY through the
-- start_count / set_count_line / apply_count / cancel_count functions.
create table public.stock_counts (
  id             uuid primary key default gen_random_uuid(),
  status         text not null default 'open'
    check (status in ('open', 'applied', 'cancelled')),
  note           text,
  created_by     uuid references auth.users (id) on delete set null default auth.uid(),
  seller_name    text,
  created_at     timestamptz not null default now(),
  closed_at      timestamptz,
  closed_by_name text
);
-- Only one count can be open at a time.
create unique index stock_counts_one_open on public.stock_counts ((true))
  where status = 'open';

-- expected_qty is the quantity in the app when the batch was counted; the
-- difference (counted - expected) is what gets applied.
create table public.stock_count_items (
  id          uuid primary key default gen_random_uuid(),
  count_id    uuid not null references public.stock_counts (id) on delete cascade,
  batch_id    uuid not null references public.batches (id) on delete cascade,
  product_id  uuid not null references public.products (id) on delete restrict,
  expected_qty integer not null check (expected_qty >= 0),
  counted_qty  integer not null check (counted_qty >= 0),
  counted_by_name text,
  updated_at  timestamptz not null default now(),
  constraint stock_count_items_unique unique (count_id, batch_id)
);

-- The saved order list. A row is a product to order (manual: a name not in the
-- app yet; product: a suggested line that was ticked as ordered, or ignored).
--   to_order  manual item not ordered yet
--   ordered   ordered, waiting for the delivery
--   received  the delivery arrived (closed by adjust_stock / create_product)
--   cancelled removed or unticked (closed)
--   dismissed a suggested product the user chose to ignore until it gets new stock
-- Open rows have closed_at null. Written ONLY by the reorder_* functions.
create table public.reorder_items (
  id              uuid primary key default gen_random_uuid(),
  product_id      uuid references public.products (id) on delete cascade,
  manual_name     text,
  quantity        integer not null check (quantity > 0),
  supplier_id     uuid references public.suppliers (id) on delete set null,
  status          text not null
    check (status in ('to_order', 'ordered', 'received', 'cancelled', 'dismissed')),
  note            text,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_by_name text,
  created_at      timestamptz not null default now(),
  ordered_at      timestamptz,
  ordered_by_name text,
  closed_at       timestamptz,
  closed_by_name  text,
  constraint reorder_items_target check (product_id is not null or manual_name is not null),
  constraint reorder_items_closed check (status not in ('received', 'cancelled') or closed_at is not null)
);
-- A product has at most one open line (ordered or ignored).
create unique index reorder_items_open_product on public.reorder_items (product_id)
  where closed_at is null and product_id is not null;
create index reorder_items_status on public.reorder_items (status, closed_at);

-- One row of settings the owner can change.
create table public.app_settings (
  id                 boolean primary key default true check (id),
  expiry_alert_days  integer not null default 30
                     check (expiry_alert_days between 1 and 365),
  updated_at         timestamptz not null default now()
);
insert into public.app_settings default values;

-- ------------------------------------------------------------------ indexes

create index products_name_trgm on public.products
  using gin (name extensions.gin_trgm_ops);
create index batches_product_expiry on public.batches (product_id, expiry_date);
create index sales_created_at on public.sales (created_at desc);
create index sale_items_sale on public.sale_items (sale_id);
create index stock_movements_product on public.stock_movements (product_id, created_at desc);
create index sale_returns_sale on public.sale_returns (sale_id);
create index sale_return_items_return on public.sale_return_items (return_id);
create index sale_return_items_sale_item on public.sale_return_items (sale_item_id);

-- ---------------------------------------------------- triggers and accounts

create trigger products_updated_at before update on public.products
  for each row execute function public.set_updated_at();
create trigger app_settings_updated_at before update on public.app_settings
  for each row execute function public.set_updated_at();

create function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'owner'
  )
$$;

-- The name shown on sales and movements.
create function public.current_seller_name() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim(full_name), ''), username)
  from public.profiles where id = (select auth.uid())
$$;
revoke all on function public.current_seller_name() from public, anon, authenticated;

-- Every new auth user gets a profile. The first account ever created becomes the
-- owner; later ones are active staff. The user name comes from the sign-up
-- metadata; accounts created without it (for example in the dashboard) use the
-- part of their e-mail before the "@". Only ever runs as a trigger.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uname text := lower(coalesce(
    nullif(new.raw_user_meta_data ->> 'username', ''),
    split_part(new.email, '@', 1)
  ));
begin
  insert into public.profiles (id, username, full_name, role)
  values (
    new.id,
    uname,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), uname),
    case when exists (select 1 from public.profiles where role = 'owner')
         then 'staff'::public.app_role else 'owner'::public.app_role end
  );
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- -------------------------------------------------------------------- views

-- qty = sellable stock (non-expired batches); expired_qty = stock past expiry;
-- is_low = sellable stock at or under the product's minimum;
-- earliest_expiry includes already-expired batches that still hold stock.
create view public.product_stock with (security_invoker = true) as
select
  p.id, p.barcode, p.name, p.classe, p.price_ht, p.price_ppa, p.image_path,
  p.min_stock, p.created_at,
  coalesce(sum(b.quantity) filter (where b.expiry_date >= current_date), 0)::int as qty,
  coalesce(sum(b.quantity) filter (where b.expiry_date <  current_date), 0)::int as expired_qty,
  min(b.expiry_date) filter (where b.quantity > 0 and b.expiry_date >= current_date) as next_expiry,
  coalesce(sum(b.quantity) filter (where b.expiry_date >= current_date), 0) <= p.min_stock as is_low,
  min(b.expiry_date) filter (where b.quantity > 0) as earliest_expiry
from public.products p
left join public.batches b on b.product_id = p.id
where p.archived_at is null
group by p.id;

-- One row per batch with its product: resolves a scanned or typed lot code.
create view public.batch_stock with (security_invoker = true) as
select
  b.id, b.code, b.product_id, b.quantity, b.initial_quantity, b.expiry_date,
  b.lot_number, b.received_at,
  p.name, p.barcode, p.price_ppa, p.image_path,
  (b.expiry_date < current_date) as is_expired
from public.batches b
join public.products p on p.id = b.product_id
where p.archived_at is null;

-- Who did what: every stock movement with its product, batch and author.
create view public.stock_movement_log with (security_invoker = true) as
select
  m.id, m.created_at, m.delta, m.reason, m.note, m.sale_id, m.seller_name,
  m.product_id, p.name as product_name,
  m.batch_id, b.code as batch_code
from public.stock_movements m
join public.products p on p.id = m.product_id
left join public.batches b on b.id = m.batch_id;

-- Deliveries received: one row per batch. unit_cost is null for staff (owner-only
-- table) and for batches without a known cost.
create view public.purchase_log with (security_invoker = true) as
select
  b.id, b.received_at, b.code, b.lot_number, b.initial_quantity as quantity,
  b.expiry_date, b.product_id, p.name as product_name,
  b.supplier_id, sp.name as supplier_name, c.unit_cost
from public.batches b
join public.products p on p.id = b.product_id
left join public.suppliers sp on sp.id = b.supplier_id
left join public.batch_costs c on c.batch_id = b.id;

-- The lines of a count with their product and batch.
create view public.stock_count_lines with (security_invoker = true) as
select
  i.id, i.count_id, i.batch_id, i.product_id, p.name as product_name,
  b.code, b.expiry_date, (b.expiry_date < current_date) as is_expired,
  i.expected_qty, i.counted_qty, i.counted_qty - i.expected_qty as difference,
  i.counted_by_name, i.updated_at
from public.stock_count_items i
join public.products p on p.id = i.product_id
join public.batches b on b.id = i.batch_id;

-- The saved order lines with their product (or manual name) and supplier.
create view public.reorder_lines with (security_invoker = true) as
select
  ri.id, ri.product_id, coalesce(p.name, ri.manual_name) as name,
  (ri.product_id is null) as is_manual, ri.quantity, ri.supplier_id,
  sp.name as supplier_name, ri.status, ri.note, ri.created_by_name, ri.created_at,
  ri.ordered_at, ri.ordered_by_name, ri.closed_at, ri.closed_by_name
from public.reorder_items ri
left join public.products p on p.id = ri.product_id
left join public.suppliers sp on sp.id = ri.supplier_id;

-- ----------------------------------------------------------------- security

alter table public.profiles        enable row level security;
alter table public.products        enable row level security;
alter table public.batches         enable row level security;
alter table public.sales           enable row level security;
alter table public.sale_items      enable row level security;
alter table public.stock_movements enable row level security;
alter table public.app_settings    enable row level security;
alter table public.sale_returns      enable row level security;
alter table public.sale_return_items enable row level security;
alter table public.day_closings      enable row level security;
alter table public.suppliers         enable row level security;
alter table public.batch_costs       enable row level security;
alter table public.sale_item_costs   enable row level security;
alter table public.stock_counts      enable row level security;
alter table public.stock_count_items enable row level security;
alter table public.reorder_items     enable row level security;

revoke all on public.profiles, public.products, public.batches, public.sales,
  public.sale_items, public.stock_movements, public.app_settings,
  public.product_stock, public.batch_stock, public.stock_movement_log,
  public.sale_returns, public.sale_return_items, public.day_closings,
  public.suppliers, public.batch_costs, public.sale_item_costs, public.purchase_log,
  public.stock_counts, public.stock_count_items, public.stock_count_lines,
  public.reorder_items, public.reorder_lines from anon;

-- Everyone signed in can read; writes are limited below or go through functions.
create policy profiles_select on public.profiles
  for select to authenticated using (true);
create policy products_select on public.products
  for select to authenticated using (true);
create policy batches_select on public.batches
  for select to authenticated using (true);
create policy sales_select on public.sales
  for select to authenticated using (true);
create policy sale_items_select on public.sale_items
  for select to authenticated using (true);
create policy stock_movements_select on public.stock_movements
  for select to authenticated using (true);
create policy app_settings_select on public.app_settings
  for select to authenticated using (true);
create policy day_closings_select on public.day_closings
  for select to authenticated using (true);
create policy suppliers_select on public.suppliers
  for select to authenticated using (true);
create policy reorder_items_select on public.reorder_items
  for select to authenticated using (true);
create policy stock_counts_select on public.stock_counts
  for select to authenticated using (true);
create policy stock_count_items_select on public.stock_count_items
  for select to authenticated using (true);
create policy suppliers_insert_owner on public.suppliers
  for insert to authenticated with check (public.is_owner());
create policy suppliers_update_owner on public.suppliers
  for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy suppliers_delete_owner on public.suppliers
  for delete to authenticated using (public.is_owner());
create policy batch_costs_select_owner on public.batch_costs
  for select to authenticated using (public.is_owner());
create policy sale_item_costs_select_owner on public.sale_item_costs
  for select to authenticated using (public.is_owner());
create policy sale_returns_select on public.sale_returns
  for select to authenticated using (true);
create policy sale_return_items_select on public.sale_return_items
  for select to authenticated using (true);

-- A user may rename themself but never change their own role, user name or status.
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

-- Staff can create products; only the owner edits prices or deletes.
create policy products_insert on public.products
  for insert to authenticated with check (true);
create policy products_update_owner on public.products
  for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy products_delete_owner on public.products
  for delete to authenticated using (public.is_owner());

-- Direct batch corrections are owner-only; normal changes use adjust_stock / create_sale.
create policy batches_update_owner on public.batches
  for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy batches_delete_owner on public.batches
  for delete to authenticated using (public.is_owner());

create policy app_settings_update_owner on public.app_settings
  for update to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- sales, sale_items, stock_movements have no insert/update/delete policies:
-- they are written only by the security definer functions below.

-- ---------------------------------------------------------------- functions

-- p_delta > 0 adds stock: a NEW batch (expiry required) or, with p_batch_id,
--   more units in that batch.
-- p_delta < 0 removes stock: from p_batch_id only, or earliest expiry first.
-- Returns {"batch_id", "code"} of the batch that received stock (null when removing).
create function public.adjust_stock(
  p_product_id uuid,
  p_delta      integer,
  p_reason     public.movement_reason default 'adjustment',
  p_expiry     date default null,
  p_note       text default null,
  p_batch_id   uuid default null,
  p_lot_number text default null,
  p_unit_cost  numeric default null,
  p_supplier_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_batch      record;
  v_batch_id   uuid;
  v_code       text;
  v_take       integer;
  v_remaining  integer;
  v_seller     text := public.current_seller_name();
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_delta is null or p_delta = 0 then
    raise exception 'invalid_quantity';
  end if;
  if p_unit_cost is not null and p_unit_cost < 0 then
    raise exception 'invalid_amount';
  end if;
  if p_supplier_id is not null
     and not exists (select 1 from public.suppliers where id = p_supplier_id) then
    raise exception 'supplier_not_found';
  end if;
  if not exists (
    select 1 from public.products where id = p_product_id and archived_at is null
  ) then
    raise exception 'product_not_found';
  end if;

  if p_delta > 0 then
    if p_batch_id is not null then
      select id, code, expiry_date into v_batch
      from public.batches where id = p_batch_id and product_id = p_product_id
      for update;
      if not found then
        raise exception 'batch_not_found';
      end if;
      if v_batch.expiry_date < current_date then
        raise exception 'batch_expired';
      end if;
      update public.batches
      set quantity = quantity + p_delta, initial_quantity = initial_quantity + p_delta
      where id = v_batch.id;
      v_batch_id := v_batch.id;
      v_code := v_batch.code;
    else
      if p_expiry is null then
        raise exception 'expiry_required';
      end if;
      insert into public.batches
        (product_id, quantity, initial_quantity, expiry_date, lot_number, supplier_id)
      values (p_product_id, p_delta, p_delta, p_expiry, nullif(btrim(p_lot_number), ''),
              p_supplier_id)
      returning id, code into v_batch_id, v_code;
      if p_unit_cost is not null then
        insert into public.batch_costs (batch_id, unit_cost) values (v_batch_id, p_unit_cost);
      end if;
    end if;

    insert into public.stock_movements (product_id, batch_id, delta, reason, note, seller_name)
    values (p_product_id, v_batch_id, p_delta, p_reason, p_note, v_seller);
    -- A delivery closes the product's open order line: ordered -> received; an
    -- ignored suggestion is simply cleared.
    if p_reason = 'purchase' then
      update public.reorder_items
      set status = case when status = 'ordered' then 'received' else status end,
          closed_at = now(), closed_by_name = v_seller
      where product_id = p_product_id and closed_at is null
        and status in ('ordered', 'dismissed');
    end if;
    return jsonb_build_object('batch_id', v_batch_id, 'code', v_code);
  end if;

  -- removing stock
  v_remaining := -p_delta;

  if p_batch_id is not null then
    select id, quantity into v_batch
    from public.batches where id = p_batch_id and product_id = p_product_id
    for update;
    if not found then
      raise exception 'batch_not_found';
    end if;
    if v_batch.quantity < v_remaining then
      raise exception 'batch_insufficient';
    end if;
    update public.batches set quantity = quantity - v_remaining where id = v_batch.id;
    insert into public.stock_movements (product_id, batch_id, delta, reason, note, seller_name)
    values (p_product_id, v_batch.id, p_delta, p_reason, p_note, v_seller);
    return null;
  end if;

  for v_batch in
    select id, quantity from public.batches
    where product_id = p_product_id and quantity > 0
    order by expiry_date, id
    for update
  loop
    v_take := least(v_batch.quantity, v_remaining);
    update public.batches set quantity = quantity - v_take where id = v_batch.id;
    insert into public.stock_movements (product_id, batch_id, delta, reason, note, seller_name)
    values (p_product_id, v_batch.id, -v_take, p_reason, p_note, v_seller);
    v_remaining := v_remaining - v_take;
    exit when v_remaining = 0;
  end loop;

  if v_remaining > 0 then
    raise exception 'insufficient_stock';
  end if;
  return null;
end $$;

create function public.create_product(
  p_name       text,
  p_barcode    text default null,
  p_classe     text default null,
  p_price_ht   numeric default 0,
  p_price_ppa  numeric default 0,
  p_min_stock  integer default 5,
  p_image_path text default null,
  p_qty        integer default 0,
  p_expiry     date default null,
  p_lot_number text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if coalesce(p_qty, 0) > 0 and p_expiry is null then
    raise exception 'expiry_required';
  end if;

  insert into public.products
    (name, barcode, classe, price_ht, price_ppa, min_stock, image_path)
  values
    (btrim(p_name), nullif(btrim(p_barcode), ''), nullif(btrim(p_classe), ''),
     coalesce(p_price_ht, 0), coalesce(p_price_ppa, 0), coalesce(p_min_stock, 5),
     nullif(p_image_path, ''))
  returning id into v_id;

  -- A manual order line with this name that was ordered: the product has arrived.
  update public.reorder_items
  set status = 'received', closed_at = now(), closed_by_name = public.current_seller_name()
  where product_id is null and closed_at is null and status = 'ordered'
    and lower(btrim(manual_name)) = lower(btrim(p_name));

  if coalesce(p_qty, 0) > 0 then
    perform public.adjust_stock(v_id, p_qty, 'purchase', p_expiry, null, null, p_lot_number,
                                nullif(coalesce(p_price_ht, 0), 0));
  end if;
  return v_id;
end $$;

-- p_items = [{"product_id": "...", "quantity": 2, "batch_id": "..."?}, ...]
-- With batch_id the units come from that batch only (it must belong to the
-- product, not be expired, and hold enough). Without it: earliest expiry first,
-- expired batches never sold. Prices always come from the products table.
-- p_sale_id makes a retry safe: the same id never creates a second sale.
create function public.create_sale(
  p_items   jsonb,
  p_sale_id uuid default gen_random_uuid(),
  p_payment_method text default 'cash'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_line       record;
  v_batch      record;
  v_name       text;
  v_price      numeric(12, 2);
  v_take       integer;
  v_remaining  integer;
  v_total      numeric(12, 2) := 0;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if exists (select 1 from public.sales where id = p_sale_id) then
    return p_sale_id;
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'empty_sale';
  end if;
  if p_payment_method is null or p_payment_method not in ('cash', 'card') then
    raise exception 'invalid_payment_method';
  end if;

  insert into public.sales (id, created_by, seller_name, total, payment_method)
  values (p_sale_id, auth.uid(), public.current_seller_name(), 0, p_payment_method);

  for v_line in
    select x.product_id, x.batch_id, sum(x.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as x(product_id uuid, batch_id uuid, quantity integer)
    group by x.product_id, x.batch_id
    order by x.product_id, x.batch_id nulls last
  loop
    if v_line.product_id is null or v_line.quantity is null or v_line.quantity <= 0 then
      raise exception 'invalid_quantity';
    end if;

    select name, price_ppa into v_name, v_price
    from public.products
    where id = v_line.product_id and archived_at is null;
    if not found then
      raise exception 'product_not_found';
    end if;

    if v_line.batch_id is not null then
      select id, product_id, quantity, expiry_date into v_batch
      from public.batches where id = v_line.batch_id
      for update;
      if not found then
        raise exception 'batch_not_found';
      end if;
      if v_batch.product_id <> v_line.product_id then
        raise exception 'batch_wrong_product';
      end if;
      if v_batch.expiry_date < current_date then
        raise exception 'batch_expired' using detail = v_name;
      end if;
      if v_batch.quantity < v_line.quantity then
        raise exception 'batch_insufficient' using detail = v_name;
      end if;
      update public.batches set quantity = quantity - v_line.quantity where id = v_batch.id;
      insert into public.sale_items (sale_id, product_id, batch_id, quantity, unit_price)
      values (p_sale_id, v_line.product_id, v_batch.id, v_line.quantity, v_price);
      insert into public.stock_movements (product_id, batch_id, delta, reason, sale_id, seller_name)
      values (v_line.product_id, v_batch.id, -v_line.quantity, 'sale', p_sale_id,
              public.current_seller_name());
      v_total := v_total + v_line.quantity * v_price;
    else
      v_remaining := v_line.quantity;
      for v_batch in
        select id, quantity from public.batches
        where product_id = v_line.product_id
          and quantity > 0 and expiry_date >= current_date
        order by expiry_date, id
        for update
      loop
        v_take := least(v_batch.quantity, v_remaining);
        update public.batches set quantity = quantity - v_take where id = v_batch.id;
        insert into public.sale_items (sale_id, product_id, batch_id, quantity, unit_price)
        values (p_sale_id, v_line.product_id, v_batch.id, v_take, v_price);
        insert into public.stock_movements (product_id, batch_id, delta, reason, sale_id, seller_name)
        values (v_line.product_id, v_batch.id, -v_take, 'sale', p_sale_id,
                public.current_seller_name());
        v_total := v_total + v_take * v_price;
        v_remaining := v_remaining - v_take;
        exit when v_remaining = 0;
      end loop;

      if v_remaining > 0 then
        raise exception 'insufficient_stock' using detail = v_name;
      end if;
    end if;
  end loop;

  insert into public.sale_item_costs (sale_item_id, unit_cost)
  select si.id, bc.unit_cost
  from public.sale_items si
  join public.batch_costs bc on bc.batch_id = si.batch_id
  where si.sale_id = p_sale_id;

  update public.sales set total = v_total where id = p_sale_id;
  return p_sale_id;
end $$;

-- Cancel a sale or take back some of its items (customer return).
-- p_items: [{ sale_item_id, quantity, restock }]. Idempotent on p_return_id.
-- The refund uses the price saved on the sale line. The reason is optional.
-- Staff can only return sales made today (pharmacy time); the owner any sale.
create function public.return_sale(
  p_sale_id   uuid,
  p_items     jsonb,
  p_reason    text default null,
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
  if p_reason is not null
     and p_reason not in ('cashier_error', 'customer_return', 'damaged', 'other') then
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

-- The till for one day (pharmacy time, Africa/Algiers). Sales are counted on the
-- day they were made; refunds on the day they were paid out, by the payment method
-- of the original sale. Expected cash = cash sales - cash refunds. Also returns the
-- closing of that day when the owner already made it.
create function public.day_report(p_day date)
returns table (
  sales_count bigint, cash_sales numeric, card_sales numeric,
  returns_count bigint, cash_refunds numeric, card_refunds numeric,
  closing_id uuid, counted_cash numeric, expected_cash numeric,
  closed_at timestamptz, closed_by_name text, note text
)
language sql stable set search_path = '' as $$
  with sl as (
    select s.payment_method, s.total from public.sales s
    where (s.created_at at time zone 'Africa/Algiers')::date = p_day
  ), rf as (
    select s.payment_method, r.refund_total
    from public.sale_returns r join public.sales s on s.id = r.sale_id
    where (r.created_at at time zone 'Africa/Algiers')::date = p_day
  )
  select
    (select count(*) from sl),
    coalesce((select sum(total) from sl where payment_method = 'cash'), 0),
    coalesce((select sum(total) from sl where payment_method = 'card'), 0),
    (select count(*) from rf),
    coalesce((select sum(refund_total) from rf where payment_method = 'cash'), 0),
    coalesce((select sum(refund_total) from rf where payment_method = 'card'), 0),
    c.id, c.counted_cash, c.expected_cash, c.created_at, c.seller_name, c.note
  from (select 1) x
  left join public.day_closings c on c.day = p_day
$$;

-- Owner only: close a day with the cash really counted in the till. A day can be
-- closed once, never a future day.
create function public.close_day(
  p_day          date,
  p_counted_cash numeric,
  p_note         text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_rep record;
  v_id  uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not public.is_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_day is null or p_day > (now() at time zone 'Africa/Algiers')::date then
    raise exception 'invalid_day';
  end if;
  if p_counted_cash is null or p_counted_cash < 0 then
    raise exception 'invalid_amount';
  end if;
  if exists (select 1 from public.day_closings where day = p_day) then
    raise exception 'day_already_closed';
  end if;

  select * into v_rep from public.day_report(p_day);
  insert into public.day_closings
    (day, sales_count, cash_sales, card_sales, cash_refunds, card_refunds,
     expected_cash, counted_cash, note, seller_name)
  values (p_day, v_rep.sales_count, v_rep.cash_sales, v_rep.card_sales,
          v_rep.cash_refunds, v_rep.card_refunds,
          v_rep.cash_sales - v_rep.cash_refunds, p_counted_cash,
          nullif(btrim(p_note), ''), public.current_seller_name())
  returning id into v_id;
  return v_id;
end $$;

-- Owner only: deliveries received since p_from and what they cost (deliveries
-- without a known cost count as 0).
create function public.purchases_summary(p_from timestamptz)
returns table (deliveries bigint, total_cost numeric)
language plpgsql stable set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select count(*), coalesce(sum(b.initial_quantity * c.unit_cost), 0)
    from public.batches b
    left join public.batch_costs c on c.batch_id = b.id
    where b.received_at >= p_from;
end $$;

-- Owner only: revenue, cost and margin of the sales since p_from, net of returns.
-- Only lines whose cost is known are counted; the others are reported apart.
create function public.profit_summary(p_from timestamptz)
returns table (revenue numeric, cost numeric, margin numeric, lines_without_cost bigint)
language plpgsql stable set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    with li as (
      select si.unit_price, c.unit_cost,
             si.quantity - coalesce(
               (select sum(ri.quantity) from public.sale_return_items ri
                where ri.sale_item_id = si.id), 0) as qty
      from public.sale_items si
      join public.sales s on s.id = si.sale_id
      left join public.sale_item_costs c on c.sale_item_id = si.id
      where s.created_at >= p_from
    )
    select coalesce(sum(li.unit_price * li.qty) filter (where li.unit_cost is not null), 0),
           coalesce(sum(li.unit_cost * li.qty) filter (where li.unit_cost is not null), 0),
           coalesce(sum((li.unit_price - li.unit_cost) * li.qty)
                    filter (where li.unit_cost is not null), 0),
           count(*) filter (where li.unit_cost is null and li.qty > 0)
    from li;
end $$;

-- Inventory count. Anyone can start the count (one open at a time) and count
-- batches; only the owner applies it. Applying adds (counted - expected) to each
-- batch, so sales made while counting are kept. Corrections are movements with
-- the reason 'inventory'. Returns the number of batches corrected.
create function public.start_count(p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if exists (select 1 from public.stock_counts where status = 'open') then
    raise exception 'count_already_open';
  end if;
  insert into public.stock_counts (note, seller_name)
  values (nullif(btrim(p_note), ''), public.current_seller_name())
  returning id into v_id;
  return v_id;
end $$;

-- Counts one batch (or recounts it: the expected quantity is read again).
create function public.set_count_line(
  p_count_id    uuid,
  p_batch_id    uuid,
  p_counted_qty integer
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_batch record;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_counted_qty is null or p_counted_qty < 0 then
    raise exception 'invalid_quantity';
  end if;
  if not exists (select 1 from public.stock_counts where id = p_count_id and status = 'open') then
    raise exception 'count_not_open';
  end if;
  select id, product_id, quantity into v_batch from public.batches where id = p_batch_id;
  if not found then
    raise exception 'batch_not_found';
  end if;
  insert into public.stock_count_items
    (count_id, batch_id, product_id, expected_qty, counted_qty, counted_by_name)
  values (p_count_id, v_batch.id, v_batch.product_id, v_batch.quantity, p_counted_qty,
          public.current_seller_name())
  on conflict (count_id, batch_id) do update
  set expected_qty = excluded.expected_qty,
      counted_qty = excluded.counted_qty,
      counted_by_name = excluded.counted_by_name,
      updated_at = now();
end $$;

-- Owner only. If a batch no longer holds enough to take the difference away
-- (it was sold meanwhile), nothing is applied: raises count_conflict.
create function public.apply_count(p_count_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_line      record;
  v_batch     record;
  v_diff      integer;
  v_corrected integer := 0;
  v_seller    text := public.current_seller_name();
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not public.is_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform 1 from public.stock_counts where id = p_count_id and status = 'open' for update;
  if not found then
    raise exception 'count_not_open';
  end if;

  for v_line in
    select * from public.stock_count_items where count_id = p_count_id order by batch_id
  loop
    v_diff := v_line.counted_qty - v_line.expected_qty;
    continue when v_diff = 0;
    select id, code, quantity into v_batch
    from public.batches where id = v_line.batch_id for update;
    if not found then
      continue;
    end if;
    if v_batch.quantity + v_diff < 0 then
      raise exception 'count_conflict' using detail = v_batch.code;
    end if;
    update public.batches set quantity = quantity + v_diff where id = v_batch.id;
    insert into public.stock_movements (product_id, batch_id, delta, reason, note, seller_name)
    values (v_line.product_id, v_batch.id, v_diff, 'inventory', 'inventory', v_seller);
    v_corrected := v_corrected + 1;
  end loop;

  update public.stock_counts
  set status = 'applied', closed_at = now(), closed_by_name = v_seller
  where id = p_count_id;
  return v_corrected;
end $$;

-- The person who started the count, or the owner, can abandon it.
create function public.cancel_count(p_count_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_count record;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select id, created_by into v_count
  from public.stock_counts where id = p_count_id and status = 'open' for update;
  if not found then
    raise exception 'count_not_open';
  end if;
  if not public.is_owner() and v_count.created_by is distinct from auth.uid() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.stock_counts
  set status = 'cancelled', closed_at = now(), closed_by_name = public.current_seller_name()
  where id = p_count_id;
end $$;

-- Reports (owner only). Sales figures are net of returns. Costs come from the
-- owner-only cost tables; lines without a known cost are reported apart.

-- Best sellers since p_from, by units sold (net of returns).
create function public.top_products(p_from timestamptz, p_limit integer default 10)
returns table (product_id uuid, product_name text, units bigint, revenue numeric, margin numeric)
language plpgsql stable set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    with li as (
      select si.product_id as pid, si.unit_price, c.unit_cost,
             si.quantity - coalesce(
               (select sum(ri.quantity) from public.sale_return_items ri
                where ri.sale_item_id = si.id), 0) as qty
      from public.sale_items si
      join public.sales s on s.id = si.sale_id
      left join public.sale_item_costs c on c.sale_item_id = si.id
      where s.created_at >= p_from
    )
    select p.id, p.name, sum(li.qty)::bigint, sum(li.unit_price * li.qty),
           coalesce(sum((li.unit_price - li.unit_cost) * li.qty)
                    filter (where li.unit_cost is not null), 0)
    from li
    join public.products p on p.id = li.pid
    where li.qty > 0
    group by p.id, p.name
    order by 3 desc, 4 desc
    limit greatest(coalesce(p_limit, 10), 1);
end $$;

-- Stock lost since p_from, always four rows: expired (written off as expired),
-- adjustment and inventory (negative corrections), damaged_return (returned boxes
-- not put back in stock). cost_value counts only units whose cost is known.
create function public.losses_report(p_from timestamptz)
returns table (kind text, units bigint, cost_value numeric, lines_without_cost bigint)
language plpgsql stable set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    with l as (
      select m.reason::text as k, -m.delta as u, c.unit_cost as uc
      from public.stock_movements m
      left join public.batch_costs c on c.batch_id = m.batch_id
      where m.created_at >= p_from and m.delta < 0
        and m.reason in ('expired', 'adjustment', 'inventory')
      union all
      select 'damaged_return', ri.quantity, c.unit_cost
      from public.sale_return_items ri
      join public.sale_returns r on r.id = ri.return_id
      left join public.batch_costs c on c.batch_id = ri.batch_id
      where r.created_at >= p_from and not ri.restock
    ), kinds(k) as (
      values ('expired'), ('adjustment'), ('inventory'), ('damaged_return')
    )
    select kinds.k, coalesce(sum(l.u), 0)::bigint,
           coalesce(sum(l.u * l.uc) filter (where l.uc is not null), 0),
           count(l.u) filter (where l.uc is null)
    from kinds
    left join l on l.k = kinds.k
    group by kinds.k
    order by array_position(
      array['expired', 'adjustment', 'inventory', 'damaged_return']::text[], kinds.k);
end $$;

-- Returns recorded since p_from and the money refunded.
create function public.returns_summary(p_from timestamptz)
returns table (returns_count bigint, refunded numeric)
language plpgsql stable set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select count(*), coalesce(sum(r.refund_total), 0)
    from public.sale_returns r
    where r.created_at >= p_from;
end $$;

-- Reorder list: the products whose sellable stock is at or below their minimum.
-- suggested_qty brings the stock back to the larger of twice the minimum and the
-- units sold in the last 30 days (net of returns), at least 1. The supplier and
-- cost are those of the latest delivery that had a supplier; unit_cost is null for
-- staff (owner-only table) and when unknown. Products with an open ordered or
-- ignored line are left out. Runs with the caller's rights.
create function public.reorder_list()
returns table (
  product_id uuid, product_name text, barcode text, qty integer, min_stock integer,
  sold_30d bigint, suggested_qty integer,
  supplier_id uuid, supplier_name text, unit_cost numeric
)
language sql stable set search_path = '' as $$
  with sold as (
    select si.product_id as pid,
           sum(si.quantity - coalesce(
             (select sum(ri.quantity) from public.sale_return_items ri
              where ri.sale_item_id = si.id), 0)) as units
    from public.sale_items si
    join public.sales s on s.id = si.sale_id
    where s.created_at >= now() - interval '30 days'
    group by si.product_id
  ), last_batch as (
    select distinct on (b.product_id) b.product_id as pid, b.supplier_id, c.unit_cost
    from public.batches b
    left join public.batch_costs c on c.batch_id = b.id
    order by b.product_id, (b.supplier_id is null), b.received_at desc
  )
  select ps.id, ps.name, ps.barcode, ps.qty, ps.min_stock,
         coalesce(sold.units, 0)::bigint,
         greatest(greatest(2 * ps.min_stock, coalesce(sold.units, 0)) - ps.qty, 1)::integer,
         lb.supplier_id, sp.name, lb.unit_cost
  from public.product_stock ps
  left join sold on sold.pid = ps.id
  left join last_batch lb on lb.pid = ps.id
  left join public.suppliers sp on sp.id = lb.supplier_id
  where ps.is_low
    and not exists (
      select 1 from public.reorder_items ri
      where ri.product_id = ps.id and ri.closed_at is null
        and ri.status in ('ordered', 'dismissed'))
  order by sp.name nulls last, ps.name
$$;

-- Order list writes (any signed-in user; the line keeps who did it).
-- A manual item: a product to order that is not in the app yet.
create function public.reorder_add_manual(
  p_name        text,
  p_quantity    integer,
  p_supplier_id uuid default null,
  p_note        text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_name is null or btrim(p_name) = '' then
    raise exception 'invalid_name';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'invalid_quantity';
  end if;
  if p_supplier_id is not null
     and not exists (select 1 from public.suppliers where id = p_supplier_id) then
    raise exception 'supplier_not_found';
  end if;
  insert into public.reorder_items
    (manual_name, quantity, supplier_id, status, note, created_by_name)
  values (btrim(p_name), p_quantity, p_supplier_id, 'to_order',
          nullif(btrim(p_note), ''), public.current_seller_name())
  returning id into v_id;
  return v_id;
end $$;

-- Tick (p_ordered true) or untick (false) a line.
--  * a suggested product (p_item_id null): ticking saves it as ordered with the given
--    quantity and supplier; it then leaves the suggestions until it is delivered.
--  * a saved line: ticking marks it ordered; unticking sends a manual item back to
--    to_order and cancels a product line (the suggestion comes back if still low).
create function public.reorder_set_ordered(
  p_item_id     uuid,
  p_product_id  uuid,
  p_quantity    integer,
  p_supplier_id uuid,
  p_ordered     boolean
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_item   record;
  v_id     uuid;
  v_seller text := public.current_seller_name();
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  if p_item_id is null then
    if not p_ordered then
      return null;
    end if;
    if p_product_id is null
       or not exists (select 1 from public.products where id = p_product_id and archived_at is null) then
      raise exception 'product_not_found';
    end if;
    if p_quantity is null or p_quantity <= 0 then
      raise exception 'invalid_quantity';
    end if;
    if p_supplier_id is not null
       and not exists (select 1 from public.suppliers where id = p_supplier_id) then
      raise exception 'supplier_not_found';
    end if;
    select id into v_id from public.reorder_items
    where product_id = p_product_id and closed_at is null and status = 'ordered';
    if found then
      return v_id;
    end if;
    update public.reorder_items set closed_at = now(), closed_by_name = v_seller
    where product_id = p_product_id and closed_at is null and status = 'dismissed';
    insert into public.reorder_items
      (product_id, quantity, supplier_id, status, created_by_name, ordered_at, ordered_by_name)
    values (p_product_id, p_quantity, p_supplier_id, 'ordered', v_seller, now(), v_seller)
    returning id into v_id;
    return v_id;
  end if;

  select * into v_item from public.reorder_items
  where id = p_item_id and closed_at is null and status in ('to_order', 'ordered')
  for update;
  if not found then
    raise exception 'item_not_found';
  end if;
  if p_ordered then
    if v_item.status = 'to_order' then
      update public.reorder_items
      set status = 'ordered', ordered_at = now(), ordered_by_name = v_seller
      where id = p_item_id;
    end if;
  elsif v_item.status = 'ordered' then
    if v_item.product_id is null then
      update public.reorder_items
      set status = 'to_order', ordered_at = null, ordered_by_name = null
      where id = p_item_id;
    else
      update public.reorder_items
      set status = 'cancelled', closed_at = now(), closed_by_name = v_seller
      where id = p_item_id;
    end if;
  end if;
  return p_item_id;
end $$;

-- Change the quantity of an open line.
create function public.reorder_update_quantity(p_item_id uuid, p_quantity integer)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'invalid_quantity';
  end if;
  update public.reorder_items set quantity = p_quantity
  where id = p_item_id and closed_at is null and status in ('to_order', 'ordered');
  if not found then
    raise exception 'item_not_found';
  end if;
end $$;

-- Delete a line. A saved line (manual or ordered) is cancelled and kept in the
-- history. A suggested product (p_item_id null, p_product_id given) is ignored
-- until it receives new stock.
create function public.reorder_remove(
  p_item_id    uuid default null,
  p_product_id uuid default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_seller text := public.current_seller_name();
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_item_id is not null then
    update public.reorder_items
    set status = case when status = 'dismissed' then 'dismissed' else 'cancelled' end,
        closed_at = now(), closed_by_name = v_seller
    where id = p_item_id and closed_at is null and status in ('to_order', 'ordered', 'dismissed');
    if not found then
      raise exception 'item_not_found';
    end if;
    return;
  end if;
  if p_product_id is null
     or not exists (select 1 from public.products where id = p_product_id and archived_at is null) then
    raise exception 'product_not_found';
  end if;
  update public.reorder_items
  set status = case when status = 'dismissed' then 'dismissed' else 'cancelled' end,
      closed_at = now(), closed_by_name = v_seller
  where product_id = p_product_id and closed_at is null;
  insert into public.reorder_items (product_id, quantity, status, created_by_name)
  values (p_product_id, 1, 'dismissed', v_seller);
end $$;

-- Owner only: edit a product, or "delete" it (archive: it disappears from lists,
-- search, scans and sales, but past sales and movements keep pointing to it).
create function public.update_product(
  p_id         uuid,
  p_name       text,
  p_barcode    text,
  p_classe     text,
  p_price_ht   numeric,
  p_price_ppa  numeric,
  p_min_stock  integer,
  p_image_path text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.products set
    name       = btrim(p_name),
    barcode    = nullif(btrim(p_barcode), ''),
    classe     = nullif(btrim(p_classe), ''),
    price_ht   = coalesce(p_price_ht, 0),
    price_ppa  = coalesce(p_price_ppa, 0),
    min_stock  = coalesce(p_min_stock, 5),
    image_path = nullif(p_image_path, '')
  where id = p_id and archived_at is null;
  if not found then
    raise exception 'product_not_found';
  end if;
end $$;

create function public.archive_product(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.products set archived_at = now()
  where id = p_id and archived_at is null;
  if not found then
    raise exception 'product_not_found';
  end if;
end $$;

-- Owner only; the last owner cannot be demoted.
create function public.set_user_role(p_user_id uuid, p_role public.app_role)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_role = 'staff' and not exists (
    select 1 from public.profiles where role = 'owner' and id <> p_user_id
  ) then
    raise exception 'last_owner';
  end if;
  update public.profiles set role = p_role where id = p_user_id;
end $$;

-- Totals computed in the database, so they stay right however many sales there
-- are. Net of returns, by the date of the SALE (a cancelled sale counts for
-- nothing). Run with the caller's rights: row-level security still applies.
create function public.sales_summary(p_from timestamptz)
returns table (sales_count bigint, total numeric)
language sql stable set search_path = '' as $$
  select count(*) filter (where s.returned_total < s.total),
         coalesce(sum(s.total - s.returned_total), 0)
  from public.sales s
  where s.created_at >= p_from
$$;

-- Owner only: sales count and total per seller since p_from (net of returns).
create function public.sales_by_seller(p_from timestamptz)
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

revoke all on function public.adjust_stock(uuid, integer, public.movement_reason, date, text, uuid, text, numeric, uuid) from public, anon;
revoke all on function public.purchases_summary(timestamptz) from public, anon;
revoke all on function public.reorder_list() from public, anon;
revoke all on function public.reorder_add_manual(text, integer, uuid, text) from public, anon;
revoke all on function public.reorder_set_ordered(uuid, uuid, integer, uuid, boolean) from public, anon;
revoke all on function public.reorder_update_quantity(uuid, integer) from public, anon;
revoke all on function public.reorder_remove(uuid, uuid) from public, anon;
revoke all on function public.top_products(timestamptz, integer) from public, anon;
revoke all on function public.losses_report(timestamptz) from public, anon;
revoke all on function public.returns_summary(timestamptz) from public, anon;
revoke all on function public.start_count(text) from public, anon;
revoke all on function public.set_count_line(uuid, uuid, integer) from public, anon;
revoke all on function public.apply_count(uuid) from public, anon;
revoke all on function public.cancel_count(uuid) from public, anon;
revoke all on function public.profit_summary(timestamptz) from public, anon;
revoke all on function public.create_product(text, text, text, numeric, numeric, integer, text, integer, date, text) from public, anon;
revoke all on function public.create_sale(jsonb, uuid, text) from public, anon;
revoke all on function public.day_report(date) from public, anon;
revoke all on function public.close_day(date, numeric, text) from public, anon;
revoke all on function public.return_sale(uuid, jsonb, text, text, uuid) from public, anon;
revoke all on function public.update_product(uuid, text, text, text, numeric, numeric, integer, text) from public, anon;
revoke all on function public.archive_product(uuid) from public, anon;
revoke all on function public.set_user_role(uuid, public.app_role) from public, anon;
revoke all on function public.is_owner() from public, anon;
revoke all on function public.sales_summary(timestamptz) from public, anon;
revoke all on function public.sales_by_seller(timestamptz) from public, anon;
grant execute on function public.adjust_stock(uuid, integer, public.movement_reason, date, text, uuid, text, numeric, uuid) to authenticated;
grant execute on function public.purchases_summary(timestamptz) to authenticated;
grant execute on function public.reorder_list() to authenticated;
grant execute on function public.reorder_add_manual(text, integer, uuid, text) to authenticated;
grant execute on function public.reorder_set_ordered(uuid, uuid, integer, uuid, boolean) to authenticated;
grant execute on function public.reorder_update_quantity(uuid, integer) to authenticated;
grant execute on function public.reorder_remove(uuid, uuid) to authenticated;
grant execute on function public.top_products(timestamptz, integer) to authenticated;
grant execute on function public.losses_report(timestamptz) to authenticated;
grant execute on function public.returns_summary(timestamptz) to authenticated;
grant execute on function public.start_count(text) to authenticated;
grant execute on function public.set_count_line(uuid, uuid, integer) to authenticated;
grant execute on function public.apply_count(uuid) to authenticated;
grant execute on function public.cancel_count(uuid) to authenticated;
grant execute on function public.profit_summary(timestamptz) to authenticated;
grant execute on function public.create_product(text, text, text, numeric, numeric, integer, text, integer, date, text) to authenticated;
grant execute on function public.create_sale(jsonb, uuid, text) to authenticated;
grant execute on function public.day_report(date) to authenticated;
grant execute on function public.close_day(date, numeric, text) to authenticated;
grant execute on function public.return_sale(uuid, jsonb, text, text, uuid) to authenticated;
grant execute on function public.update_product(uuid, text, text, text, numeric, numeric, integer, text) to authenticated;
grant execute on function public.archive_product(uuid) to authenticated;
grant execute on function public.set_user_role(uuid, public.app_role) to authenticated;
grant execute on function public.is_owner() to authenticated;
grant execute on function public.sales_summary(timestamptz) to authenticated;
grant execute on function public.sales_by_seller(timestamptz) to authenticated;

-- ------------------------------------------------------------ product photos

-- The bucket is public-read (the app shows images by URL, file names are random
-- UUIDs); only signed-in users can upload, only the owner can replace or delete.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "product images list" on storage.objects
  for select to authenticated using (bucket_id = 'product-images');
create policy "product images upload" on storage.objects
  for insert to authenticated with check (bucket_id = 'product-images');
create policy "product images update" on storage.objects
  for update to authenticated
  using (bucket_id = 'product-images' and public.is_owner());
create policy "product images delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'product-images' and public.is_owner());
