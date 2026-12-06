import type { FastifyInstance } from 'fastify';
import type { OmusubiDatabase } from '../db.js';
import { requireAuth, signJwt, verifyPassword } from '../auth.js';
import { authenticateWithLearnHouse } from '../learnhouse.js';
import { authLoginSchema, authRegisterSchema } from '../schemas.js';

const SESSION_MAX_AGE_SECONDS = 365 * 86_400;

function buildSessionCookie(
  req: { headers: Record<string, unknown> },
  token: string,
  maxAge = SESSION_MAX_AGE_SECONDS
): string {
  const isHttps =
    process.env.NODE_ENV === 'production' ||
    String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
  return `kortex_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps ? '; Secure' : ''}`;
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  db: OmusubiDatabase
): Promise<void> {
  app.get('/api/health', async (_req, reply) => {
    try {
      db.db.prepare('SELECT 1').get();
      return {
        status: 'ok',
        service: 'kortex-server',
        timestamp: Date.now(),
      };
    } catch {
      return reply.code(503).send({
        status: 'error',
        service: 'kortex-server',
        timestamp: Date.now(),
      });
    }
  });

  app.get('/api/auth/config', async () => ({
    requireOriznAcademy:
      (process.env.KORTEX_ALLOW_REGISTER ?? process.env.OMUSUBI_ALLOW_REGISTER) === 'false',
    academyUrl: process.env.LEARNHOUSE_PUBLIC_URL || 'https://academy.orizn.digital',
  }));

  app.post('/api/auth/login', { schema: authLoginSchema }, async (req, reply) => {
    const body = (req.body || {}) as {
      username?: string;
      password?: string;
      botTrap?: string;
    };
    if (body.botTrap && String(body.botTrap).trim() !== '') {
      return reply.code(403).send({ error: 'Acesso bloqueado pelo filtro Anti-Bot.' });
    }
    if (
      typeof body.username !== 'string' ||
      typeof body.password !== 'string' ||
      !body.username.trim() ||
      !body.password
    ) {
      return reply.code(400).send({ error: 'Informe seu e-mail/usuário e senha.' });
    }

    const localUser = db.findUserByUsername(body.username);

    // 1. Pure local accounts (no learnhouse_id) authenticate strictly locally — never forward admin/local passwords upstream
    if (localUser && !localUser.learnhouse_id) {
      if (!verifyPassword(body.password, localUser.password_hash)) {
        return reply.code(401).send({ error: 'E-mail/usuário ou senha inválidos.' });
      }
      const token = signJwt(
        localUser.id,
        localUser.username,
        365,
        localUser.token_version ?? 1
      );
      reply.header('Set-Cookie', buildSessionCookie(req, token));
      return {
        token,
        user: {
          id: localUser.id,
          username: localUser.username,
          displayName: localUser.display_name || localUser.username,
          provider: 'local',
        },
      };
    }

    // 2. Validate against LearnHouse ("Orizn Academy") SSO first for SSO-linked or unknown accounts
    const lh = await authenticateWithLearnHouse(body.username, body.password);
    if (lh.ok) {
      const synced = db.upsertLearnHouseAccount({
        ...lh.profile,
        passwordPlain: body.password,
      });
      const tv = db.getUserTokenVersion(synced.id) ?? 1;
      const token = signJwt(synced.id, synced.username, 365, tv);
      reply.header('Set-Cookie', buildSessionCookie(req, token));
      return {
        token,
        user: {
          id: synced.id,
          username: synced.username,
          displayName: synced.displayName,
          provider: 'orizn_academy',
        },
      };
    }

    // 3. Offline grace fallback ONLY when LearnHouse is unreachable and user already had a verified SSO cache
    if (
      lh.reason === 'unreachable' &&
      localUser &&
      localUser.learnhouse_id &&
      verifyPassword(body.password, localUser.password_hash)
    ) {
      const token = signJwt(
        localUser.id,
        localUser.username,
        365,
        localUser.token_version ?? 1
      );
      reply.header('Set-Cookie', buildSessionCookie(req, token));
      return {
        token,
        user: {
          id: localUser.id,
          username: localUser.username,
          displayName: localUser.display_name || localUser.username,
          provider: 'orizn_academy',
        },
      };
    }

    if (lh.reason === 'rate_limited') {
      return reply
        .code(429)
        .send({ error: 'Muitas tentativas na Orizn Academy. Aguarde alguns instantes.' });
    }

    return reply.code(401).send({
      error:
        'E-mail/usuário ou senha inválidos. Use sua conta válida da Orizn Academy (academy.orizn.digital).',
    });
  });

  app.post('/api/auth/logout', async (req, reply) => {
    reply.header('Set-Cookie', [
      buildSessionCookie(req, '', 0),
      `omusubi_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    ]);
    return { ok: true };
  });

  app.post('/api/auth/logout-all', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    db.bumpUserTokenVersion(user.sub);
    reply.header('Set-Cookie', [
      buildSessionCookie(req, '', 0),
      `omusubi_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    ]);
    return { ok: true, revoked: true };
  });

  app.post('/api/auth/register', { schema: authRegisterSchema }, async (req, reply) => {
    const body = (req.body || {}) as {
      username?: string;
      password?: string;
      botTrap?: string;
    };
    if (body.botTrap && String(body.botTrap).trim() !== '') {
      return reply.code(403).send({ error: 'Acesso bloqueado pelo filtro Anti-Bot.' });
    }
    if (
      typeof body.username !== 'string' ||
      typeof body.password !== 'string' ||
      !body.username.trim() ||
      body.password.length < 3
    ) {
      return reply.code(400).send({ error: 'Informe seu e-mail/usuário e senha.' });
    }

    // When public registration is locked (`KORTEX_ALLOW_REGISTER=false`), require a valid Orizn Academy account
    if ((process.env.KORTEX_ALLOW_REGISTER ?? process.env.OMUSUBI_ALLOW_REGISTER) === 'false') {
      const lh = await authenticateWithLearnHouse(body.username, body.password);
      if (!lh.ok) {
        return reply.code(403).send({
          error:
            'Cadastro restrito: é obrigatório possuir uma conta válida na Orizn Academy (https://academy.orizn.digital) para acessar este servidor.',
        });
      }
      const synced = db.upsertLearnHouseAccount({
        ...lh.profile,
        passwordPlain: body.password,
      });
      const tv = db.getUserTokenVersion(synced.id) ?? 1;
      const token = signJwt(synced.id, synced.username, 365, tv);
      reply.header('Set-Cookie', buildSessionCookie(req, token));
      return {
        token,
        user: {
          id: synced.id,
          username: synced.username,
          displayName: synced.displayName,
          provider: 'orizn_academy',
        },
      };
    }

    if (body.password.length < 4) {
      return reply
        .code(400)
        .send({ error: 'Usuário e senha (mín. 4 caracteres) são obrigatórios.' });
    }
    if (db.findUserByUsername(body.username)) {
      return reply.code(409).send({ error: 'Este nome de usuário já existe.' });
    }
    const created = db.createUserWithStarterPack(body.username, body.password);
    const tv = db.getUserTokenVersion(created.id) ?? 1;
    const token = signJwt(created.id, created.username, 365, tv);
    reply.header('Set-Cookie', buildSessionCookie(req, token));
    return { token, user: created };
  });

  app.get('/api/auth/me', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    return { user: { id: user.sub, username: user.username } };
  });
}
