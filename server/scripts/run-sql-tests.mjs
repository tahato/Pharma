// Runs every database/tests/*.sql file against the local database.
// Each file rolls back and ends by raising "TESTS_PASSED (N checks)".
//   npm run db:test [name ...]     all files, or only the ones named
import fs from 'node:fs';
import path from 'node:path';
import { DB_NAME, adminConfig, connect, describeError, repoDir } from './lib.mjs';

const testsDir = path.join(repoDir, 'database', 'tests');
const wanted = process.argv.slice(2).map((n) => n.replace(/\.sql$/, ''));
const files = fs.readdirSync(testsDir).filter((f) => f.endsWith('.sql')).sort()
  .filter((f) => !wanted.length || wanted.includes(f.replace(/\.sql$/, '')));

const db = await connect(adminConfig(DB_NAME));
let failed = 0;
let total = 0;
for (const file of files) {
  const sql = fs.readFileSync(path.join(testsDir, file), 'utf8');
  try {
    await db.query(sql);
    console.log(`FAIL  ${file}: finished without TESTS_PASSED`);
    failed++;
  } catch (e) {
    const m = /^TESTS_PASSED\s*\(?(\d+) checks/.exec(e.message);
    if (m) {
      total += Number(m[1]);
      console.log(`ok    ${file} (${m[1]} checks)`);
    } else {
      failed++;
      console.log(`FAIL  ${file}: ${describeError(e)}`);
      if (e.where) console.log(`      ${String(e.where).split('\n')[0]}`);
    }
    // the file raised on purpose; make sure nothing is left open
    await db.query('rollback').catch(() => {});
  }
}
await db.end();
console.log(`\n${files.length - failed}/${files.length} files passed, ${total} checks.`);
process.exitCode = failed ? 1 : 0;
