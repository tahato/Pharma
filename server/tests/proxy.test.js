// The /rest/v1 proxy forwards data calls to PostgREST. Tested against a stub
// upstream, so it does not need PostgREST (the real one is covered by
// "npm run postgrest:check").
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { startApp } from './helpers.js';

let app;
let upstream;
let seen;

before(async () => {
  upstream = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen = { method: req.method, url: req.url, auth: req.headers.authorization, prefer: req.headers.prefer, body };
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Range', '0-0/1');
      res.end('[{"ok":true}]');
    });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  app = await startApp({ postgrestUrl: `http://127.0.0.1:${upstream.address().port}` });
});
after(async () => {
  await app.close();
  upstream.close();
});

test('forwards path, query, token and body unchanged (prefix removed)', async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/rest/v1/rpc/create_sale?select=*',
    headers: { authorization: 'Bearer abc.def.ghi', 'content-type': 'application/json', prefer: 'return=representation' },
    payload: { p_items: [] },
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), [{ ok: true }]);
  assert.equal(res.headers['content-range'], '0-0/1');
  assert.equal(seen.method, 'POST');
  assert.equal(seen.url, '/rpc/create_sale?select=*');
  assert.equal(seen.auth, 'Bearer abc.def.ghi');
  assert.equal(seen.prefer, 'return=representation');
  assert.equal(seen.body, '{"p_items":[]}');
});

test('GET with filters keeps the query string', async () => {
  await app.inject({ method: 'GET', url: '/rest/v1/product_stock?name=ilike.*para*&limit=20&offset=0' });
  assert.equal(seen.url, '/product_stock?name=ilike.*para*&limit=20&offset=0');
});

test('a 502 comes back when PostgREST is down', async () => {
  const down = await startApp({ postgrestUrl: 'http://127.0.0.1:1' });
  try {
    const res = await down.inject({ method: 'GET', url: '/rest/v1/product_stock' });
    assert.ok(res.statusCode >= 500);
  } finally {
    await down.close();
  }
});
