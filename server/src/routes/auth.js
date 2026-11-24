import {
  ApiError, createAccount, login, logout, refresh, startSession,
} from '../accounts.js';
import { isValidPassword, isValidUsername, normalizeUsername } from '../username.js';

const credentials = {
  type: 'object',
  required: ['username', 'password'],
  properties: {
    username: { type: 'string', maxLength: 100 },
    password: { type: 'string', maxLength: 200 },
  },
};
const refreshBody = {
  type: 'object',
  required: ['refresh_token'],
  properties: { refresh_token: { type: 'string', maxLength: 200 } },
};

export async function authRoutes(app) {
  const { pool, config, loginLimiter } = app;

  // Open registration: the first account ever created becomes the owner (database trigger).
  app.post('/register', { schema: { body: credentials } }, async (request, reply) => {
    const { username, password } = request.body;
    if (!isValidUsername(username)) throw new ApiError(400, 'invalid_username');
    if (!isValidPassword(password)) throw new ApiError(400, 'weak_password');
    const key = `register|${request.ip}`;
    if (loginLimiter.blocked(key)) throw new ApiError(429, 'too_many_attempts');
    loginLimiter.fail(key); // counts every registration: nobody needs many accounts from one address
    const id = await createAccount(pool, { username, password });
    reply.code(201);
    return startSession(pool, config, id);
  });

  app.post('/login', { schema: { body: credentials } }, async (request) => {
    const { username, password } = request.body;
    const key = `login|${request.ip}|${normalizeUsername(username)}`;
    if (loginLimiter.blocked(key)) throw new ApiError(429, 'too_many_attempts');
    try {
      const session = await login(pool, config, { username, password });
      loginLimiter.reset(key);
      return session;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) loginLimiter.fail(key);
      throw e;
    }
  });

  app.post('/refresh', { schema: { body: refreshBody } }, async (request) =>
    refresh(pool, config, request.body.refresh_token));

  app.post('/logout', { schema: { body: refreshBody } }, async (request) => {
    await logout(pool, request.body.refresh_token);
    return { ok: true };
  });
}
