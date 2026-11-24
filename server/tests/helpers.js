// Shared test helpers. Tests run on a throw-away database (pharma_test), rebuilt
// from the real setup scripts, so real data is never touched.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { serverDir } from '../src/env.js';

process.env.PHARMA_DB = 'pharma_test';

export function resetDatabase() {
  execFileSync(process.execPath, [path.join(serverDir, 'scripts', 'db-setup.mjs'), '--reset'], {
    env: { ...process.env, PHARMA_DB: 'pharma_test' },
    stdio: 'pipe',
  });
}

export async function startApp(overrides = {}) {
  const config = loadConfig({ logger: false, loginMaxAttempts: 1000, ...overrides });
  const app = await buildApp(config);
  return app;
}

export const json = (res) => res.json();

export async function post(app, url, body, token) {
  return app.inject({
    method: 'POST',
    url,
    payload: body,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

export async function register(app, username, password = 'password-123') {
  const res = await post(app, '/auth/register', { username, password });
  return { res, body: res.statusCode < 300 ? res.json() : null };
}

export const authHeader = (token) => ({ authorization: `Bearer ${token}` });
