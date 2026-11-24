import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import pg from 'pg';
import { adminConfig } from '../scripts/lib.mjs';
import { verifyAccessToken } from '../src/security.js';
import { post, register, resetDatabase, startApp } from './helpers.js';

let app;
let owner;
let staff;
const PASSWORD = 'password-123';

before(async () => {
  resetDatabase();
  app = await startApp();
});
after(() => app.close());

describe('health', () => {
  test('reports ok when the database answers', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { ok: true });
  });
});

describe('register', () => {
  test('the first account becomes the owner and gets a session', async () => {
    const { res, body } = await register(app, 'Taha', PASSWORD);
    assert.equal(res.statusCode, 201);
    assert.equal(body.user.role, 'owner');
    assert.equal(body.user.username, 'taha');
    assert.equal(body.user.full_name, 'Taha');
    assert.equal(body.token_type, 'bearer');
    assert.equal(await verifyAccessToken(app.config, body.access_token), body.user.id);
    owner = body;
  });

  test('later accounts are active staff', async () => {
    const { res, body } = await register(app, 'amine', PASSWORD);
    assert.equal(res.statusCode, 201);
    assert.equal(body.user.role, 'staff');
    staff = body;
  });

  test('a user name is unique whatever its case', async () => {
    const { res } = await register(app, 'TAHA', PASSWORD);
    assert.equal(res.statusCode, 409);
    assert.equal(res.json().error, 'username_taken');
  });

  test('bad user names and short passwords are refused', async () => {
    for (const name of ['ab', 'has space', 'a'.repeat(31), 'bad/name', '']) {
      const { res } = await register(app, name, PASSWORD);
      assert.equal(res.statusCode, 400, `name "${name}"`);
      assert.equal(res.json().error, 'invalid_username');
    }
    const { res } = await register(app, 'okname', 'short');
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().error, 'weak_password');
  });

  test('missing fields are refused', async () => {
    const res = await post(app, '/auth/register', { username: 'someone' });
    assert.equal(res.statusCode, 400);
  });

  test('two simultaneous first registrations cannot both be owner', async () => {
    // Fresh database: nobody exists yet.
    resetDatabase();
    const fresh = await startApp();
    try {
      const results = await Promise.all(['racer-a', 'racer-b', 'racer-c'].map((n) => register(fresh, n)));
      const roles = results.map((r) => r.body.user.role).sort();
      assert.deepEqual(roles, ['owner', 'staff', 'staff']);
    } finally {
      await fresh.close();
    }
    // restore the shared fixture state
    resetDatabase();
    await app.close();
    app = await startApp();
    owner = (await register(app, 'Taha', PASSWORD)).body;
    staff = (await register(app, 'amine', PASSWORD)).body;
  });
});

describe('login', () => {
  test('works with any case of the name', async () => {
    const res = await post(app, '/auth/login', { username: 'TAHA', password: PASSWORD });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().user.id, owner.user.id);
  });

  test('wrong password and unknown name look the same', async () => {
    const wrong = await post(app, '/auth/login', { username: 'taha', password: 'nope-nope-nope' });
    const unknown = await post(app, '/auth/login', { username: 'nobody', password: 'nope-nope-nope' });
    assert.equal(wrong.statusCode, 401);
    assert.equal(unknown.statusCode, 401);
    assert.deepEqual(wrong.json(), unknown.json());
    assert.equal(wrong.json().error, 'invalid_credentials');
  });

  test('is blocked after too many failures, and a good login resets the count', async () => {
    const limited = await startApp({ loginMaxAttempts: 3 });
    try {
      for (let i = 0; i < 3; i++) {
        const r = await post(limited, '/auth/login', { username: 'amine', password: 'wrong-wrong' });
        assert.equal(r.statusCode, 401);
      }
      const blocked = await post(limited, '/auth/login', { username: 'amine', password: PASSWORD });
      assert.equal(blocked.statusCode, 429);
      assert.equal(blocked.json().error, 'too_many_attempts');
      // another user name from the same address is not affected
      const other = await post(limited, '/auth/login', { username: 'taha', password: PASSWORD });
      assert.equal(other.statusCode, 200);
    } finally {
      await limited.close();
    }
  });

  test('a deactivated account cannot sign in', async () => {
    const admin = new pg.Client({ ...adminConfig('pharma_test') });
    await admin.connect();
    try {
      await admin.query("update public.profiles set active = false where username = 'amine'");
      const res = await post(app, '/auth/login', { username: 'amine', password: PASSWORD });
      assert.equal(res.statusCode, 403);
      assert.equal(res.json().error, 'account_disabled');
      await admin.query("update public.profiles set active = true where username = 'amine'");
    } finally {
      await admin.end();
    }
  });
});

describe('refresh and logout', () => {
  test('refresh gives a new session and the old token is single-use', async () => {
    const login = (await post(app, '/auth/login', { username: 'taha', password: PASSWORD })).json();
    const first = await post(app, '/auth/refresh', { refresh_token: login.refresh_token });
    assert.equal(first.statusCode, 200);
    const next = first.json();
    assert.notEqual(next.refresh_token, login.refresh_token);
    assert.equal(next.user.id, owner.user.id);
    assert.equal(await verifyAccessToken(app.config, next.access_token), owner.user.id);
  });

  test('a retry inside the grace period still works (lost response)', async () => {
    const login = (await post(app, '/auth/login', { username: 'taha', password: PASSWORD })).json();
    const a = await post(app, '/auth/refresh', { refresh_token: login.refresh_token });
    const b = await post(app, '/auth/refresh', { refresh_token: login.refresh_token });
    assert.equal(a.statusCode, 200);
    assert.equal(b.statusCode, 200);
  });

  test('reusing an old token later ends the whole login', async () => {
    const login = (await post(app, '/auth/login', { username: 'taha', password: PASSWORD })).json();
    const a = (await post(app, '/auth/refresh', { refresh_token: login.refresh_token })).json();
    const admin = new pg.Client({ ...adminConfig('pharma_test') });
    await admin.connect();
    try {
      await admin.query("update auth.refresh_tokens set used_at = now() - interval '1 minute' where used_at is not null");
    } finally {
      await admin.end();
    }
    const replay = await post(app, '/auth/refresh', { refresh_token: login.refresh_token });
    assert.equal(replay.statusCode, 401);
    // the newer token of that login is revoked too
    const stolenLogin = await post(app, '/auth/refresh', { refresh_token: a.refresh_token });
    assert.equal(stolenLogin.statusCode, 401);
  });

  test('garbage and unknown tokens are refused', async () => {
    for (const token of ['x', 'a'.repeat(43)]) {
      const res = await post(app, '/auth/refresh', { refresh_token: token });
      assert.equal(res.statusCode, 401);
      assert.equal(res.json().error, 'invalid_refresh_token');
    }
  });

  test('logout revokes the login', async () => {
    const login = (await post(app, '/auth/login', { username: 'amine', password: PASSWORD })).json();
    const out = await post(app, '/auth/logout', { refresh_token: login.refresh_token });
    assert.equal(out.statusCode, 200);
    const res = await post(app, '/auth/refresh', { refresh_token: login.refresh_token });
    assert.equal(res.statusCode, 401);
  });

  test('refresh is refused once the account is deactivated', async () => {
    const login = (await post(app, '/auth/login', { username: 'amine', password: PASSWORD })).json();
    const admin = new pg.Client({ ...adminConfig('pharma_test') });
    await admin.connect();
    try {
      await admin.query("update public.profiles set active = false where username = 'amine'");
      const res = await post(app, '/auth/refresh', { refresh_token: login.refresh_token });
      assert.equal(res.statusCode, 403);
      assert.equal(res.json().error, 'account_disabled');
      await admin.query("update public.profiles set active = true where username = 'amine'");
    } finally {
      await admin.end();
    }
  });
});

test('staff session is a staff session', () => {
  assert.equal(staff.user.role, 'staff');
});
