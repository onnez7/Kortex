import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { OmusubiDatabase } from './db.js';
import { getJwtSecret } from './auth.js';
import { registerCoreApiRoutes } from './routes/api.js';
import { registerApkgRoutes } from './routes/apkgRoutes.js';
import { registerAnkiWebRoutes } from './routes/ankiwebRoutes.js';
import { registerSocialRoutes } from './routes/socialRoutes.js';
import { registerShareRoutes } from './routes/shareRoutes.js';
import { registerSecurityAndRateLimits, type RateLimitOptions } from './rateLimiter.js';

export async function createServer(
  options: { dataDir?: string; logger?: boolean; rateLimits?: RateLimitOptions } = {}
): Promise<{
  app: FastifyInstance;
  db: OmusubiDatabase;
}> {
  // Fail fast at startup if production secrets are weak/missing
  getJwtSecret();

  const db = new OmusubiDatabase(options.dataDir);
  const isProd = process.env.NODE_ENV === 'production';
  const trustProxyEnv = (process.env.KORTEX_TRUST_PROXY || process.env.OMUSUBI_TRUST_PROXY || '').trim().toLowerCase();
  const trustProxy = trustProxyEnv === 'false' ? false : trustProxyEnv === 'true' ? true : isProd;

  const loggerOption =
    options.logger === false
      ? false
      : {
          redact: {
            paths: ['req.headers.authorization', 'req.headers.cookie'],
            censor: '[REDACTED]',
          },
          serializers: {
            req(request: { method: string; url: string; hostname?: string }) {
              return {
                method: request.method,
                url: request.url.replace(/([?&]token=)[^&]+/gi, '$1[REDACTED]'),
                hostname: request.hostname,
              };
            },
          },
        };

  const app = Fastify({
    logger: loggerOption,
    trustProxy,
    bodyLimit: 25 * 1024 * 1024, // 25 MB for JSON/sync payloads (chunked APKG overrides to 95 MB)
  });

  app.decorate('kortexDb', db);

  app.setErrorHandler((err, req, reply) => {
    req.log.error({ err, url: req.url.split('?')[0] }, 'Unhandled server error');
    const validation = (
      err as { validation?: Array<{ instancePath?: string; message?: string }> }
    ).validation;
    if (Array.isArray(validation) && validation.length > 0) {
      const details = validation.map((v) =>
        `${v.instancePath || 'body'} ${v.message || 'inválido'}`.trim()
      );
      return reply.code(400).send({
        error: `Dados inválidos na requisição: ${details.slice(0, 3).join('; ')}`,
        details,
      });
    }
    const statusCode =
      typeof (err as { statusCode?: number }).statusCode === 'number' &&
      (err as { statusCode: number }).statusCode >= 400 &&
      (err as { statusCode: number }).statusCode < 500
        ? (err as { statusCode: number }).statusCode
        : 500;
    const message =
      statusCode < 500
        ? err instanceof Error
          ? err.message
          : 'Requisição inválida.'
        : 'Erro interno do servidor.';
    return reply.code(statusCode).send({ error: message });
  });

  registerSecurityAndRateLimits(app, options.rateLimits);

  const extraOrigins = (
    process.env.KORTEX_ALLOWED_ORIGINS ||
    process.env.OMUSUBI_ALLOWED_ORIGINS ||
    ''
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowedOriginSet = new Set([
    'https://anki.orizn.digital',
    'https://kortex.orizn.digital',
    'https://academy.orizn.digital',
    'https://localhost',
    'capacitor://localhost',
    'kortex-app://app',
    'tauri://localhost',
    'http://tauri.localhost',
    'https://tauri.localhost',
    ...(!isProd
      ? [
          'http://localhost',
          'http://localhost:5173',
          'http://localhost:4173',
          'http://127.0.0.1:5173',
          'http://127.0.0.1:3080',
        ]
      : []),
    ...extraOrigins,
  ]);

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (
        allowedOriginSet.has(origin) ||
        (!isProd && /^http:\/\/192\.168\.\d+\.\d+(?::\d+)?$/.test(origin))
      ) {
        return cb(null, true);
      }
      return cb(null, false);
    },
    credentials: true,
  });

  await app.register(multipart, {
    limits: {
      fileSize: 95 * 1024 * 1024,
    },
  });

  // Accept raw binary body (up to 95 MB) for chunked .apkg upload
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: 95 * 1024 * 1024 },
    (_req, body, done) => {
      done(null, body);
    }
  );

  await registerCoreApiRoutes(app, db);
  await registerApkgRoutes(app, db);
  await registerAnkiWebRoutes(app, db);
  await registerSocialRoutes(app, db);
  await registerShareRoutes(app, db);

  // Serve built React PWA frontend in production Docker image when present
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir =
    process.env.KORTEX_WEB_DIST ||
    process.env.OMUSUBI_WEB_DIST ||
    path.resolve(__dirname, '../../web/dist');

  if (fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'Endpoint da API não encontrado.' });
      }
      return reply.sendFile('index.html');
    });
  }

  return { app, db };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const port = Number(process.env.PORT || 3080);
  const host = process.env.HOST || '0.0.0.0';
  createServer({ logger: true })
    .then(async ({ app, db }) => {
      const shutdown = async (signal: string) => {
        app.log.info({ signal }, 'Encerrando Kortex Server com segurança...');
        try {
          await app.close();
        } finally {
          try {
            db.db.close();
          } catch {
            // Ignore close error
          }
          process.exit(0);
        }
      };
      process.once('SIGTERM', () => void shutdown('SIGTERM'));
      process.once('SIGINT', () => void shutdown('SIGINT'));

      await app.listen({ port, host });
      console.log(`Kortex Server rodando em http://${host}:${port}`);
    })
    .catch((err) => {
      console.error('Erro ao iniciar Kortex Server:', err);
      process.exit(1);
    });
}
