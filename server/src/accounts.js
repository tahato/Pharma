// Account and session logic. Every function takes the pg pool; routes only
// translate HTTP to these calls. Failures are thrown as ApiError(status, code).
import crypto from 'node:crypto';
import {
  hashPassword, hashRefreshToken, newRefreshToken, signAccessToken, verifyPassword, burnPasswordCheck,
} from './security.js';
import { usernameToEmail, normalizeUsername } from './username.js';

export class ApiError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

// Serialises account creation so two simultaneous "first" registrations cannot
// both become the owner (the owner rule itself lives in the handle_new_user trigger).
const REGISTER_LOCK = 727001;

export async function createAccount(pool, { username, password }) {
  const email = usernameToEmail(username);
  const meta = { username: normalizeUsername(username), full_name: String(username).trim() };
  const passwordHash = await hashPassword(password);
  const id = crypto.randomUUID();
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock($1)', [REGISTER_LOCK]);
    await client.query(
      'insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values ($1, $2, $3, $4)',
      [id, email, passwordHash, meta],
    );
    await client.query('commit');
  } catch (e) {
    await client.query('rollback').catch(() => {});
    if (e.code === '23505') throw new ApiError(409, 'username_taken');
    if (e.code === '23514') throw new ApiError(400, 'invalid_username');
    throw e;
  } finally {
    client.release();
  }
  return id;
}

async function loadProfile(db, id) {
  const { rows } = await db.query(
    'select id, username, full_name, role, active from public.profiles where id = $1', [id],
  );
  return rows[0] ?? null;
}

export async function getProfile(pool, id) {
  return loadProfile(pool, id);
}

async function insertRefreshToken(db, config, userId, family) {
  const token = newRefreshToken();
  await db.query(
    `insert into auth.refresh_tokens (user_id, token_hash, family, expires_at)
     values ($1, $2, $3, now() + make_interval(days => $4))`,
    [userId, hashRefreshToken(token), family ?? crypto.randomUUID(), config.refreshTtlDays],
  );
  return token;
}

// The JSON the app stores as its session.
async function buildSession(db, config, profile, refreshToken) {
  const { token, expiresAt } = await signAccessToken(config, profile.id);
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: config.accessTtlSeconds,
    expires_at: expiresAt,
    refresh_token: refreshToken,
    user: { id: profile.id, username: profile.username, full_name: profile.full_name, role: profile.role },
  };
}

export async function startSession(pool, config, userId, family) {
  const profile = await loadProfile(pool, userId);
  if (!profile) throw new ApiError(401, 'invalid_credentials');
  if (!profile.active) throw new ApiError(403, 'account_disabled');
  const refresh = await insertRefreshToken(pool, config, userId, family);
  return buildSession(pool, config, profile, refresh);
}

export async function login(pool, config, { username, password }) {
  const { rows } = await pool.query(
    `select u.id, u.encrypted_password, p.active
       from auth.users u join public.profiles p on p.id = u.id
      where u.email = $1`,
    [usernameToEmail(username)],
  );
  const row = rows[0];
  if (!row) {
    await burnPasswordCheck(password);
    throw new ApiError(401, 'invalid_credentials');
  }
  const ok = await verifyPassword(row.encrypted_password, password);
  if (!ok) throw new ApiError(401, 'invalid_credentials');
  if (!row.active) throw new ApiError(403, 'account_disabled');
  return startSession(pool, config, row.id);
}

export async function refresh(pool, config, token) {
  if (typeof token !== 'string' || token.length < 20) throw new ApiError(401, 'invalid_refresh_token');
  const client = await pool.connect();
  try {
    await client.query('begin');
    const { rows } = await client.query(
      `select id, user_id, family, revoked_at, expires_at < now() as expired,
              used_at, (used_at is not null and used_at > now() - make_interval(secs => $2)) as in_grace
         from auth.refresh_tokens where token_hash = $1 for update`,
      [hashRefreshToken(token), config.refreshGraceSeconds],
    );
    const row = rows[0];
    if (!row || row.revoked_at || row.expired) {
      await client.query('rollback');
      throw new ApiError(401, 'invalid_refresh_token');
    }
    if (row.used_at && !row.in_grace) {
      // An old token came back: it may have been stolen. End the whole login.
      await client.query('update auth.refresh_tokens set revoked_at = now() where family = $1 and revoked_at is null', [row.family]);
      await client.query('commit');
      throw new ApiError(401, 'invalid_refresh_token');
    }
    const profile = await loadProfile(client, row.user_id);
    if (!profile || !profile.active) {
      await client.query('update auth.refresh_tokens set revoked_at = now() where user_id = $1 and revoked_at is null', [row.user_id]);
      await client.query('commit');
      throw new ApiError(403, 'account_disabled');
    }
    await client.query('update auth.refresh_tokens set used_at = coalesce(used_at, now()) where id = $1', [row.id]);
    const next = await insertRefreshToken(client, config, row.user_id, row.family);
    await client.query('commit');
    return buildSession(client, config, profile, next);
  } catch (e) {
    if (!(e instanceof ApiError)) await client.query('rollback').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function logout(pool, token) {
  if (typeof token !== 'string' || !token) return;
  await pool.query(
    `update auth.refresh_tokens set revoked_at = now()
      where revoked_at is null and family in (select family from auth.refresh_tokens where token_hash = $1)`,
    [hashRefreshToken(token)],
  );
}

export async function revokeAllSessions(pool, userId) {
  await pool.query('update auth.refresh_tokens set revoked_at = now() where user_id = $1 and revoked_at is null', [userId]);
}

export async function setPassword(pool, userId, password) {
  const hash = await hashPassword(password);
  const { rowCount } = await pool.query('update auth.users set encrypted_password = $2 where id = $1', [userId, hash]);
  if (!rowCount) throw new ApiError(404, 'not_found');
  await revokeAllSessions(pool, userId);
}

export async function setActive(pool, actor, userId, active) {
  if (userId === actor.id) throw new ApiError(400, 'self_action');
  const target = await loadProfile(pool, userId);
  if (!target) throw new ApiError(404, 'not_found');
  // Demote an owner first (set_user_role) before deactivating them.
  if (!active && target.role === 'owner') throw new ApiError(400, 'target_is_owner');
  await pool.query('update public.profiles set active = $2 where id = $1', [userId, active]);
  await pool.query(
    "update auth.users set banned_until = case when $2 then null else now() + interval '100 years' end where id = $1",
    [userId, active],
  );
  if (!active) await revokeAllSessions(pool, userId);
}

export async function purgeOldTokens(pool) {
  await pool.query(
    `delete from auth.refresh_tokens
      where expires_at < now() - interval '1 day' or revoked_at < now() - interval '7 days'`,
  );
}
