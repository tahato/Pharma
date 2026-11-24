// End-to-end check of the whole chain: app-style calls -> Node API -> PostgREST
// -> PostgreSQL. Needs the API (:3000) and PostgREST (:3001) running on the TEST
// database (PHARMA_DB=pharma_test); refuses to run on real data.
//   $env:PHARMA_DB='pharma_test'; npm run e2e
import { DB_NAME } from './lib.mjs';

if (DB_NAME !== 'pharma_test') {
  console.error('Refusing to run: set PHARMA_DB=pharma_test (this script creates accounts and products).');
  process.exit(2);
}
const API = process.env.API_URL || 'http://127.0.0.1:3000';
let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${extra ? ` (${extra})` : ''}`);
  if (!ok) failed++;
};
const call = (path, { method = 'GET', token, body, headers = {} } = {}) => fetch(`${API}${path}`, {
  method,
  headers: { ...(body && !(body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
  body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined,
});

const suffix = Math.random().toString(36).slice(2, 7);
const reg = await (await call('/auth/register', { method: 'POST', body: { username: `e2e-owner-${suffix}`, password: 'password-123' } })).json();
check('register returns a session', !!reg.access_token, reg.user?.role);
const token = reg.access_token;

let r = await call('/rest/v1/product_stock');
check('data without a token is refused', r.status === 401, `HTTP ${r.status}`);

r = await call('/rest/v1/rpc/create_product', {
  method: 'POST', token,
  body: {
    p_name: 'E2E Doliprane 1000', p_barcode: `E2E${suffix}`, p_classe: 'Antalgique',
    p_price_ht: 100, p_price_ppa: 150, p_min_stock: 5, p_qty: 20, p_expiry: '2030-01-31',
  },
});
check('create_product works through the proxy', r.ok, `HTTP ${r.status}`);
const productId = r.ok ? await r.json() : null;

r = await call(`/rest/v1/product_stock?barcode=eq.E2E${suffix}&select=name,qty`, { token });
const stock = r.ok ? await r.json() : [];
check('stock shows the product with its quantity', stock[0]?.qty === 20, JSON.stringify(stock[0]));

const sale = await call('/rest/v1/rpc/create_sale', {
  method: 'POST', token,
  body: { p_items: [{ product_id: productId, quantity: 3 }], p_sale_id: crypto.randomUUID(), p_payment_method: 'cash' },
});
check('create_sale works', sale.ok, `HTTP ${sale.status}`);
r = await call(`/rest/v1/product_stock?barcode=eq.E2E${suffix}&select=qty`, { token });
check('stock went down by 3', (await r.json())[0]?.qty === 17);

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(7)]);
r = await call('/files/product-images', { method: 'POST', token, body: jpeg, headers: { 'Content-Type': 'image/jpeg' } });
const photo = r.ok ? await r.json() : {};
check('photo uploaded', !!photo.path, `HTTP ${r.status}`);
r = await call(`/files/product-images/${photo.path}`);
check('photo served publicly', r.status === 200 && r.headers.get('content-type') === 'image/jpeg');

const staff = await (await call('/admin/users', { method: 'POST', token, body: { username: `e2e-staff-${suffix}`, password: 'password-123' } })).json();
const staffSession = await (await call('/auth/login', { method: 'POST', body: { username: `e2e-staff-${suffix}`, password: 'password-123' } })).json();
r = await call('/rest/v1/product_stock?select=id&limit=1', { token: staffSession.access_token });
check('staff can read stock', r.ok, `HTTP ${r.status}`);
r = await call('/rest/v1/rpc/archive_product', { method: 'POST', token: staffSession.access_token, body: { p_id: productId } });
check('staff cannot archive a product', r.status >= 400);

await call(`/admin/users/${staff.id}/active`, { method: 'POST', token, body: { active: false } });
r = await call('/rest/v1/product_stock?select=id&limit=1', { token: staffSession.access_token });
check('deactivated staff is refused by the data API at once', r.status === 401, `HTTP ${r.status}`);

console.log(failed ? `\n${failed} check(s) failed.` : '\nThe whole chain works.');
process.exitCode = failed ? 1 : 0;
