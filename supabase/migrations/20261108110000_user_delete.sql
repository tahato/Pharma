-- Deleting a user (dashboard or API) failed with a 500 as soon as that user had
-- created a product, a sale or a stock movement: those created_by columns
-- pointed at auth.users with no ON DELETE action. Keep the history and just
-- forget who made it.

alter table public.sales alter column created_by drop not null;

alter table public.products
  drop constraint products_created_by_fkey,
  add constraint products_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null;

alter table public.sales
  drop constraint sales_created_by_fkey,
  add constraint sales_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null;

alter table public.stock_movements
  drop constraint stock_movements_created_by_fkey,
  add constraint stock_movements_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null;
