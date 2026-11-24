// preHandler hooks: who is calling? The token proves the identity, the database
// says whether the account is still active and what role it has.
import { ApiError, getProfile } from './accounts.js';
import { verifyAccessToken } from './security.js';

export async function requireUser(request) {
  const header = request.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const userId = token ? await verifyAccessToken(request.server.config, token) : null;
  if (!userId) throw new ApiError(401, 'invalid_token');
  const profile = await getProfile(request.server.pool, userId);
  if (!profile) throw new ApiError(401, 'invalid_token');
  if (!profile.active) throw new ApiError(403, 'account_disabled');
  request.user = { id: profile.id, role: profile.role, username: profile.username };
}

export async function requireOwner(request) {
  await requireUser(request);
  if (request.user.role !== 'owner') throw new ApiError(403, 'forbidden');
}
