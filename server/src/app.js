import Fastify from 'fastify';
import httpProxy from '@fastify/http-proxy';
import pg from 'pg';
import { ApiError, purgeOldTokens } from './accounts.js';
import { AttemptLimiter } from './rateLimit.js';
import { authRoutes } from './routes/auth.js';
import { adminRoutes } from './routes/admin.js';
import { fileRoutes } from './routes/files.js';

export async function buildApp(config) {
  const app = Fastify({
    logger: config.logger === false ? false : {
      ...config.logger,
      redact: ['req.headers.authorization'],
    },
    bodyLimit: 64 * 1024, // JSON bodies are tiny; photos have their own limit
    trustProxy: false,
  });

  const pool = new pg.Pool(config.db);
  pool.on('error', (e) => app.log.error({ err: e.message }, 'database pool error'));
  app.decorate('pool', pool);
  app.decorate('config', config);
  app.decorate('loginLimiter', new AttemptLimiter(config.loginMaxAttempts, config.loginWindowSeconds));

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) return reply.code(error.status).send({ error: error.code });
    if (error.validation || error.statusCode === 400) return reply.code(400).send({ error: 'invalid_request' });
    if (error.statusCode === 413) return reply.code(413).send({ error: 'too_large' });
    if (error.statusCode && error.statusCode < 500) return reply.code(error.statusCode).send({ error: 'invalid_request' });
    request.log.error({ err: error }, 'unhandled error');
    return reply.code(500).send({ error: 'server_error' });
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not_found' }));

  app.get('/health', async (_request, reply) => {
    try {
      await pool.query('select 1');
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });

  await app.register(authRoutes, { prefix: '/auth' });
  await app.register(adminRoutes, { prefix: '/admin' });
  await app.register(fileRoutes, { prefix: '/files' });

  // Every data call goes to PostgREST, which checks the token itself.
  await app.register(httpProxy, {
    upstream: config.postgrestUrl,
    prefix: '/rest/v1',
    rewritePrefix: '',
    http2: false,
  });

  const purge = setInterval(() => purgeOldTokens(pool).catch(() => {}), 6 * 60 * 60 * 1000);
  purge.unref();
  app.addHook('onClose', async () => {
    clearInterval(purge);
    await pool.end();
  });

  return app;
}
