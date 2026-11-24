-- Local backend: the pieces of Supabase that initial_schema expects, so the
-- migration applies UNCHANGED on a plain PostgreSQL. Runs BEFORE the migration,
-- in the `pharma` database, as the admin (postgres) user.
-- Never run this on Supabase itself (it already has all of this).

-- ------------------------------------------------------------------- roles
-- Roles live at cluster level, so create them only if missing.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  -- PostgREST logs in as authenticator, then switches to anon or authenticated.
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator login noinherit nocreatedb nocreaterole nosuperuser;
  end if;
  -- The Node API logs in as pharma_api (accounts, refresh tokens, team).
  if not exists (select 1 from pg_roles where rolname = 'pharma_api') then
    create role pharma_api login noinherit nocreatedb nocreaterole nosuperuser bypassrls;
  end if;
end $$;

grant anon, authenticated to authenticator;

-- ------------------------------------------------------------- extensions
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
grant usage on schema extensions to anon, authenticated, pharma_api;

do $$
begin
  execute format('alter database %I set search_path = "$user", public, extensions', current_database());
  -- Server messages in English like on Supabase (this PC may run Windows in
  -- French): the SQL tests and error handling match on the English wording.
  execute format('alter database %I set lc_messages = %L', current_database(), 'C');
end $$;

-- ------------------------------------------------------------ public schema
grant usage on schema public to anon, authenticated, pharma_api;

-- Same defaults as Supabase: every object the migration creates in `public` is
-- reachable by the API roles. Row level security and the explicit grants and
-- revokes inside initial_schema decide what is really allowed.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;

-- -------------------------------------------------------------- auth schema
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, pharma_api;

-- Accounts. Not readable by anon / authenticated (only the Node API, as pharma_api).
create table auth.users (
  id                  uuid primary key default gen_random_uuid(),
  email               text not null unique,
  encrypted_password  text,
  raw_user_meta_data  jsonb not null default '{}'::jsonb,
  banned_until        timestamptz,
  created_at          timestamptz not null default now()
);
revoke all on auth.users from public, anon, authenticated;

-- Id of the signed-in user, taken from the JWT claims PostgREST sets per request
-- (null when the request is anonymous).
create function auth.uid() returns uuid
language sql stable as $$
  select nullif(
    coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
    ), ''
  )::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, pharma_api;

-- ----------------------------------------------------------- storage schema
-- Only the two tables the photo policies in initial_schema need. The photos
-- themselves are files on disk, served by the Node API.
create schema if not exists storage;
grant usage on schema storage to anon, authenticated, pharma_api;

create table storage.buckets (
  id                 text primary key,
  name               text not null,
  public             boolean not null default false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  created_at         timestamptz not null default now()
);

create table storage.objects (
  id         uuid primary key default gen_random_uuid(),
  bucket_id  text references storage.buckets (id),
  name       text,
  owner      uuid,
  created_at timestamptz not null default now()
);
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated;
