-- Tests for the local-backend additions (auth.pre_request, pharma_api rights,
-- refresh tokens). Local backend only. Always rolls back.
--   cd server && npm run db:test local_auth

do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  checks integer := 0;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (a, 'zz-local-a@users.pharmacie.app', '{"username":"zz-local-a"}'),
         (b, 'zz-local-b@users.pharmacie.app', '{"username":"zz-local-b"}');

  -- anonymous request: allowed through (the tables refuse it later)
  perform set_config('request.jwt.claims', '', true);
  perform auth.pre_request();
  checks := checks + 1;

  -- active user passes
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  assert auth.uid() = b, 'auth.uid reads the sub claim';
  perform auth.pre_request();
  checks := checks + 2;

  -- deactivated user is refused at once
  update public.profiles set active = false where id = b;
  begin
    perform auth.pre_request();
    raise exception 'expected failure';
  exception when others then
    assert sqlstate = 'PT401', format('deactivated refused: %s', sqlstate);
    assert sqlerrm = 'account_disabled', 'message is account_disabled';
  end;
  checks := checks + 2;

  -- reactivated user passes again
  update public.profiles set active = true where id = b;
  perform auth.pre_request();
  checks := checks + 1;

  -- API users cannot read accounts or refresh tokens
  execute 'set local role authenticated';
  begin
    perform 1 from auth.users limit 1;
    raise exception 'expected failure';
  exception when others then
    assert sqlstate = '42501', format('authenticated reads auth.users: %s', sqlstate);
  end;
  begin
    perform 1 from auth.refresh_tokens limit 1;
    raise exception 'expected failure';
  exception when others then
    assert sqlstate = '42501', format('authenticated reads refresh_tokens: %s', sqlstate);
  end;
  execute 'reset role';
  checks := checks + 2;

  -- the Node API role: manages accounts and tokens, nothing else
  execute 'set local role pharma_api';
  assert (select count(*) from auth.users where id = a) = 1, 'pharma_api reads users';
  insert into auth.refresh_tokens (user_id, token_hash, expires_at)
  values (a, 'hash-' || a, now() + interval '30 days');
  update auth.refresh_tokens set used_at = now() where user_id = a;
  assert (select count(*) from public.profiles where id = a and role = 'owner') = 1
      or (select count(*) from public.profiles where id = a) = 1, 'pharma_api reads profiles';
  update public.profiles set active = false where id = a;
  checks := checks + 4;
  begin
    update public.profiles set username = 'renamed-by-api' where id = a;
    raise exception 'expected failure';
  exception when others then
    assert sqlstate = '42501', format('pharma_api renames: %s', sqlstate);
  end;
  begin
    perform 1 from public.sales limit 1;
    raise exception 'expected failure';
  exception when others then
    assert sqlstate = '42501', format('pharma_api reads sales: %s', sqlstate);
  end;
  execute 'reset role';
  checks := checks + 2;

  -- deleting the account removes its refresh tokens
  delete from auth.users where id = a;
  assert (select count(*) from auth.refresh_tokens where user_id = a) = 0, 'tokens cascade';
  checks := checks + 1;

  raise exception 'TESTS_PASSED (% checks)', checks;
end $$;
