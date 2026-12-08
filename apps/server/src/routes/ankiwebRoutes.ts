import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { AnkiWebSyncStatus } from '@kortex/shared';
import { getEncryptionSecret, requireAuth } from '../auth.js';
import { sanitizeMediaFilename, writeFileAtomic, type OmusubiDatabase } from '../db.js';
import { guessMimeType, importApkgFromFile } from '../apkg/importer.js';
import { exportApkgToFile } from '../apkg/exporter.js';
import { ankiwebConnectSchema } from '../schemas.js';

/**
 * Minimum cooldown between manual AnkiWeb sync clicks (60 seconds)
 * to protect the homelab's public IP from rate-limiting on sync.ankiweb.net.
 */
const MANUAL_SYNC_COOLDOWN_MS = 60_000;

function deriveEncryptionKey(): Buffer {
  const secret = getEncryptionSecret();
  return crypto.createHash('sha256').update(`ankiweb-aes256:${secret}`).digest();
}

export function encryptHkey(plainHkey: string): string {
  const key = deriveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plainHkey, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

export function decryptHkey(encoded: string): string {
  const [ivB64, tagB64, dataB64] = encoded.split('.');
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error('Credencial AnkiWeb corrompida.');
  }
  const key = deriveEncryptionKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64, 'base64')
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return dec.toString('utf8');
}

function resolvePythonAndWorker(): { pythonBin: string; workerPath: string; exists: boolean } {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const workerCandidates = [
    path.resolve(__dirname, '../../scripts/ankiweb_worker.py'),
    path.resolve(__dirname, '../scripts/ankiweb_worker.py'),
    path.resolve(process.cwd(), 'apps/server/scripts/ankiweb_worker.py'),
  ];
  const workerPath = workerCandidates.find((p) => fs.existsSync(p)) || workerCandidates[0];
  const pythonBin =
    process.env.KORTEX_ANKI_PYTHON ||
    process.env.OMUSUBI_ANKI_PYTHON ||
    (fs.existsSync('/opt/anki-venv/bin/python') ? '/opt/anki-venv/bin/python' : 'python3');

  return {
    pythonBin,
    workerPath,
    exists: fs.existsSync(workerPath),
  };
}

interface WorkerResponse {
  ok: boolean;
  error?: string;
  hkey?: string;
  endpoint?: string;
  newEndpoint?: string;
  apkgPath?: string;
  mediaDir?: string;
}

interface WorkerProgress {
  phase: string;
  checked?: number;
  added?: number;
  removed?: number;
}

interface AnkiWebJobState {
  jobId: string;
  userId: string;
  status: 'processing' | 'done' | 'error';
  phase: string;
  result?: {
    ok: boolean;
    imported: ReturnType<typeof importApkgFromFile>;
    status: AnkiWebSyncStatus;
  };
  error?: string;
  updatedAt: number;
}

function invokeAnkiWebWorker(
  payload: Record<string, unknown>,
  options: { timeoutMs?: number; onProgress?: (progress: WorkerProgress) => void } = {}
): Promise<WorkerResponse> {
  const { pythonBin, workerPath, exists } = resolvePythonAndWorker();
  if (!exists) {
    return Promise.resolve({
      ok: false,
      error: 'Worker AnkiWeb não encontrado no servidor.',
    });
  }

  return new Promise((resolve) => {
    // Only pass minimal safe environment variables to Python worker (never leak JWT/admin secrets!)
    const safeEnv: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      LANG: process.env.LANG || 'C.UTF-8',
      PYTHONUNBUFFERED: '1',
    };
    const child = spawn(pythonBin, [workerPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: safeEnv,
    });

    const MAX_WORKER_OUTPUT_BYTES = 1024 * 1024; // 1 MB cap on stdout/stderr
    let stdout = '';
    let stderr = '';
    let lineBuf = '';
    const progressMarker = '__ANKIWEB_PROGRESS__:';
    const timeoutMs = options.timeoutMs ?? 180_000;

    const killTimer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ ok: false, error: 'Tempo limite excedido ao comunicar com o AnkiWeb.' });
    }, timeoutMs);

    child.stdin.on('error', () => {
      // Prevent unhandled EPIPE crash if worker exits early
    });

    const resultMarker = '__ANKIWEB_JSON__:';
    let lastResultJson: string | null = null;
    const MAX_LINE_BUF = 512 * 1024;

    const processLine = (rawLine: string) => {
      const resIdx = rawLine.indexOf(resultMarker);
      if (resIdx !== -1) {
        const candidate = rawLine.slice(resIdx + resultMarker.length).trim();
        if (candidate) lastResultJson = candidate;
      }
      const progIdx = rawLine.indexOf(progressMarker);
      if (progIdx !== -1 && options.onProgress) {
        try {
          const parsed = JSON.parse(rawLine.slice(progIdx + progressMarker.length).trim()) as WorkerProgress;
          if (parsed.phase) options.onProgress(parsed);
        } catch {
          // Ignore malformed progress line
        }
      }
    };

    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      if (stdout.length < MAX_WORKER_OUTPUT_BYTES) {
        stdout += text.slice(0, MAX_WORKER_OUTPUT_BYTES - stdout.length);
      }
      lineBuf += text;
      const lines = lineBuf.split('\n');
      lineBuf = lines.pop() ?? '';
      if (lineBuf.length > MAX_LINE_BUF) {
        lineBuf = lineBuf.slice(-MAX_LINE_BUF);
      }
      for (const rawLine of lines) {
        processLine(rawLine);
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_WORKER_OUTPUT_BYTES) {
        stderr += chunk.toString('utf8').slice(0, MAX_WORKER_OUTPUT_BYTES - stderr.length);
      }
    });
    child.on('error', (err) => {
      clearTimeout(killTimer);
      resolve({
        ok: false,
        error: `Motor Python Anki indisponível (${err.message}). No Docker de produção ele é instalado automaticamente.`,
      });
    });
    child.on('close', () => {
      clearTimeout(killTimer);
      if (lineBuf.trim()) {
        processLine(lineBuf);
      }
      if (lastResultJson) {
        try {
          resolve(JSON.parse(lastResultJson) as WorkerResponse);
          return;
        } catch {
          // Fall through
        }
      }
      const idx = stdout.lastIndexOf(resultMarker);
      if (idx !== -1) {
        const jsonLine = stdout.slice(idx + resultMarker.length).trim().split('\n')[0];
        try {
          resolve(JSON.parse(jsonLine) as WorkerResponse);
          return;
        } catch {
          // Fall through
        }
      }
      resolve({
        ok: false,
        error: 'Resposta inesperada do motor de sincronização AnkiWeb.',
      });
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

function syncMediaDirToUserStore(
  db: OmusubiDatabase,
  userId: string,
  sourceMediaDir: string,
  onProgress?: (phase: string) => void
): number {
  if (!sourceMediaDir || !fs.existsSync(sourceMediaDir)) return 0;

  const entries = fs.readdirSync(sourceMediaDir, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && !e.name.endsWith('.db2') && !e.name.endsWith('.sqlite'))
    .map((e) => e.name);
  if (files.length === 0) return 0;

  const userMediaDir = path.join(db.paths.mediaDir, userId);
  fs.mkdirSync(userMediaDir, { recursive: true });

  const stmtMedia = db.db.prepare(`
    INSERT INTO media_files (user_id, filename, sha1, size, mime_type, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, filename) DO UPDATE SET
      sha1 = excluded.sha1,
      size = excluded.size,
      mime_type = excluded.mime_type,
      updated_at = excluded.updated_at
  `);

  const now = Date.now();
  const BATCH_SIZE = 500;
  let syncedCount = 0;

  for (let i = 0; i < files.length; i += BATCH_SIZE) {
    const chunk = files.slice(i, i + BATCH_SIZE);
    onProgress?.(
      `Copiando e indexando áudios/mídias (${Math.min(i + chunk.length, files.length)}/${files.length})...`
    );

    const rows: Array<{ safeName: string; sha1: string; size: number; mime: string }> = [];
    for (const origName of chunk) {
      const safeName = sanitizeMediaFilename(origName);
      if (!safeName) continue;

      const srcPath = path.join(sourceMediaDir, origName);
      const resolvedUserDir = path.resolve(userMediaDir);
      const dstPath = path.resolve(resolvedUserDir, safeName);
      if (!dstPath.startsWith(resolvedUserDir + path.sep)) continue;
      let srcStat: fs.Stats;
      try {
        srcStat = fs.statSync(srcPath);
      } catch {
        continue;
      }

      const srcBuf = fs.readFileSync(srcPath);
      const sha1 = crypto.createHash('sha1').update(srcBuf).digest('hex');

      let dstMatches = false;
      try {
        const dstStat = fs.statSync(dstPath);
        if (dstStat.size === srcStat.size) {
          const existingRow = db.db
            .prepare('SELECT sha1 FROM media_files WHERE user_id = ? AND filename = ?')
            .get(userId, safeName) as { sha1?: string } | undefined;
          if (existingRow?.sha1 === sha1) dstMatches = true;
        }
      } catch {
        // Destination file does not exist yet
      }

      if (!dstMatches) {
        writeFileAtomic(dstPath, srcBuf);
      }

      rows.push({
        safeName,
        sha1,
        size: srcStat.size,
        mime: guessMimeType(safeName),
      });
    }

    if (rows.length > 0) {
      db.transaction(() => {
        for (const r of rows) {
          stmtMedia.run(userId, r.safeName, r.sha1, r.size, r.mime, now);
          syncedCount += 1;
        }
      });
    }
  }

  return syncedCount;
}

export async function registerAnkiWebRoutes(
  app: FastifyInstance,
  db: OmusubiDatabase
): Promise<void> {
  // Per-user lock + max 2 concurrent server-wide AnkiWeb syncs so 1 user cannot DoS others
  const syncInFlightUsers = new Set<string>();
  const ankiWebJobs = new Map<string, AnkiWebJobState>();

  const cleanupJobsTimer = setInterval(() => {
    const cutoff = Date.now() - 30 * 60_000;
    for (const [id, job] of ankiWebJobs.entries()) {
      if (job.updatedAt < cutoff && job.status !== 'processing') {
        ankiWebJobs.delete(id);
      }
    }
  }, 120_000);
  cleanupJobsTimer.unref?.();

  app.addHook('onClose', async () => {
    clearInterval(cleanupJobsTimer);
  });

  const getCredRow = (userId: string) =>
    db.db
      .prepare(
        'SELECT user_id, ankiweb_username, encrypted_hkey, endpoint, last_sync_at, last_direction FROM ankiweb_credentials WHERE user_id = ?'
      )
      .get(userId) as
      | {
          user_id: string;
          ankiweb_username: string;
          encrypted_hkey: string;
          endpoint: string;
          last_sync_at: number;
          last_direction: 'pull' | 'push' | '';
        }
      | undefined;

  const buildStatus = (userId: string): AnkiWebSyncStatus => {
    const row = getCredRow(userId);
    const now = Date.now();
    const elapsed = row ? now - row.last_sync_at : MANUAL_SYNC_COOLDOWN_MS;
    const cooldownRemainingSec =
      row && row.last_sync_at > 0 && elapsed < MANUAL_SYNC_COOLDOWN_MS
        ? Math.ceil((MANUAL_SYNC_COOLDOWN_MS - elapsed) / 1000)
        : 0;
    const { exists } = resolvePythonAndWorker();
    return {
      connected: Boolean(row),
      username: row?.ankiweb_username || '',
      lastSyncAt: row?.last_sync_at || 0,
      lastDirection: row?.last_direction || '',
      cooldownRemainingSec,
      availableOnServer: exists,
    };
  };

  app.get('/api/ankiweb/status', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    return buildStatus(user.sub);
  });

  app.post('/api/ankiweb/connect', { schema: ankiwebConnectSchema }, async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;

    const body = (req.body || {}) as { username?: string; password?: string; mockHkeyForTest?: string };
    if (!body.username?.trim() || !body.password) {
      return reply.code(400).send({ error: 'Informe seu e-mail e senha do AnkiWeb.' });
    }

    // Allow deterministic offline unit-testing only when OMUSUBI_TEST_ANKIWEB=1
    if (process.env.OMUSUBI_TEST_ANKIWEB === '1' && body.mockHkeyForTest) {
      const now = Date.now();
      db.db
        .prepare(`
          INSERT INTO ankiweb_credentials (user_id, ankiweb_username, encrypted_hkey, endpoint, last_sync_at, last_direction, updated_at)
          VALUES (?, ?, ?, '', ?, 'pull', ?)
          ON CONFLICT(user_id) DO UPDATE SET
            ankiweb_username = excluded.ankiweb_username,
            encrypted_hkey = excluded.encrypted_hkey,
            last_sync_at = excluded.last_sync_at,
            updated_at = excluded.updated_at
        `)
        .run(user.sub, body.username.trim(), encryptHkey(body.mockHkeyForTest), now, now);
      return buildStatus(user.sub);
    }

    const res = await invokeAnkiWebWorker({
      action: 'login',
      username: body.username.trim(),
      password: body.password,
    });

    if (!res.ok || !res.hkey) {
      return reply.code(401).send({ error: res.error || 'Falha ao autenticar no AnkiWeb.' });
    }

    const now = Date.now();
    db.db
      .prepare(`
        INSERT INTO ankiweb_credentials (user_id, ankiweb_username, encrypted_hkey, endpoint, last_sync_at, last_direction, updated_at)
        VALUES (?, ?, ?, ?, 0, '', ?)
        ON CONFLICT(user_id) DO UPDATE SET
          ankiweb_username = excluded.ankiweb_username,
          encrypted_hkey = excluded.encrypted_hkey,
          endpoint = excluded.endpoint,
          updated_at = excluded.updated_at
      `)
      .run(user.sub, body.username.trim(), encryptHkey(res.hkey), res.endpoint || '', now);

    return buildStatus(user.sub);
  });

  app.delete('/api/ankiweb/disconnect', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    db.db.prepare('DELETE FROM ankiweb_credentials WHERE user_id = ?').run(user.sub);
    const stagingDir = path.join(db.paths.rootDir, 'ankiweb', user.sub);
    if (fs.existsSync(stagingDir)) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    }
    return buildStatus(user.sub);
  });

  app.get('/api/ankiweb/job/:jobId', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { jobId } = req.params as { jobId: string };
    const job = ankiWebJobs.get(jobId);
    if (!job || job.userId !== user.sub) {
      return reply.code(404).send({ error: 'Tarefa AnkiWeb não encontrada.' });
    }
    return {
      jobId: job.jobId,
      status: job.status,
      phase: job.phase,
      result: job.result,
      error: job.error,
    };
  });

  /**
   * Manual Pull from AnkiWeb -> Omusubi (Button-triggered ONLY, 60s cooldown)
   */
  app.post('/api/ankiweb/pull', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;

    const cred = getCredRow(user.sub);
    if (!cred) {
      return reply.code(400).send({ error: 'Conecte sua conta do AnkiWeb primeiro.' });
    }

    const now = Date.now();
    if (cred.last_sync_at > 0 && now - cred.last_sync_at < MANUAL_SYNC_COOLDOWN_MS) {
      const waitSec = Math.ceil((MANUAL_SYNC_COOLDOWN_MS - (now - cred.last_sync_at)) / 1000);
      reply.header('Retry-After', String(waitSec));
      return reply.code(429).send({
        error: `Sincronização manual em resfriamento: aguarde ${waitSec}s para proteger o IP do servidor.`,
      });
    }

    if (syncInFlightUsers.has(user.sub) || syncInFlightUsers.size >= 2) {
      return reply
        .code(429)
        .send({ error: 'Outra sincronização manual com o AnkiWeb está em andamento. Aguarde alguns segundos.' });
    }

    const body = (req.body || {}) as { async?: boolean };
    syncInFlightUsers.add(user.sub);

    const executePull = async (onPhase?: (phase: string) => void) => {
      let downloadedApkgPath: string | undefined;
      try {
        const hkey = decryptHkey(cred.encrypted_hkey);
        const stagingDir = path.join(db.paths.rootDir, 'ankiweb', user.sub);
        fs.mkdirSync(stagingDir, { recursive: true });

        onPhase?.('Conectando ao servidor AnkiWeb...');
        const workerRes = await invokeAnkiWebWorker(
          {
            action: 'pull',
            stagingDir,
            hkey,
            endpoint: cred.endpoint || '',
          },
          {
            timeoutMs: 30 * 60_000,
            onProgress: (p) => onPhase?.(p.phase),
          }
        );

        if (!workerRes.ok || !workerRes.apkgPath || !fs.existsSync(workerRes.apkgPath)) {
          throw new Error(workerRes.error || 'Não foi possível baixar a coleção do AnkiWeb.');
        }
        downloadedApkgPath = workerRes.apkgPath;

        onPhase?.('Importando baralhos, notas e agendamentos...');
        const imported = importApkgFromFile(db, user.sub, workerRes.apkgPath, {
          preserveScheduling: true,
          updateExisting: true,
        });

        const syncedMedia = syncMediaDirToUserStore(
          db,
          user.sub,
          workerRes.mediaDir || path.join(stagingDir, 'collection.media'),
          onPhase
        );

        const finishedAt = Date.now();
        db.db
          .prepare(
            'UPDATE ankiweb_credentials SET last_sync_at = ?, last_direction = ?, endpoint = ?, updated_at = ? WHERE user_id = ?'
          )
          .run(
            finishedAt,
            'pull',
            workerRes.newEndpoint || cred.endpoint || '',
            finishedAt,
            user.sub
          );

        return {
          ok: true,
          imported: {
            ...imported,
            importedMedia: imported.importedMedia + syncedMedia,
          },
          status: buildStatus(user.sub),
        };
      } finally {
        if (downloadedApkgPath) {
          try {
            fs.unlinkSync(downloadedApkgPath);
          } catch {
            // Ignore cleanup
          }
        }
        syncInFlightUsers.delete(user.sub);
      }
    };

    if (body.async) {
      const jobId = `aw_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      const job: AnkiWebJobState = {
        jobId,
        userId: user.sub,
        status: 'processing',
        phase: 'Iniciando sincronização completa com o AnkiWeb...',
        updatedAt: Date.now(),
      };
      ankiWebJobs.set(jobId, job);

      void executePull((phase) => {
        job.phase = phase;
        job.updatedAt = Date.now();
      })
        .then((res) => {
          job.status = 'done';
          job.phase = 'Sincronização AnkiWeb concluída!';
          job.result = res;
          job.updatedAt = Date.now();
        })
        .catch((err) => {
          app.log.error({ err, userId: user.sub, jobId }, 'AnkiWeb pull job failed');
          job.status = 'error';
          job.error = err instanceof Error ? err.message : 'Falha ao baixar coleção do AnkiWeb.';
          job.updatedAt = Date.now();
        });

      return { async: true, jobId };
    }

    try {
      return await executePull();
    } catch (err) {
      return reply
        .code(502)
        .send({ error: err instanceof Error ? err.message : 'Não foi possível baixar a coleção do AnkiWeb.' });
    }
  });

  /**
   * Manual Push from Omusubi -> AnkiWeb (Button-triggered ONLY, 60s cooldown)
   */
  app.post('/api/ankiweb/push', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;

    const cred = getCredRow(user.sub);
    if (!cred) {
      return reply.code(400).send({ error: 'Conecte sua conta do AnkiWeb primeiro.' });
    }

    const now = Date.now();
    if (cred.last_sync_at > 0 && now - cred.last_sync_at < MANUAL_SYNC_COOLDOWN_MS) {
      const waitSec = Math.ceil((MANUAL_SYNC_COOLDOWN_MS - (now - cred.last_sync_at)) / 1000);
      reply.header('Retry-After', String(waitSec));
      return reply.code(429).send({
        error: `Sincronização manual em resfriamento: aguarde ${waitSec}s para proteger o IP do servidor.`,
      });
    }

    if (syncInFlightUsers.has(user.sub) || syncInFlightUsers.size >= 2) {
      return reply
        .code(429)
        .send({ error: 'Outra sincronização manual com o AnkiWeb está em andamento. Aguarde alguns segundos.' });
    }

    const body = (req.body || {}) as { forceFull?: boolean };
    syncInFlightUsers.add(user.sub);
    try {
      const hkey = decryptHkey(cred.encrypted_hkey);
      const stagingDir = path.join(db.paths.rootDir, 'ankiweb', user.sub);
      fs.mkdirSync(stagingDir, { recursive: true });

      const tempPushApkg = path.join(stagingDir, `push-${Date.now()}.apkg`);
      await exportApkgToFile(db, user.sub, undefined, tempPushApkg);

      let workerRes: WorkerResponse;
      try {
        workerRes = await invokeAnkiWebWorker(
          {
            action: 'push',
            stagingDir,
            hkey,
            endpoint: cred.endpoint || '',
            apkgPath: tempPushApkg,
            forceFull: Boolean(body.forceFull),
          },
          { timeoutMs: 30 * 60_000 }
        );
      } finally {
        try {
          fs.unlinkSync(tempPushApkg);
        } catch {
          // Ignore cleanup
        }
      }

      if (!workerRes.ok) {
        return reply
          .code(502)
          .send({ error: workerRes.error || 'Não foi possível enviar a coleção para o AnkiWeb.' });
      }

      const finishedAt = Date.now();
      db.db
        .prepare(
          'UPDATE ankiweb_credentials SET last_sync_at = ?, last_direction = ?, endpoint = ?, updated_at = ? WHERE user_id = ?'
        )
        .run(
          finishedAt,
          'push',
          workerRes.newEndpoint || cred.endpoint || '',
          finishedAt,
          user.sub
        );

      return {
        ok: true,
        status: buildStatus(user.sub),
      };
    } finally {
      syncInFlightUsers.delete(user.sub);
    }
  });
}
