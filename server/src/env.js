// .env reading shared by the API and the database scripts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const repoDir = path.resolve(serverDir, '..');
export const envFile = path.join(serverDir, '.env');

export function readEnv() {
  const env = {};
  if (!fs.existsSync(envFile)) return env;
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
  return env;
}

// Appends or replaces KEY=value lines, keeping the rest of the file as it is.
export function writeEnv(updates) {
  let text = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
  for (const [key, value] of Object.entries(updates)) {
    const re = new RegExp(`^${key}=.*$`, 'm');
    if (re.test(text)) text = text.replace(re, () => `${key}=${value}`);
    else text += `${text && !text.endsWith('\n') ? '\n' : ''}${key}=${value}\n`;
  }
  fs.writeFileSync(envFile, text);
}

// postgresql://user:password@host:port/db. The password may itself contain "@",
// ":" or "/", so split on the LAST "@" instead of using the URL parser.
export function parsePgUrl(url) {
  const m = url.match(/^postgres(?:ql)?:\/\/([^:]+):(.*)@([^@/]+?)(?::(\d+))?(?:\/(.*))?$/);
  if (!m) throw new Error('PG_ADMIN_URL is not a valid postgresql:// URL');
  return {
    user: decodeIfEncoded(m[1]),
    password: decodeIfEncoded(m[2]),
    host: m[3],
    port: m[4] ? Number(m[4]) : 5432,
    database: m[5] || 'postgres',
  };
}

function decodeIfEncoded(s) {
  try {
    return /%[0-9A-Fa-f]{2}/.test(s) ? decodeURIComponent(s) : s;
  } catch {
    return s;
  }
}
