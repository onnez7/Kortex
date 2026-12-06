import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

const DEV_FALLBACK_SECRET = 'kortex-dev-fallback-secret-never-use-in-production-2026';
const INSECURE_PLACEHOLDERS = new Set([
  DEV_FALLBACK_SECRET,
  'omusubi-homelab-default-secret-change-in-production-2026',
  'gere-uma-chave-secreta-aleatoria-longa',
  'troque-esta-senha-forte',
  'changeme',
]);

export function getJwtSecret(): string {
  const configured = (process.env.KORTEX_JWT_SECRET || process.env.OMUSUBI_JWT_SECRET)?.trim();
  const isProd = process.env.NODE_ENV === 'production';

  if (
    configured &&
    configured.length >= 16 &&
    (!isProd ||
      (!INSECURE_PLACEHOLDERS.has(configured) &&
        !configured.toUpperCase().startsWith('SUBSTITUA_') &&
        configured.length >= 32))
  ) {
    return configured;
  }

  if (isProd) {
    throw new Error(
      '[FATAL SECURITY] KORTEX_JWT_SECRET (ou OMUSUBI_JWT_SECRET) ausente, fraco ou padrão em produção! Defina uma chave aleatória com pelo menos 32 caracteres no .env.'
    );
  }
  return configured && configured.length >= 16 ? configured : DEV_FALLBACK_SECRET;
}

export function getEncryptionSecret(): string {
  const dedicated = (
    process.env.KORTEX_ENCRYPTION_KEY || process.env.OMUSUBI_ENCRYPTION_KEY
  )?.trim();
  if (dedicated && dedicated.length >= 32) {
    return dedicated;
  }
  return getJwtSecret();
}

export interface AuthTokenPayload {
  sub: string;
  username: string;
  exp: number;
  tv?: number;
}

export function hashPassword(password: string): string {
  if (typeof password !== 'string' || password.length > 1024) {
    throw new Error('Senha inválida ou excede o limite de 1024 caracteres.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || password.length > 1024 || typeof storedHash !== 'string') {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function signJwt(
  userId: string,
  username: string,
  ttlDays = 365,
  tokenVersion = 1
): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload: AuthTokenPayload = {
    sub: userId,
    username,
    exp: Math.floor(Date.now() / 1000) + ttlDays * 86_400,
    tv: tokenVersion,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyJwt(token: string): AuthTokenPayload | null {
  try {
    if (typeof token !== 'string' || token.length > 4096) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, body, sig] = parts;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
    };
    if (header.alg !== 'HS256') return null;

    const expected = crypto
      .createHmac('sha256', getJwtSecret())
      .update(`${headerB64}.${body}`)
      .digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AuthTokenPayload;
    if (
      typeof payload.sub !== 'string' ||
      !payload.sub.trim() ||
      typeof payload.username !== 'string' ||
      !payload.username.trim() ||
      typeof payload.exp !== 'number' ||
      payload.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      const key = pair.slice(0, idx).trim();
      const rawVal = pair.slice(idx + 1).trim();
      try {
        out[key] = decodeURIComponent(rawVal);
      } catch {
        out[key] = rawVal;
      }
    }
  }
  return out;
}

export function extractRequestUser(req: FastifyRequest): AuthTokenPayload | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const payload = verifyJwt(authHeader.slice(7).trim());
    if (payload) return payload;
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies.kortex_token || cookies.omusubi_token;
  if (cookieToken) {
    const payload = verifyJwt(cookieToken);
    if (payload) return payload;
  }
  // Only allow `?token=` on binary media/export GET endpoints for native WebView compatibility
  const urlPath = req.url.split('?')[0];
  if (
    req.method === 'GET' &&
    (urlPath.startsWith('/api/media/') ||
      urlPath.startsWith('/api/social/media/') ||
      urlPath === '/api/apkg/export')
  ) {
    const query = req.query as Record<string, string | undefined> | undefined;
    if (query?.token) {
      const payload = verifyJwt(query.token);
      if (payload) return payload;
    }
  }
  return null;
}

export function requireAuth(req: FastifyRequest, reply: FastifyReply): AuthTokenPayload | null {
  const user = extractRequestUser(req);
  if (!user) {
    reply.code(401).send({ error: 'Não autenticado. Faça login para sincronizar.' });
    return null;
  }
  const serverWithDb = req.server as unknown as {
    kortexDb?: { getUserTokenVersion: (userId: string) => number | null };
  };
  if (serverWithDb?.kortexDb) {
    const currentTv = serverWithDb.kortexDb.getUserTokenVersion(user.sub);
    const tokenTv = typeof user.tv === 'number' ? user.tv : 1;
    if (currentTv === null || tokenTv !== currentTv) {
      reply.code(401).send({ error: 'Sessão expirada ou revogada. Faça login novamente.' });
      return null;
    }
  }
  return user;
}
