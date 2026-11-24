import { parsePgUrl, readEnv } from './env.js';

// Settings come from server/.env, and real environment variables win (so the
// Windows service or the tests can override them).
export function loadConfig(overrides = {}) {
  const env = { ...readEnv(), ...process.env };
  for (const k of ['PG_ADMIN_URL', 'PG_API_PASSWORD', 'JWT_SECRET']) {
    if (!env[k]) throw new Error(`${k} is missing: run "npm run db:setup" and check server/.env`);
  }
  const admin = parsePgUrl(env.PG_ADMIN_URL);
  const config = {
    host: env.API_HOST || '0.0.0.0',
    port: Number(env.API_PORT || 3000),
    jwtSecret: env.JWT_SECRET,
    accessTtlSeconds: 60 * 60, // 1 hour; deactivation is checked on every request anyway
    refreshTtlDays: 60,
    refreshGraceSeconds: 10, // a retry of the same refresh (lost response) still works
    db: {
      host: admin.host === 'localhost' ? '127.0.0.1' : admin.host,
      port: admin.port,
      user: 'pharma_api',
      password: env.PG_API_PASSWORD,
      database: env.PHARMA_DB || 'pharma',
      max: 10,
    },
    postgrestUrl: env.POSTGREST_URL || 'http://127.0.0.1:3001',
    uploadDir: env.UPLOAD_DIR || 'C:\\PharmaData\\uploads',
    maxImageBytes: 5 * 1024 * 1024,
    loginMaxAttempts: 10,
    loginWindowSeconds: 15 * 60,
    logger: env.LOG_LEVEL ? { level: env.LOG_LEVEL } : { level: 'info' },
    ...overrides,
  };
  return config;
}
