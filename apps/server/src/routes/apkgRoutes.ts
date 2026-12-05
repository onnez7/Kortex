import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import type { FastifyInstance } from 'fastify';
import type { ApkgImportResult } from '@kortex/shared';
import type { OmusubiDatabase } from '../db.js';
import { requireAuth } from '../auth.js';
import { importApkgBuffer, importApkgFromFile } from '../apkg/importer.js';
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
async function assembleChunksToFile(sessionDir: string, outFile: string): Promise<void> {
  const entries = await fsp.readdir(sessionDir);
  const partFiles = entries.filter((f) => f.startsWith('part_')).sort();
  if (partFiles.length === 0) {
    throw new Error('Nenhum bloco recebido.');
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
  const uploadSessionBytes = new Map<string, number>();
  const completingSessions = new Set<string>();
  let activeWorkers = 0;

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
          uploadSessionBytes.delete(name);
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
    const part = await req.file();
    if (!part) {
      return reply.code(400).send({ error: 'Envie um arquivo .apkg ou .colpkg válido.' });
    }
    const query = (req.query || {}) as { preserveScheduling?: string; deckPrefix?: string };
    const buffer = await part.toBuffer();
    const result = importApkgBuffer(db, user.sub, buffer, {
      preserveScheduling: query.preserveScheduling !== 'false',
      deckPrefix: query.deckPrefix?.trim() || undefined,
    });
    return result;
  });

  /**
   * Chunked `.apkg` / `.colpkg` Upload Pipeline (Cloudflare Tunnel safe: 10 MB per chunk + Worker Thread)
   */
  app.post('/api/apkg/upload/init', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const uploadId = `up_${crypto.randomUUID().replace(/-/g, '')}`;
    const sessionDir = path.join(db.paths.chunksDir, `${user.sub}_${uploadId}`);
    await fsp.mkdir(sessionDir, { recursive: true });
    return { uploadId, recommendedChunkBytes: 10 * 1024 * 1024 };
  });

  app.post('/api/apkg/upload/chunk', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const query = req.query as { uploadId?: string; index?: string };
    const uploadId = String(query.uploadId || '').replace(/[^a-zA-Z0-9_]/g, '');
    const index = Number(query.index ?? -1);
    if (!uploadId || !Number.isInteger(index) || index < 0 || index >= 1_000_000) {
      return reply.code(400).send({ error: 'uploadId e index inteiros válidos são obrigatórios.' });
    }
    const sessionDir = path.join(db.paths.chunksDir, `${user.sub}_${uploadId}`);
    if (!fs.existsSync(sessionDir)) {
      return reply.code(404).send({ error: 'Sessão de upload não encontrada.' });
    }

    if (!Buffer.isBuffer(req.body)) {
      return reply.code(415).send({ error: 'Envie o bloco como application/octet-stream.' });
    }
    const bodyBuf = req.body;
    const sessionKey = `${user.sub}_${uploadId}`;
    const prevBytes = uploadSessionBytes.get(sessionKey) || 0;
    if (prevBytes + bodyBuf.length > MAX_UPLOAD_SESSION_BYTES) {
      await fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
      uploadSessionBytes.delete(sessionKey);
      return reply.code(413).send({ error: 'Limite máximo de 500 MB por pacote .apkg excedido.' });
    }
    uploadSessionBytes.set(sessionKey, prevBytes + bodyBuf.length);
    const chunkPath = path.join(sessionDir, `part_${String(index).padStart(6, '0')}`);
    await fsp.writeFile(chunkPath, bodyBuf);
    return { ok: true, index, bytes: bodyBuf.length };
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
    if (completingSessions.has(sessionKey)) {
      return reply.code(409).send({ error: 'Finalização deste upload já está em andamento.' });
    }
    completingSessions.add(sessionKey);
    uploadSessionBytes.delete(sessionKey);

    const assembledApkg = path.join(sessionDir, 'assembled.apkg');
    try {
      await assembleChunksToFile(sessionDir, assembledApkg);
    } catch (err) {
      completingSessions.delete(sessionKey);
      await fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'Falha ao montar pacote .apkg.',
      });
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

      const workerUrl = new URL('../apkg/importWorker.js', import.meta.url);
      const worker = new Worker(workerUrl, {
        workerData: {
          dataDir: db.paths.rootDir,
          userId: user.sub,
          apkgPath: assembledApkg,
          sessionDir,
          preserveScheduling: body.preserveScheduling ?? true,
          deckPrefix: body.deckPrefix?.trim() || undefined,
        },
      });

      let released = false;
      const releaseWorker = () => {
        if (!released) {
          released = true;
          activeWorkers = Math.max(0, activeWorkers - 1);
          completingSessions.delete(sessionKey);
        }
      };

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
        if (code !== 0 && job.status === 'processing') {
          job.updatedAt = Date.now();
          job.status = 'error';
          job.error = `Processo de importação encerrou inesperadamente (código ${code}).`;
          void fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
        }
      });

      return { async: true, jobId };
    }

    // Synchronous mode (used by fast in-process tests)
    try {
      const result = importApkgFromFile(db, user.sub, assembledApkg, {
        preserveScheduling: body.preserveScheduling ?? true,
        deckPrefix: body.deckPrefix?.trim() || undefined,
      });
      return result;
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
