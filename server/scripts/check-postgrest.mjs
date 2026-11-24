// Checks a running PostgREST (127.0.0.1:3001) with real tokens signed from
// JWT_SECRET: anonymous refused, active user accepted, deactivated user refused
// at once, unknown user refused. Creates and removes its own test accounts.
//   npm run postgrest:check
import crypto from 'node:crypto';
import { DB_NAME, adminConfig, connect, readEnv } from './lib.mjs';

const BASE = process.env.POSTGREST_URL || 'http://127.0.0.1:3001';
const { JWT_SECRET } = readEnv();

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
function sign(sub, expiresIn = 300) {
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ sub, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + expiresIn });
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}
const get = (path, token) => fetch(`${BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

let failed = 0;
function check(name, ok, extra = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${extra ? ` (${extra})` : ''}`);
  if (!ok) failed++;
}

const db = await connect(adminConfig(DB_NAME));
const id = crypto.randomUUID();
try {
  // A first account would become the owner; remember so we do not disturb real data.
  const had = (await db.query("select 1 from public.profiles where role = 'owner'")).rowCount > 0;
  await db.query(
    "insert into auth.users (id, email, raw_user_meta_data) values ($1, 'zz-pgrst-check@users.pharmacie.app', '{\"username\":\"zz-pgrst-check\"}')",
    [id],
  );
  const token = sign(id);

  let r = await get('/product_stock');
  check('anonymous is refused', r.status === 401 || r.status === 403, `HTTP ${r.status}`);

  r = await get('/product_stock', token);
  check('active user can read stock', r.status === 200, `HTTP ${r.status}`);

  r = await get('/profiles?select=username,role', token);
  const rows = r.status === 200 ? await r.json() : [];
  check('user sees their own profile', rows.length === 1 && rows[0].username === 'zz-pgrst-check',
    had ? 'staff' : 'first account = owner');

  r = await fetch(`${BASE}/rpc/is_owner`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' });
  check('an rpc function answers', r.status === 200, `HTTP ${r.status}`);

  r = await get('/product_stock', sign(id, -60));
  check('expired token is refused', r.status === 401, `HTTP ${r.status}`);

  r = await get('/product_stock', token.slice(0, -3) + 'abc');
  check('tampered token is refused', r.status === 401, `HTTP ${r.status}`);

  await db.query('update public.profiles set active = false where id = $1', [id]);
  r = await get('/product_stock', token);
  const body = await r.text();
  check('deactivated user is refused at once', r.status === 401 && body.includes('account_disabled'), `HTTP ${r.status}`);

  r = await get('/product_stock', sign(crypto.randomUUID()));
  check('token of an unknown user is refused', r.status === 401, `HTTP ${r.status}`);
} finally {
  await db.query('delete from auth.users where id = $1', [id]);
  await db.end();
}
console.log(failed ? `\n${failed} check(s) failed.` : '\nPostgREST accepts the tokens and the rules hold.');
process.exitCode = failed ? 1 : 0;
