-- Tests for unique user names. Always rolls back.
--   npx supabase db query --linked -f supabase/tests/usernames.sql

do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
  checks integer := 0;
begin
  -- the name comes from the sign-up metadata, stored lower case
  insert into auth.users (id, email, raw_user_meta_data)
  values (a, 'zz-test-name@users.pharmacie.app', '{"username":"ZZ-Test-Name","full_name":"ZZ-Test-Name"}');
  assert (select username from public.profiles where id = a) = 'zz-test-name', 'username stored lower case';
  assert (select full_name from public.profiles where id = a) = 'ZZ-Test-Name', 'display name keeps its case';
  checks := checks + 2;

  -- without metadata it is derived from the e-mail
  insert into auth.users (id, email) values (b, 'zz-other@example.invalid');
  assert (select username from public.profiles where id = b) = 'zz-other', 'username derived from e-mail';
  checks := checks + 1;

  -- unique, whatever the case
  begin
    insert into auth.users (id, email, raw_user_meta_data)
    values (c, 'zz-dup@example.invalid', '{"username":"ZZ-TEST-NAME"}');
    raise exception 'expected failure';
  exception when others then
    assert sqlstate = '23505', format('unique name: %s', sqlstate);
  end;
  checks := checks + 1;

  -- format check: too short, spaces, illegal characters
  begin
    insert into auth.users (id, email, raw_user_meta_data)
    values (c, 'zz-short@example.invalid', '{"username":"ab"}');
    raise exception 'expected failure';
  exception when others then
    assert sqlstate = '23514', format('too short: %s', sqlstate);
  end;
  begin
    insert into auth.users (id, email, raw_user_meta_data)
    values (c, 'zz-space@example.invalid', '{"username":"has space"}');
    raise exception 'expected failure';
  exception when others then
    assert sqlstate = '23514', format('space: %s', sqlstate);
  end;
  checks := checks + 2;

  -- users cannot rename themselves (only full_name is updatable)
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);
  execute 'set local role authenticated';
  begin
    update public.profiles set username = 'renamed' where id = a;
    raise exception 'expected failure';
  exception when others then
    assert sqlstate = '42501', format('rename refused: %s', sqlstate);
  end;
  execute 'reset role';
  checks := checks + 1;

  raise exception 'TESTS_PASSED (% checks)', checks;
end $$;
