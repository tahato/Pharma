import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { authHeader, register, resetDatabase, startApp } from './helpers.js';

let app;
let owner;
let staff;
let uploadDir;

// smallest valid-looking files: only the first bytes matter to the server
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 2)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(32, 3)]);

const upload = (body, token, type = 'image/jpeg') => app.inject({
  method: 'POST',
  url: '/files/product-images',
  payload: body,
  headers: { 'content-type': type, ...(token ? authHeader(token) : {}) },
});

before(async () => {
  resetDatabase();
  uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pharma-uploads-'));
  app = await startApp({ uploadDir, maxImageBytes: 1024 * 1024 });
  owner = (await register(app, 'boss')).body;
  staff = (await register(app, 'clerk')).body;
});
after(async () => {
  await app.close();
  fs.rmSync(uploadDir, { recursive: true, force: true });
});

describe('upload', () => {
  test('needs a signed-in user', async () => {
    assert.equal((await upload(JPEG)).statusCode, 401);
  });

  test('stores jpeg, png and webp under a random name with the real extension', async () => {
    for (const [bytes, ext] of [[JPEG, 'jpg'], [PNG, 'png'], [WEBP, 'webp']]) {
      const res = await upload(bytes, staff.access_token);
      assert.equal(res.statusCode, 201);
      assert.match(res.json().path, new RegExp(`^[0-9a-f-]{36}\\.${ext}$`));
    }
  });

  test('the content type sent by the client does not matter, only the bytes', async () => {
    const res = await upload(PNG, staff.access_token, 'image/jpeg');
    assert.equal(res.statusCode, 201);
    assert.ok(res.json().path.endsWith('.png'));
  });

  test('refuses anything that is not an image', async () => {
    const res = await upload(Buffer.from('<?php echo 1; ?>'), staff.access_token, 'image/jpeg');
    assert.equal(res.statusCode, 415);
    assert.equal(res.json().error, 'unsupported_type');
  });

  test('refuses an empty body and a file over the limit', async () => {
    assert.equal((await upload(Buffer.alloc(0), staff.access_token)).statusCode, 400);
    const big = Buffer.concat([JPEG, Buffer.alloc(1024 * 1024)]);
    const res = await upload(big, staff.access_token);
    assert.equal(res.statusCode, 413);
  });
});

describe('download and delete', () => {
  test('anyone can read a photo by its name, with the right type', async () => {
    const { path: name } = (await upload(JPEG, staff.access_token)).json();
    const res = await app.inject({ method: 'GET', url: `/files/product-images/${name}` });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['content-type'], 'image/jpeg');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.ok(res.rawPayload.equals(JPEG));
  });

  test('unknown names and path tricks are 404', async () => {
    const urls = [
      '/files/product-images/00000000-0000-4000-8000-000000000000.jpg',
      '/files/product-images/..%2F..%2Fsecret.jpg',
      '/files/product-images/notauuid.jpg',
      '/files/product-images/00000000-0000-4000-8000-000000000000.exe',
    ];
    for (const url of urls) {
      const res = await app.inject({ method: 'GET', url });
      assert.equal(res.statusCode, 404, url);
    }
  });

  test('only the owner deletes', async () => {
    const { path: name } = (await upload(JPEG, staff.access_token)).json();
    const url = `/files/product-images/${name}`;
    assert.equal((await app.inject({ method: 'DELETE', url })).statusCode, 401);
    assert.equal((await app.inject({ method: 'DELETE', url, headers: authHeader(staff.access_token) })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url })).statusCode, 200);
    assert.equal((await app.inject({ method: 'DELETE', url, headers: authHeader(owner.access_token) })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url })).statusCode, 404);
  });
});
