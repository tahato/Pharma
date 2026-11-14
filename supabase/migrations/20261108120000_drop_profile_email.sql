-- Accounts use a user name now; the profile no longer keeps an e-mail.
-- (The private address Supabase Auth needs stays in auth.users only.)

create or replace function public.handle_new_user() returns trigger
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

alter table public.profiles drop column email;
