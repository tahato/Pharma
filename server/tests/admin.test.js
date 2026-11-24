import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import pg from 'pg';
import { adminConfig } from '../scripts/lib.mjs';
import { authHeader, post, register, resetDatabase, startApp } from './helpers.js';

let app;
let owner;
let staff;
const PASSWORD = 'password-123';

const asOwner = (url, body) => post(app, url, body, owner.access_token);
const login = async (username, password = PASSWORD) =>
  post(app, '/auth/login', { username, password });

before(async () => {
  resetDatabase();
  app = await startApp();
  owner = (await register(app, 'boss')).body;
  staff = (await register(app, 'clerk')).body;
});
after(() => app.close());

describe('who may call /admin', () => {
  test('no token: 401', async () => {
    const res = await post(app, '/admin/users', { username: 'newone', password: PASSWORD });
    assert.equal(res.statusCode, 401);
  });

  test('forged token: 401', async () => {
    const res = await post(app, '/admin/users', { username: 'newone', password: PASSWORD }, `${owner.access_token}x`);
    assert.equal(res.statusCode, 401);
  });

  test('staff: 403 on every admin route', async () => {
    const calls = [
      ['/admin/users', { username: 'newone', password: PASSWORD }],
      [`/admin/users/${owner.user.id}/password`, { password: 'another-pass-1' }],
      [`/admin/users/${owner.user.id}/active`, { active: false }],
    ];
    for (const [url, body] of calls) {
      const res = await post(app, url, body, staff.access_token);
      assert.equal(res.statusCode, 403, url);
      assert.equal(res.json().error, 'forbidden');
    }
  });
});

describe('create employee', () => {
  test('the owner creates an active staff account that can sign in', async () => {
    const res = await asOwner('/admin/users', { username: 'Nadia', password: PASSWORD });
    assert.equal(res.statusCode, 201);
    assert.match(res.json().id, /^[0-9a-f-]{36}$/);
    const session = await login('nadia');
    assert.equal(session.statusCode, 200);
    assert.equal(session.json().user.role, 'staff');
    assert.equal(session.json().user.full_name, 'Nadia');
  });

  test('duplicate, invalid name and weak password are refused', async () => {
    assert.equal((await asOwner('/admin/users', { username: 'NADIA', password: PASSWORD })).json().error, 'username_taken');
    assert.equal((await asOwner('/admin/users', { username: 'x', password: PASSWORD })).json().error, 'invalid_username');
    assert.equal((await asOwner('/admin/users', { username: 'fine-name', password: 'short' })).json().error, 'weak_password');
  });
});

describe('reset password', () => {
  test('changes the password and signs the user out everywhere', async () => {
    const before = (await login('clerk')).json();
    const res = await asOwner(`/admin/users/${staff.user.id}/password`, { password: 'brand-new-pass' });
    assert.equal(res.statusCode, 200);
    assert.equal((await login('clerk', PASSWORD)).statusCode, 401);
    assert.equal((await login('clerk', 'brand-new-pass')).statusCode, 200);
    const refresh = await post(app, '/auth/refresh', { refresh_token: before.refresh_token });
    assert.equal(refresh.statusCode, 401);
  });

  test('weak password, unknown user and bad id', async () => {
    assert.equal((await asOwner(`/admin/users/${staff.user.id}/password`, { password: 'short' })).json().error, 'weak_password');
    const missing = await asOwner('/admin/users/00000000-0000-4000-8000-000000000000/password', { password: PASSWORD });
    assert.equal(missing.statusCode, 404);
    const bad = await asOwner('/admin/users/not-a-uuid/password', { password: PASSWORD });
    assert.equal(bad.statusCode, 400);
  });
});

describe('deactivate and reactivate', () => {
  test('a deactivated user is cut off at once: sign-in, refresh and the API', async () => {
    const session = (await login('clerk', 'brand-new-pass')).json();
    const res = await asOwner(`/admin/users/${staff.user.id}/active`, { active: false });
    assert.equal(res.statusCode, 200);

    assert.equal((await login('clerk', 'brand-new-pass')).statusCode, 403);
    assert.equal((await post(app, '/auth/refresh', { refresh_token: session.refresh_token })).statusCode, 401);
    // the access token has not expired, yet the API refuses it
    const api = await app.inject({ method: 'GET', url: '/files/product-images/x', headers: authHeader(session.access_token) });
    assert.equal(api.statusCode, 404); // public route: still fine
    const guarded = await post(app, '/admin/users', { username: 'sneaky', password: PASSWORD }, session.access_token);
    assert.equal(guarded.statusCode, 403);
    assert.equal(guarded.json().error, 'account_disabled');
  });

  test('reactivating lets them in again', async () => {
    const res = await asOwner(`/admin/users/${staff.user.id}/active`, { active: true });
    assert.equal(res.statusCode, 200);
    assert.equal((await login('clerk', 'brand-new-pass')).statusCode, 200);
  });

  test('the owner cannot deactivate themself or another owner, and unknown ids 404', async () => {
    const self = await asOwner(`/admin/users/${owner.user.id}/active`, { active: false });
    assert.equal(self.json().error, 'self_action');

    // make the clerk a second owner, then try to deactivate them
    const db = new pg.Client(adminConfig('pharma_test'));
    await db.connect();
    try {
      await db.query('update public.profiles set role = $2 where id = $1', [staff.user.id, 'owner']);
      const other = await asOwner(`/admin/users/${staff.user.id}/active`, { active: false });
      assert.equal(other.json().error, 'target_is_owner');
      await db.query('update public.profiles set role = $2 where id = $1', [staff.user.id, 'staff']);
    } finally {
      await db.end();
    }
    const missing = await asOwner('/admin/users/00000000-0000-4000-8000-000000000000/active', { active: false });
    assert.equal(missing.statusCode, 404);
  });

  test('active must be a boolean', async () => {
    const res = await asOwner(`/admin/users/${staff.user.id}/active`, { active: 'no' });
    assert.equal(res.statusCode, 400);
  });
});
