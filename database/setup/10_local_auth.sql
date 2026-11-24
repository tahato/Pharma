-- Local backend: sign-in support. Runs AFTER initial_schema (needs public.profiles).

-- Refresh tokens: only a hash is stored. Each use rotates the token; `family`
-- groups a login so a replayed (stolen) token can revoke the whole login.
create table auth.refresh_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  token_hash  text not null unique,
  family      uuid not null default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  revoked_at  timestamptz
);
create index refresh_tokens_user_idx on auth.refresh_tokens (user_id);
create index refresh_tokens_family_idx on auth.refresh_tokens (family);
revoke all on auth.refresh_tokens from public, anon, authenticated;

-- What the Node API (role pharma_api) may touch. It bypasses row level security
-- but gets only these table rights.
grant select, insert, update, delete on auth.users to pharma_api;
grant select, insert, update, delete on auth.refresh_tokens to pharma_api;
grant select, update (active, role) on public.profiles to pharma_api;

-- Called by PostgREST before every request (db-pre-request). A deactivated
-- account is refused at once, even with a token that has not expired yet.
create function auth.pre_request() returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is not null
     and not exists (select 1 from public.profiles where id = v_uid and active) then
    raise exception 'account_disabled' using errcode = 'PT401';
  end if;
end $$;
revoke all on function auth.pre_request() from public;
grant execute on function auth.pre_request() to anon, authenticated, authenticator;

-- Tell PostgREST to reload its schema cache (also used after later migrations).
notify pgrst, 'reload schema';
