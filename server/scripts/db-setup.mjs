// Creates the `pharma` database and loads, in order:
//   database/setup/00_compat.sql  (roles, auth/storage stand-ins)
//   database/migrations/*.sql     (the real schema, unchanged)
//   database/setup/10_local_auth.sql (refresh tokens, pre-request check)
// Then sets the passwords of the `authenticator` and `pharma_api` roles
// (generated once, saved in server/.env, never printed).
//
//   npm run db:setup           create it if it does not exist yet
//   npm run db:reset           DROP and rebuild (wipes all data)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DB_NAME, adminConfig, connect, describeError, readEnv, repoDir, writeEnv,
} from './lib.mjs';

const reset = process.argv.includes('--reset');
const sqlDir = (...p) => path.join(repoDir, 'database', ...p);

function readSql(file) {
  return fs.readFileSync(file, 'utf8');
}

async function main() {
  // 1. Create (or recreate) the database.
  const admin = await connect(adminConfig('postgres'));
  const major = (await admin.query('show server_version_num')).rows[0].server_version_num.slice(0, 2);
  console.log(`PostgreSQL ${major} reachable.`);
  const exists = (await admin.query('select 1 from pg_database where datname = $1', [DB_NAME])).rowCount > 0;
  if (exists && !reset) {
    console.log(`Database "${DB_NAME}" already exists. Use "npm run db:reset" to wipe and rebuild it.`);
    await admin.end();
    return;
  }
  if (exists) {
    await admin.query(
      'select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()',
      [DB_NAME],
    );
    await admin.query(`drop database "${DB_NAME}"`);
    console.log(`Database "${DB_NAME}" dropped.`);
  }
  await admin.query(`create database "${DB_NAME}" encoding 'UTF8'`);
  console.log(`Database "${DB_NAME}" created.`);
  await admin.end();

  // 2. Load the SQL files.
  const db = await connect(adminConfig(DB_NAME));
  const files = [
    sqlDir('setup', '00_compat.sql'),
    ...fs.readdirSync(sqlDir('migrations')).filter((f) => f.endsWith('.sql')).sort().map((f) => sqlDir('migrations', f)),
    sqlDir('setup', '10_local_auth.sql'),
  ];
  for (const file of files) {
    try {
      await db.query(readSql(file));
      console.log(`  loaded ${path.relative(repoDir, file)}`);
    } catch (e) {
      console.error(`  FAILED ${path.relative(repoDir, file)}: ${describeError(e)}`);
      if (e.position) {
        const text = readSql(file);
        const line = text.slice(0, Number(e.position)).split('\n').length;
        console.error(`  near line ${line} of that file`);
      }
      await db.end();
      process.exit(1);
    }
  }

  // 3. Role passwords (generated once, kept in .env).
  const env = readEnv();
  const updates = {};
  for (const key of ['PG_AUTHENTICATOR_PASSWORD', 'PG_API_PASSWORD']) {
    if (!env[key]) updates[key] = crypto.randomBytes(24).toString('hex');
  }
  if (!env.JWT_SECRET) updates.JWT_SECRET = crypto.randomBytes(48).toString('hex');
  if (Object.keys(updates).length) writeEnv(updates);
  const finalEnv = { ...env, ...updates };
  await db.query(`alter role authenticator with password '${finalEnv.PG_AUTHENTICATOR_PASSWORD}'`);
  await db.query(`alter role pharma_api with password '${finalEnv.PG_API_PASSWORD}'`);
  console.log('  role passwords set (stored in server/.env)');

  await db.end();
  console.log('Database ready. Next: npm run db:test');
}

main().catch((e) => {
  console.error(`Setup failed: ${describeError(e)}`);
  process.exit(1);
});
