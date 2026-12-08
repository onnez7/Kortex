import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

interface WindowEntry {
  timestamps: number[];
  blockedUntil: number;
}

export interface RateLimitOptions {
  authMaxPer15Min?: number;
  apiMaxPerMinute?: number;
}

const MAX_TRACKED_IPS = 20_000;

export type TrustProxyConfig =
  | boolean
  | string
  | string[]
  | ((address: string, hop: number) => boolean);

export function parseTrustProxy(): TrustProxyConfig {
  const raw = (process.env.KORTEX_TRUST_PROXY || process.env.OMUSUBI_TRUST_PROXY || '').trim();
  const lower = raw.toLowerCase();
  if (lower === 'false' || lower === '0') return false;
  if (lower === 'true') return true;
  if (/^[1-9]\d*$/.test(raw)) {
    const hops = Number.parseInt(raw, 10);
    return (_address: string, hop: number) => hop < hops;
  }
  if (raw.includes(',')) {
    const list = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return list.length > 0 ? list : false;
  }
  if (raw.length > 0) return raw;
  return process.env.NODE_ENV === 'production' ? (_address: string, hop: number) => hop < 1 : false;
}

export function getClientIp(req: FastifyRequest): string {
  const trustCf = (process.env.KORTEX_TRUST_CLOUDFLARE || '').trim().toLowerCase() === 'true';
  if (parseTrustProxy() !== false && trustCf) {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim().slice(0, 64);
  }
  return (req.ip || '127.0.0.1').slice(0, 64);
}

function setBounded<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= MAX_TRACKED_IPS) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

/**
 * Installs Anti-Bot sliding-window rate limiting, brute-force lockout, and security headers.
 */
export function registerSecurityAndRateLimits(
  app: FastifyInstance,
  opts: RateLimitOptions = {}
): void {
  const rawAuthLimit =
    opts.authMaxPer15Min ??
    Number(process.env.KORTEX_AUTH_LIMIT_15M || process.env.OMUSUBI_AUTH_LIMIT_15M || 12);
  const authLimit =
    Number.isFinite(rawAuthLimit) && rawAuthLimit > 0 ? Math.floor(rawAuthLimit) : 12;
  const rawApiLimit =
    opts.apiMaxPerMinute ??
    Number(process.env.KORTEX_API_LIMIT_1M || process.env.OMUSUBI_API_LIMIT_1M || 300);
  const apiLimit =
    Number.isFinite(rawApiLimit) && rawApiLimit > 0 ? Math.floor(rawApiLimit) : 300;

  const authBuckets = new Map<string, WindowEntry>();
  const apiBuckets = new Map<string, WindowEntry>();
  const streamBuckets = new Map<string, WindowEntry>();
  const streamLimit = Math.max(1200, apiLimit * 4);

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of authBuckets.entries()) {
      if (v.blockedUntil < now && v.timestamps.every((t) => now - t > 900_000)) {
        authBuckets.delete(k);
      }
    }
    for (const [k, v] of apiBuckets.entries()) {
      if (v.timestamps.every((t) => now - t > 60_000)) {
        apiBuckets.delete(k);
      }
    }
    for (const [k, v] of streamBuckets.entries()) {
      if (v.timestamps.every((t) => now - t > 60_000)) {
        streamBuckets.delete(k);
      }
    }
  }, 120_000);
  cleanupTimer.unref?.();

  app.addHook('onClose', async () => {
    clearInterval(cleanupTimer);
  });

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'SAMEORIGIN');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (process.env.NODE_ENV === 'production') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (!reply.getHeader('Content-Security-Policy')) {
      const isMedia =
        req.url.startsWith('/api/media/') || req.url.startsWith('/api/social/media/');
      reply.header(
        'Content-Security-Policy',
        isMedia
          ? "default-src 'none'; sandbox"
          : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data: blob:; img-src 'self' https: data: blob:; media-src 'self' https: data: blob:; connect-src 'self' https://anki.orizn.digital https://kortex.orizn.digital https://academy.orizn.digital; frame-ancestors 'self'; form-action 'self'; base-uri 'self'; object-src 'none'"
      );
    }
    return payload;
  });

  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    const urlPath = req.url.split('?')[0];
    if (!urlPath.startsWith('/api/') || urlPath === '/api/health') {
      return;
    }

    const now = Date.now();
    const ip = getClientIp(req);

    // 1. Strict Brute-Force & Bot Guard on auth endpoints + AnkiWeb credential login (excluding logout / logout-all)
    const isAuthAttempt =
      req.method === 'POST' &&
      ((urlPath.startsWith('/api/auth/') &&
        urlPath !== '/api/auth/logout' &&
        urlPath !== '/api/auth/logout-all') ||
        urlPath === '/api/ankiweb/connect');

    if (isAuthAttempt) {
      const entry = authBuckets.get(ip) || { timestamps: [], blockedUntil: 0 };
      if (entry.blockedUntil > now) {
        const waitSec = Math.ceil((entry.blockedUntil - now) / 1000);
        reply.header('Retry-After', String(waitSec));
        return reply.code(429).send({
          error: `Muitas tentativas de acesso. Aguarde ${waitSec}s antes de tentar novamente.`,
        });
      }
      entry.timestamps = entry.timestamps.filter((t) => now - t < 15 * 60_000);
      if (entry.timestamps.length >= authLimit) {
        entry.blockedUntil = now + 5 * 60_000;
        setBounded(authBuckets, ip, entry);
        reply.header('Retry-After', '300');
        return reply.code(429).send({
          error: 'Limite de tentativas atingido por segurança Anti-Bot. Aguarde 5 minutos.',
        });
      }
      entry.timestamps.push(now);
      setBounded(authBuckets, ip, entry);
      return;
    }

    // 2. General API Sliding-Window Rate Limit (dedicated high-ceiling bucket for chunk uploads, status polling & media GETs)
    const isHighThroughputStream =
      (req.method === 'POST' && urlPath === '/api/apkg/upload/chunk') ||
      (req.method === 'GET' && urlPath.startsWith('/api/apkg/upload/status/')) ||
      (req.method === 'GET' && urlPath.startsWith('/api/media/'));
    if (isHighThroughputStream) {
      const sEntry = streamBuckets.get(ip) || { timestamps: [], blockedUntil: 0 };
      sEntry.timestamps = sEntry.timestamps.filter((t) => now - t < 60_000);
      if (sEntry.timestamps.length >= streamLimit) {
        reply.header('Retry-After', '60');
        return reply.code(429).send({
          error: 'Limite temporário de transferências atingido. Aguarde alguns instantes.',
        });
      }
      sEntry.timestamps.push(now);
      setBounded(streamBuckets, ip, sEntry);
    } else {
      const apiEntry = apiBuckets.get(ip) || { timestamps: [], blockedUntil: 0 };
      apiEntry.timestamps = apiEntry.timestamps.filter((t) => now - t < 60_000);
      if (apiEntry.timestamps.length >= apiLimit) {
        reply.header('Retry-After', '60');
        return reply.code(429).send({
          error: 'Muitas requisições por minuto. Aguarde alguns instantes.',
        });
      }
      apiEntry.timestamps.push(now);
      setBounded(apiBuckets, ip, apiEntry);
    }
  });
}
