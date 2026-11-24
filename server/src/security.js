// Passwords (argon2id), access tokens (HS256 JWT, verified by PostgREST with
// the same secret) and refresh tokens (random, only a hash is stored).
import crypto from 'node:crypto';
import argon2 from 'argon2';
import { SignJWT, jwtVerify } from 'jose';

export const hashPassword = (password) => argon2.hash(password, { type: argon2.argon2id });

export async function verifyPassword(hash, password) {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

// Verified against when the user name does not exist, so an unknown name takes
// as long as a wrong password.
let dummyHash;
export async function burnPasswordCheck(password) {
  dummyHash ??= await hashPassword(crypto.randomBytes(16).toString('hex'));
  await verifyPassword(dummyHash, password);
}

const secretKey = (secret) => new TextEncoder().encode(secret);

export async function signAccessToken(config, userId) {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + config.accessTtlSeconds;
  const token = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .sign(secretKey(config.jwtSecret));
  return { token, expiresAt: exp };
}

// Returns the user id, or null when the token is missing, expired or forged.
export async function verifyAccessToken(config, token) {
  try {
    const { payload } = await jwtVerify(token, secretKey(config.jwtSecret), { algorithms: ['HS256'] });
    if (payload.role !== 'authenticated' || typeof payload.sub !== 'string') return null;
    return payload.sub;
  } catch {
    return null;
  }
}

export const newRefreshToken = () => crypto.randomBytes(32).toString('base64url');
export const hashRefreshToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
