-- Sign-in by unique user name instead of e-mail.
-- Supabase Auth still needs an e-mail, so the app maps each name to a private
-- address "<name>@users.pharmacie.app" (never used for mail). profiles.username
-- is the visible, unique, case-insensitive name: 3 to 30 characters of
-- a-z, 0-9, dot, underscore, hyphen (stored lower case).

alter table public.profiles add column username text;

-- Existing accounts: use the part of the e-mail before "@", made unique.
with base as (
  select id,
         coalesce(nullif(regexp_replace(lower(split_part(email, '@', 1)), '[^a-z0-9._-]', '', 'g'), ''), 'user') as b
  from public.profiles
), ranked as (
  select id, b, row_number() over (partition by b order by id) as n from base
)
update public.profiles p
set username = left(case when r.n = 1 then r.b else r.b || r.n end, 30)
from ranked r where r.id = p.id;

update public.profiles set username = rpad(username, 3, '_') where length(username) < 3;

alter table public.profiles
  alter column username set not null,
  add constraint profiles_username_format check (username ~ '^[a-z0-9._-]{3,30}$');

create unique index profiles_username_key on public.profiles (username);

-- New accounts: the name comes from the sign-up metadata. Without it (tests,
-- accounts created elsewhere) it is derived from the e-mail.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uname text := lower(coalesce(
    nullif(new.raw_user_meta_data ->> 'username', ''),
    split_part(new.email, '@', 1)
  ));
begin
  insert into public.profiles (id, username, full_name, role, email)
  values (
    new.id,
    uname,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), uname),
    case when exists (select 1 from public.profiles where role = 'owner')
         then 'staff'::public.app_role else 'owner'::public.app_role end,
    new.email
  );
  return new;
end $$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
