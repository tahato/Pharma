// Shared helpers for the database scripts: connections.
import pg from 'pg';
import { parsePgUrl, readEnv } from '../src/env.js';

export { envFile, readEnv, repoDir, serverDir, writeEnv } from '../src/env.js';

// PHARMA_DB lets the API tests use a throw-away database (pharma_test).
export const DB_NAME = process.env.PHARMA_DB || 'pharma';

export function adminConfig(database) {
  const env = readEnv();
  if (!env.PG_ADMIN_URL) {
    throw new Error('PG_ADMIN_URL is missing in server/.env');
  }
  return { ...parsePgUrl(env.PG_ADMIN_URL), ...(database ? { database } : {}) };
}

export async function connect(config) {
  const client = new pg.Client(config);
  await client.connect();
  return client;
}

// Never print passwords: errors from pg can quote the connection, so keep them short.
export function describeError(e) {
  return `${e.code ? `[${e.code}] ` : ''}${e.message}`;
}
