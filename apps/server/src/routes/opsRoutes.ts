import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { sanitizeMediaFilename, type OmusubiDatabase } from '../db.js';
import { requireAuth } from '../auth.js';
import { guessMimeType } from '../apkg/importer.js';
import {
  bugReportCreateSchema,
  bugReportStatusSchema,
  cleanMediaSchema,
} from '../schemas.js';

const BLOCKED_MEDIA_EXTENSIONS = new Set([
  '.html', '.htm', '.xhtml', '.shtml', '.mhtml',
  '.js', '.mjs', '.cjs', '.php', '.exe', '.bat', '.cmd', '.sh', '.ps1', '.vbs',
]);

const ALLOWED_DOWNLOAD_EXTENSIONS = new Set([
  '.apk', '.exe', '.msi', '.dmg', '.appimage', '.deb', '.rpm', '.zip', '.ipa',
]);

export async function registerOpsRoutes(
  app: FastifyInstance,
  db: OmusubiDatabase
): Promise<void> {
  let lastManualBackupAt = 0;
  let lastPragmaCheckAt = 0;
  /**
   * Maintenance: Check Media & Check Database
   */
  app.get('/api/maintenance/check-media', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    return db.checkMedia(user.sub);
  });

  app.post('/api/maintenance/clean-media', { schema: cleanMediaSchema }, async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = (req.body || {}) as { filenames?: string[] };
    const removed = db.deleteUnusedMedia(user.sub, body.filenames || []);
    return { removed };
  });

  app.post('/api/maintenance/check-db', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const now = Date.now();
    const canRunPragma = db.isUserAdmin(user.sub) && now - lastPragmaCheckAt >= 60_000;
    if (canRunPragma) {
      lastPragmaCheckAt = now;
    }
    return db.checkDatabaseIntegrity(user.sub, { runPragmaCheck: canRunPragma });
  });

  /**
   * Media Upload & Static Serving (for cards, wallpapers, audio)
   */
  app.post('/api/media', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'Nenhum arquivo enviado.' });
    const cleanFilename = sanitizeMediaFilename(file.filename || '');
    const ext = path.extname(cleanFilename).toLowerCase();
    if (!cleanFilename || BLOCKED_MEDIA_EXTENSIONS.has(ext)) {
      return reply.code(400).send({ error: 'Tipo de arquivo não permitido por segurança.' });
    }
    const buf = await file.toBuffer();
    const meta = db.registerMediaFile(
      user.sub,
      cleanFilename,
      buf,
      file.mimetype || guessMimeType(cleanFilename)
    );
    return { ...meta, url: `/api/media/${encodeURIComponent(meta.filename)}` };
  });

  app.get('/api/media/:filename', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { filename } = req.params as { filename: string };
    let decoded = filename;
    try {
      decoded = decodeURIComponent(filename);
    } catch {
      decoded = filename;
    }
    const safeName = path.basename(decoded);
    const sanitizedName = sanitizeMediaFilename(decoded);
    if (!sanitizedName || safeName === '.' || safeName === '..') {
      return reply.code(400).send({ error: 'Nome de arquivo de mídia inválido.' });
    }
    const userMediaRoot = path.resolve(db.paths.mediaDir, user.sub);
    const primaryPath = path.resolve(userMediaRoot, safeName);
    const fallbackPath = path.resolve(userMediaRoot, sanitizedName);
    const primaryOk =
      primaryPath.startsWith(userMediaRoot + path.sep) &&
      fs.existsSync(primaryPath) &&
      fs.statSync(primaryPath).isFile();
    const fallbackOk =
      fallbackPath.startsWith(userMediaRoot + path.sep) &&
      fs.existsSync(fallbackPath) &&
      fs.statSync(fallbackPath).isFile();
    const resolvedPath = primaryOk ? primaryPath : fallbackOk ? fallbackPath : '';

    if (!resolvedPath) {
      return reply.code(404).send({ error: 'Arquivo de mídia não encontrado.' });
    }

    // Canonicalize via realpathSync so restored symlinks inside /data/media cannot escape userMediaRoot
    let realRoot: string;
    let realFile: string;
    try {
      realRoot = fs.realpathSync(userMediaRoot);
      realFile = fs.realpathSync(resolvedPath);
    } catch {
      return reply.code(404).send({ error: 'Arquivo de mídia não encontrado.' });
    }
    if (!realFile.startsWith(realRoot + path.sep)) {
      return reply.code(403).send({ error: 'Acesso ao arquivo negado.' });
    }

    const stat = fs.statSync(realFile);
    const totalSize = stat.size;
    const mimeType = guessMimeType(realFile);

    reply.header('Content-Type', mimeType);
    reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
    reply.header('Accept-Ranges', 'bytes');
    reply.header('Cache-Control', 'private, max-age=31536000, immutable');

    const rangeHeader = req.headers.range;
    if (rangeHeader && totalSize > 0) {
      const m = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
      if (!m) {
        reply.header('Content-Range', `bytes */${totalSize}`);
        return reply.code(416).send();
      }
      const start = m[1]
        ? Number.parseInt(m[1], 10)
        : Math.max(0, totalSize - Number.parseInt(m[2] || '0', 10));
      const end = m[1] && m[2] ? Math.min(totalSize - 1, Number.parseInt(m[2], 10)) : totalSize - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
        reply.header('Content-Range', `bytes */${totalSize}`);
        return reply.code(416).send();
      }

      reply.code(206);
      reply.header('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      reply.header('Content-Length', String(end - start + 1));
      return reply.send(fs.createReadStream(realFile, { start, end }));
    }

    reply.header('Content-Length', String(totalSize));
    return reply.send(fs.createReadStream(realFile));
  });

  app.post('/api/admin/backup', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    if (!db.isUserAdmin(user.sub)) {
      return reply
        .code(403)
        .send({ error: 'Apenas o administrador pode gerar backups do servidor.' });
    }
    const now = Date.now();
    if (now - lastManualBackupAt < 30_000) {
      return reply.code(429).send({ error: 'Aguarde 30 segundos entre backups manuais.' });
    }
    lastManualBackupAt = now;
    const backupFile = db.createAtomicBackup();
    return {
      ok: true,
      filename: path.basename(backupFile),
      createdAt: now,
    };
  });

  app.post('/api/bug-reports', { schema: bugReportCreateSchema }, async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = (req.body || {}) as {
      category?: string;
      title?: string;
      description?: string;
      pageUrl?: string;
      userAgent?: string;
    };
    const title = String(body.title || '').trim();
    const description = String(body.description || '').trim();
    if (!title || !description) {
      return reply.code(400).send({ error: 'Informe o título e a descrição do erro.' });
    }
    const report = db.createBugReport({
      userId: user.sub,
      username: user.username,
      category: String(body.category || 'bug').slice(0, 40),
      title: title.slice(0, 200),
      description: description.slice(0, 4000),
      pageUrl: String(body.pageUrl || '').slice(0, 500),
      userAgent: String(body.userAgent || '').slice(0, 500),
    });
    return { report };
  });

  app.get('/api/bug-reports', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const isAdmin = db.isUserAdmin(user.sub);
    return {
      isAdmin,
      reports: db.listBugReports(isAdmin ? undefined : user.sub),
    };
  });

  app.patch('/api/bug-reports/:id', { schema: bugReportStatusSchema }, async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    if (!db.isUserAdmin(user.sub)) {
      return reply.code(403).send({ error: 'Apenas o administrador pode alterar o status.' });
    }
    const { id } = req.params as { id: string };
    const body = (req.body || {}) as { status?: string };
    const status = body.status === 'resolved' ? 'resolved' : 'open';
    const updated = db.updateBugReportStatus(id, status);
    if (!updated) {
      return reply.code(404).send({ error: 'Relato não encontrado.' });
    }
    return { ok: true };
  });

  app.delete('/api/bug-reports/:id', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    if (!db.isUserAdmin(user.sub)) {
      return reply.code(403).send({ error: 'Apenas o administrador pode excluir relatos.' });
    }
    const { id } = req.params as { id: string };
    const removed = db.deleteBugReport(id);
    if (!removed) {
      return reply.code(404).send({ error: 'Relato não encontrado.' });
    }
    return { ok: true };
  });

  // ============================================================================
  // PUBLIC APP DOWNLOADS (/api/downloads & /api/downloads/:filename)
  // ============================================================================
  app.get('/api/downloads', async () => {
    const dir = db.paths.downloadsDir;
    if (!fs.existsSync(dir)) return { ok: true, files: [] };

    const entries = fs.readdirSync(dir);
    const files = entries
      .filter((name) => {
        if (name.startsWith('.')) return false;
        const full = path.join(dir, name);
        if (!fs.statSync(full).isFile()) return false;
        const ext = path.extname(name).toLowerCase();
        return ALLOWED_DOWNLOAD_EXTENSIONS.has(ext);
      })
      .map((filename) => {
        const full = path.join(dir, filename);
        const stat = fs.statSync(full);
        const ext = path.extname(filename).toLowerCase();
        let platform: 'android' | 'windows' | 'macos' | 'linux' | 'other' = 'other';
        let label = filename;
        if (ext === '.apk') {
          platform = 'android';
          label = 'Kortex para Android (.apk)';
        } else if (ext === '.exe' || ext === '.msi') {
          platform = 'windows';
          label = `Kortex para Windows (${ext})`;
        } else if (ext === '.dmg') {
          platform = 'macos';
          label = 'Kortex para macOS (.dmg)';
        } else if (ext === '.appimage' || ext === '.deb' || ext === '.rpm') {
          platform = 'linux';
          label = `Kortex para Linux (${ext})`;
        }
        return {
          filename,
          platform,
          label,
          version: '1.0.0',
          sizeBytes: stat.size,
          updatedAt: Math.round(stat.mtimeMs),
          downloadUrl: `/api/downloads/${encodeURIComponent(filename)}`,
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);

    return { ok: true, files };
  });

  app.get('/api/downloads/:filename', async (req, reply) => {
    const { filename } = req.params as { filename: string };
    let decoded = '';
    try {
      decoded = decodeURIComponent(filename || '');
    } catch {
      return reply.code(400).send({ error: 'Nome de arquivo inválido.' });
    }
    const safeName = path.basename(decoded);
    const ext = path.extname(safeName).toLowerCase();
    if (
      !safeName ||
      safeName === '.' ||
      safeName === '..' ||
      safeName.startsWith('.') ||
      safeName !== decoded ||
      !ALLOWED_DOWNLOAD_EXTENSIONS.has(ext)
    ) {
      return reply.code(400).send({ error: 'Nome ou tipo de arquivo inválido.' });
    }
    const downloadsRoot = path.resolve(db.paths.downloadsDir);
    const full = path.resolve(downloadsRoot, safeName);
    if (
      !full.startsWith(downloadsRoot + path.sep) ||
      !fs.existsSync(full) ||
      !fs.statSync(full).isFile()
    ) {
      return reply.code(404).send({ error: 'Arquivo de download não encontrado.' });
    }
    const mime =
      ext === '.apk'
        ? 'application/vnd.android.package-archive'
        : ext === '.msi'
          ? 'application/x-msi'
          : ext === '.exe'
            ? 'application/vnd.microsoft.portable-executable'
            : ext === '.dmg'
              ? 'application/x-apple-diskimage'
              : 'application/octet-stream';
    reply.header('Content-Type', mime);
    reply.header('Content-Disposition', `attachment; filename="${safeName}"`);
    reply.header('Content-Length', String(fs.statSync(full).size));
    return reply.send(fs.createReadStream(full));
  });
}
