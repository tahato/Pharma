// Owner-only team management (replaces the Supabase edge function manage-staff).
import {
  ApiError, createAccount, setActive, setPassword,
} from '../accounts.js';
import { requireOwner } from '../guards.js';
import { isValidPassword, isValidUsername } from '../username.js';

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const idParams = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string', pattern: UUID } },
};

export async function adminRoutes(app) {
  const { pool } = app;
  app.addHook('preHandler', requireOwner);

  app.post('/users', {
    schema: {
      body: {
        type: 'object',
        required: ['username', 'password'],
        properties: { username: { type: 'string', maxLength: 100 }, password: { type: 'string', maxLength: 200 } },
      },
    },
  }, async (request, reply) => {
    const { username, password } = request.body;
    if (!isValidUsername(username)) throw new ApiError(400, 'invalid_username');
    if (!isValidPassword(password)) throw new ApiError(400, 'weak_password');
    const id = await createAccount(pool, { username, password });
    reply.code(201);
    return { id };
  });

  app.post('/users/:id/password', {
    schema: {
      params: idParams,
      body: { type: 'object', required: ['password'], properties: { password: { type: 'string', maxLength: 200 } } },
    },
  }, async (request) => {
    if (!isValidPassword(request.body.password)) throw new ApiError(400, 'weak_password');
    await setPassword(pool, request.params.id, request.body.password);
    return { ok: true };
  });

  app.post('/users/:id/active', {
    schema: {
      params: idParams,
      body: { type: 'object', required: ['active'], properties: { active: { type: 'boolean' } } },
    },
  }, async (request) => {
    await setActive(pool, request.user, request.params.id, request.body.active);
    return { ok: true };
  });
}
