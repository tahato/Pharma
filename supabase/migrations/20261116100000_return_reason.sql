-- A new enum value cannot be used in the transaction that adds it, so it has its
-- own migration. Used by return_sale (next migration).
alter type public.movement_reason add value if not exists 'return';
