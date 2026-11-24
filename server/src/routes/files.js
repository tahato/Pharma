// Product photos stored on disk (replaces the Supabase "product-images" bucket).
//   POST   /files/product-images        signed-in user, body = the image bytes
//   GET    /files/product-images/:name  public (names are random UUIDs), like the bucket
//   DELETE /files/product-images/:name  owner only
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ApiError } from '../accounts.js';
import { requireOwner, requireUser } from '../guards.js';

const NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// The real type comes from the first bytes, never from what the client claims.
function detectType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export async function fileRoutes(app) {
  const { config } = app;
  const dir = path.join(config.uploadDir, 'product-images');

  // Any content type is read as raw bytes in this plugin only.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: config.maxImageBytes }, (_req, body, done) => done(null, body));

  app.post('/product-images', { preHandler: requireUser, bodyLimit: config.maxImageBytes }, async (request, reply) => {
    const body = request.body;
    if (!Buffer.isBuffer(body) || body.length === 0) throw new ApiError(400, 'invalid_request');
    const ext = detectType(body);
    if (!ext) throw new ApiError(415, 'unsupported_type');
    const name = `${crypto.randomUUID()}.${ext}`;
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(path.join(dir, name), body, { flag: 'wx' });
    reply.code(201);
    return { path: name };
  });

  app.get('/product-images/:name', async (request, reply) => {
    const { name } = request.params;
    if (!NAME.test(name)) throw new ApiError(404, 'not_found');
    const file = path.join(dir, name);
    try {
      await fs.promises.access(file);
    } catch {
      throw new ApiError(404, 'not_found');
    }
    return reply
      .header('Content-Type', MIME[name.split('.').pop()])
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('X-Content-Type-Options', 'nosniff')
      .send(fs.createReadStream(file));
  });

  app.delete('/product-images/:name', { preHandler: requireOwner }, async (request) => {
    const { name } = request.params;
    if (!NAME.test(name)) throw new ApiError(404, 'not_found');
    await fs.promises.rm(path.join(dir, name), { force: true });
    return { ok: true };
  });
}
