import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import type { FastifyInstance } from 'fastify';
import type { ApkgImportResult } from '@kortex/shared';
import type { OmusubiDatabase } from '../db.js';
import { requireAuth } from '../auth.js';
import { exportApkgToFile } from '../apkg/exporter.js';

interface ImportJobState {
  jobId: string;
  userId: string;
  status: 'processing' | 'done' | 'error';
  pct: number;
  phase: string;
  result?: ApkgImportResult;
  error?: string;
  updatedAt: number;
}

/**
 * Assembles chunk files sequentially on disk without loading all chunks into RAM.
 */
async function assembleChunksToFile(
  sessionDir: string,
  outFile: string,
  maxBytes: number
): Promise<void> {
  const entries = await fsp.readdir(sessionDir);
  const partFiles = entries.filter((f) => f.startsWith('part_')).sort();
  if (partFiles.length === 0) {
    throw new Error('Nenhum bloco recebido.');
  }

  let totalBytes = 0;
  for (const partName of partFiles) {
    const st = await fsp.stat(path.join(sessionDir, partName));
    totalBytes += st.size;
    if (totalBytes > maxBytes) {
      throw new Error('Limite máximo de 500 MB por pacote .apkg excedido.');
    }
  }

  const outHandle = await fsp.open(outFile, 'w');
  const copyBuf = Buffer.allocUnsafe(4 * 1024 * 1024);
  try {
    for (const partName of partFiles) {
      const partPath = path.join(sessionDir, partName);
      const inHandle = await fsp.open(partPath, 'r');
      try {
        let pos = 0;
        while (true) {
          const { bytesRead } = await inHandle.read(copyBuf, 0, copyBuf.length, pos);
          if (bytesRead <= 0) break;
          await outHandle.write(copyBuf, 0, bytesRead);
          pos += bytesRead;
        }
      } finally {
        await inHandle.close();
      }
      await fsp.unlink(partPath).catch(() => {});
    }
  } finally {
    await outHandle.close();
  }
}

export async function registerApkgRoutes(
  app: FastifyInstance,
  db: OmusubiDatabase
): Promise<void> {
  const importJobs = new Map<string, ImportJobState>();

  const MAX_UPLOAD_SESSION_BYTES = 500 * 1024 * 1024; // 500 MB max per APKG upload session
  const MAX_CONCURRENT_WORKERS = 3;
  const MAX_SESSIONS_PER_USER = 2;
  const ASYNC_WORKER_TIMEOUT_MS = 15 * 60_000;
  const uploadSessionChunkBytes = new Map<string, Map<number, number>>();
  const inFlightChunkWrites = new Map<string, number>();
  const pendingInitsByUser = new Map<string, number>();
  const completingSessions = new Set<string>();
  let activeWorkers = 0;

  const getSessionTrackedBytes = (sessionKey: string): Map<number, number> => {
    let m = uploadSessionChunkBytes.get(sessionKey);
    if (!m) {
      m = new Map<number, number>();
      uploadSessionChunkBytes.set(sessionKey, m);
    }
    return m;
  };

  const sumChunkBytes = (chunkMap: Map<number, number>): number => {
    let sum = 0;
    for (const v of chunkMap.values()) sum += v;
    return sum;
  };

  const runWorkerBlocking = (params: {
    userId: string;
    apkgPath: string;
    sessionDir: string;
    preserveScheduling: boolean;
    deckPrefix?: string;
  }): Promise<ApkgImportResult> => {
    if (activeWorkers >= MAX_CONCURRENT_WORKERS) {
      const err = new Error(
        'Servidor ocupado processando outras importações .apkg. Tente novamente em instantes.'
      ) as Error & { statusCode?: number };
      err.statusCode = 429;
      return Promise.reject(err);
    }
    activeWorkers += 1;
    return new Promise((resolve, reject) => {
      let worker: Worker;
      try {
        const workerUrl = new URL('../apkg/importWorker.js', import.meta.url);
        worker = new Worker(workerUrl, {
          workerData: {
            dataDir: db.paths.rootDir,
            userId: params.userId,
            apkgPath: params.apkgPath,
            sessionDir: params.sessionDir,
            preserveScheduling: params.preserveScheduling,
            deckPrefix: params.deckPrefix,
          },
        });
      } catch (err) {
        activeWorkers = Math.max(0, activeWorkers - 1);
        reject(err instanceof Error ? err : new Error('Falha ao iniciar worker de importação.'));
        return;
      }
      let settled = false;
      const cleanup = () => {
        clearTimeout(timeout);
        activeWorkers = Math.max(0, activeWorkers - 1);
      };
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        void worker.terminate();
        reject(new Error('Tempo limite excedido ao importar pacote .apkg.'));
      }, 5 * 60_000);

      worker.on(
        'message',
        (msg: { type: string; result?: ApkgImportResult; error?: string }) => {
          if (settled) return;
          if (msg.type === 'done' && msg.result) {
            settled = true;
            cleanup();
            resolve(msg.result);
          } else if (msg.type === 'error') {
            settled = true;
            cleanup();
            reject(new Error(msg.error || 'Falha ao importar pacote .apkg.'));
          }
        }
      );
      worker.on('error', (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      });
      worker.on('exit', (code) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`Processo de importação encerrou inesperadamente (código ${code}).`));
      });
    });
  };

  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - 30 * 60_000;
    for (const [id, job] of importJobs.entries()) {
      if (job.updatedAt < cutoff && job.status !== 'processing') {
        importJobs.delete(id);
      }
    }
    // Clean up abandoned chunk upload directories older than 2 hours
    const staleChunkCutoff = Date.now() - 2 * 60 * 60_000;
    void fsp.readdir(db.paths.chunksDir).then(async (entries) => {
      for (const name of entries) {
        const dirPath = path.join(db.paths.chunksDir, name);
        const st = await fsp.stat(dirPath).catch(() => null);
        if (st && st.mtimeMs < staleChunkCutoff) {
          await fsp.rm(dirPath, { recursive: true, force: true }).catch(() => {});
          uploadSessionChunkBytes.delete(name);
          inFlightChunkWrites.delete(name);
        }
      }
    }).catch(() => {});
  }, 120_000);
  cleanupTimer.unref?.();

  app.addHook('onClose', async () => {
    clearInterval(cleanupTimer);
  });

  /**
   * Direct single-request `.apkg` / `.colpkg` upload
   */
  app.post('/api/apkg/import', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    if (activeWorkers >= MAX_CONCURRENT_WORKERS) {
      return reply.code(429).send({
        error: 'Servidor ocupado processando outras importações .apkg. Tente novamente em instantes.',
      });
    }
    const part = await req.file();
    if (!part) {
      return reply.code(400).send({ error: 'Envie um arquivo .apkg ou .colpkg válido.' });
    }
    const query = (req.query || {}) as { preserveScheduling?: string; deckPrefix?: string };
    const buffer = await part.toBuffer();
    const sessionDir = path.join(
      db.paths.chunksDir,
      `${user.sub}_direct_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
    );
    const apkgPath = path.join(sessionDir, 'direct.apkg');
    await fsp.mkdir(sessionDir, { recursive: true });
    await fsp.writeFile(apkgPath, buffer);
    try {
      return await runWorkerBlocking({
        userId: user.sub,
        apkgPath,
        sessionDir,
        preserveScheduling: query.preserveScheduling !== 'false',
        deckPrefix: query.deckPrefix?.trim() || undefined,
      });
    } finally {
      await fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  /**
   * Chunked `.apkg` / `.colpkg` Upload Pipeline (Cloudflare Tunnel safe: 10 MB per chunk + Worker Thread)
   */
  app.post('/api/apkg/upload/init', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const prevPending = pendingInitsByUser.get(user.sub) || 0;
    if (prevPending >= MAX_SESSIONS_PER_USER) {
      return reply.code(429).send({
        error: 'Limite de uploads simultâneos atingido. Conclua ou aguarde os envios em andamento.',
      });
    }
    pendingInitsByUser.set(user.sub, prevPending + 1);
    try {
      const entries = await fsp.readdir(db.paths.chunksDir).catch(() => []);
      const activeForUser = entries.filter((name) => name.startsWith(`${user.sub}_up_`));
      if (activeForUser.length + prevPending >= MAX_SESSIONS_PER_USER) {
        return reply.code(429).send({
          error: 'Limite de uploads simultâneos atingido. Conclua ou aguarde os envios em andamento.',
        });
      }
      const uploadId = `up_${crypto.randomUUID().replace(/-/g, '')}`;
      const sessionDir = path.join(db.paths.chunksDir, `${user.sub}_${uploadId}`);
      await fsp.mkdir(sessionDir, { recursive: true });
      uploadSessionChunkBytes.set(`${user.sub}_${uploadId}`, new Map());
      return { uploadId, recommendedChunkBytes: 10 * 1024 * 1024 };
    } finally {
      const rem = (pendingInitsByUser.get(user.sub) || 1) - 1;
      if (rem <= 0) pendingInitsByUser.delete(user.sub);
      else pendingInitsByUser.set(user.sub, rem);
    }
  });

  // Encapsulated plugin: authenticates BEFORE Fastify buffers up to 95 MB of raw binary chunk body
  await app.register(async (chunkApp) => {
    chunkApp.addHook('onRequest', async (req, reply) => {
      const user = requireAuth(req, reply);
      if (!user) return reply;
    });

    chunkApp.addContentTypeParser(
      'application/octet-stream',
      { parseAs: 'buffer', bodyLimit: 95 * 1024 * 1024 },
      (_req, body, done) => {
        done(null, body);
      }
    );

    chunkApp.post('/api/apkg/upload/chunk', async (req, reply) => {
      const user = requireAuth(req, reply);
      if (!user) return;
      const query = req.query as { uploadId?: string; index?: string };
      const uploadId = String(query.uploadId || '').replace(/[^a-zA-Z0-9_]/g, '');
      const index = Number(query.index ?? -1);
      if (!uploadId || !Number.isInteger(index) || index < 0 || index >= 1_000_000) {
        return reply.code(400).send({ error: 'uploadId e index inteiros válidos são obrigatórios.' });
      }
      const sessionKey = `${user.sub}_${uploadId}`;
      if (completingSessions.has(sessionKey)) {
        return reply.code(409).send({ error: 'Finalização deste upload já está em andamento.' });
      }
      const sessionDir = path.join(db.paths.chunksDir, sessionKey);
      if (!fs.existsSync(sessionDir)) {
        return reply.code(404).send({ error: 'Sessão de upload não encontrada.' });
      }

      if (!Buffer.isBuffer(req.body)) {
        return reply.code(415).send({ error: 'Envie o bloco como application/octet-stream.' });
      }
      const bodyBuf = req.body;
      const chunkMap = getSessionTrackedBytes(sessionKey);
      // Re-seed from disk if server restarted while session directory remained
      if (chunkMap.size === 0) {
        const existingFiles = await fsp.readdir(sessionDir).catch(() => []);
        for (const name of existingFiles) {
          if (!name.startsWith('part_')) continue;
          const idxNum = Number.parseInt(name.slice(5), 10);
          if (!Number.isInteger(idxNum)) continue;
          const st = await fsp.stat(path.join(sessionDir, name)).catch(() => null);
          if (st?.isFile()) chunkMap.set(idxNum, st.size);
        }
      }
      const prevChunkSize = chunkMap.get(index) || 0;
      const nextTotal = sumChunkBytes(chunkMap) - prevChunkSize + bodyBuf.length;
      if (nextTotal > MAX_UPLOAD_SESSION_BYTES) {
        await fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
        uploadSessionChunkBytes.delete(sessionKey);
        return reply.code(413).send({ error: 'Limite máximo de 500 MB por pacote .apkg excedido.' });
      }
      chunkMap.set(index, bodyBuf.length);
      const chunkPath = path.join(sessionDir, `part_${String(index).padStart(6, '0')}`);
      inFlightChunkWrites.set(sessionKey, (inFlightChunkWrites.get(sessionKey) || 0) + 1);
      try {
        await fsp.writeFile(chunkPath, bodyBuf);
      } finally {
        const rem = (inFlightChunkWrites.get(sessionKey) || 1) - 1;
        if (rem <= 0) inFlightChunkWrites.delete(sessionKey);
        else inFlightChunkWrites.set(sessionKey, rem);
      }
      return { ok: true, index, bytes: bodyBuf.length };
    });
  });

  app.post('/api/apkg/upload/complete', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = (req.body || {}) as {
      uploadId?: string;
      preserveScheduling?: boolean;
      deckPrefix?: string;
      async?: boolean;
    };
    const uploadId = String(body.uploadId || '').replace(/[^a-zA-Z0-9_]/g, '');
    const sessionKey = `${user.sub}_${uploadId}`;
    const sessionDir = path.join(db.paths.chunksDir, sessionKey);
    if (!uploadId || !fs.existsSync(sessionDir)) {
      return reply.code(404).send({ error: 'Sessão de upload não encontrada.' });
    }
    if ((inFlightChunkWrites.get(sessionKey) || 0) > 0) {
      return reply.code(409).send({ error: 'Ainda há blocos sendo gravados neste upload. Tente novamente.' });
    }
    if (completingSessions.has(sessionKey)) {
      return reply.code(409).send({ error: 'Finalização deste upload já está em andamento.' });
    }
    completingSessions.add(sessionKey);

    const assembledApkg = path.join(sessionDir, 'assembled.apkg');
    try {
      await assembleChunksToFile(sessionDir, assembledApkg, MAX_UPLOAD_SESSION_BYTES);
    } catch (err) {
      completingSessions.delete(sessionKey);
      await fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'Falha ao montar pacote .apkg.',
      });
    } finally {
      uploadSessionChunkBytes.delete(sessionKey);
    }

    // Background Worker Thread mode: returns immediately in <15ms so Fastify & Cloudflare Tunnel NEVER timeout (502)!
    if (body.async) {
      if (activeWorkers >= MAX_CONCURRENT_WORKERS) {
        completingSessions.delete(sessionKey);
        await fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
        return reply.code(429).send({
          error: 'Servidor ocupado processando outras importações .apkg. Tente novamente em instantes.',
        });
      }
      activeWorkers += 1;
      const jobId = `imp_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      const job: ImportJobState = {
        jobId,
        userId: user.sub,
        status: 'processing',
        pct: 82,
        phase: 'Extraindo cartões e mídias em segundo plano...',
        updatedAt: Date.now(),
      };
      importJobs.set(jobId, job);

      let worker: Worker;
      try {
        const workerUrl = new URL('../apkg/importWorker.js', import.meta.url);
        worker = new Worker(workerUrl, {
          workerData: {
            dataDir: db.paths.rootDir,
            userId: user.sub,
            apkgPath: assembledApkg,
            sessionDir,
            preserveScheduling: body.preserveScheduling ?? true,
            deckPrefix: body.deckPrefix?.trim() || undefined,
          },
        });
      } catch (err) {
        activeWorkers = Math.max(0, activeWorkers - 1);
        completingSessions.delete(sessionKey);
        job.status = 'error';
        job.updatedAt = Date.now();
        job.error = err instanceof Error ? err.message : 'Falha ao iniciar worker de importação.';
        await fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
        return reply.code(500).send({ error: job.error });
      }

      let released = false;
      let asyncTimeout: ReturnType<typeof setTimeout> | null = null;
      const releaseWorker = () => {
        if (!released) {
          released = true;
          if (asyncTimeout) {
            clearTimeout(asyncTimeout);
            asyncTimeout = null;
          }
          activeWorkers = Math.max(0, activeWorkers - 1);
          completingSessions.delete(sessionKey);
        }
      };

      asyncTimeout = setTimeout(() => {
        if (job.status === 'processing') {
          job.updatedAt = Date.now();
          job.status = 'error';
          job.error = 'Tempo limite excedido (15 min) ao importar pacote .apkg.';
        }
        releaseWorker();
        void worker.terminate();
        void fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
      }, ASYNC_WORKER_TIMEOUT_MS);

      worker.on('message', (msg: { type: string; pct?: number; phase?: string; result?: ApkgImportResult; error?: string }) => {
        job.updatedAt = Date.now();
        if (msg.type === 'progress') {
          if (typeof msg.pct === 'number') job.pct = msg.pct;
          if (msg.phase) job.phase = msg.phase;
        } else if (msg.type === 'done' && msg.result) {
          job.status = 'done';
          job.pct = 100;
          job.phase = 'Importação concluída!';
          job.result = msg.result;
          releaseWorker();
        } else if (msg.type === 'error') {
          job.status = 'error';
          job.error = msg.error || 'Falha ao importar pacote .apkg.';
          releaseWorker();
        }
      });

      worker.on('error', (err) => {
        job.updatedAt = Date.now();
        job.status = 'error';
        job.error = err.message || 'Erro interno na thread de importação.';
        releaseWorker();
        void fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
      });

      worker.on('exit', (code) => {
        releaseWorker();
        if (job.status === 'processing') {
          job.updatedAt = Date.now();
          job.status = 'error';
          job.error = `Processo de importação encerrou inesperadamente (código ${code}).`;
          void fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
        }
      });

      return { async: true, jobId };
    }

    // Non-async mode still offloads SQLite/ZIP parsing to bounded Worker Thread so event loop stays responsive
    try {
      return await runWorkerBlocking({
        userId: user.sub,
        apkgPath: assembledApkg,
        sessionDir,
        preserveScheduling: body.preserveScheduling ?? true,
        deckPrefix: body.deckPrefix?.trim() || undefined,
      });
    } finally {
      completingSessions.delete(sessionKey);
      await fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  app.get('/api/apkg/upload/status/:jobId', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { jobId } = req.params as { jobId: string };
    const job = importJobs.get(jobId);
    if (!job || job.userId !== user.sub) {
      return reply.code(404).send({ error: 'Tarefa de importação não encontrada.' });
    }
    return {
      jobId: job.jobId,
      status: job.status,
      pct: job.pct,
      phase: job.phase,
      result: job.result,
      error: job.error,
    };
  });

  /**
   * Export deck or full collection as `.apkg` or `.colpkg`
   */
  app.get('/api/apkg/export', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const query = (req.query || {}) as { deckId?: string; format?: string };
    const { filePath, filename, cleanup } = await exportApkgToFile(db, user.sub, query.deckId);
    try {
      const stat = fs.statSync(filePath);
      const outName =
        query.format === 'colpkg' ? filename.replace(/\.apkg$/i, '.colpkg') : filename;
      reply.header('Content-Type', 'application/octet-stream');
      reply.header('Content-Length', stat.size);
      reply.header('Content-Disposition', `attachment; filename="${outName}"`);
      const stream = fs.createReadStream(filePath);
      stream.once('close', cleanup);
      stream.once('error', cleanup);
      return reply.send(stream);
    } catch (err) {
      cleanup();
      throw err;
    }
  });
}
