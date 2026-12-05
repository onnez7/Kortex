import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  applyCardReview,
  awardGamificationProgress,
  computeFullAnkiStats,
  resolveDeckConfig,
  type CardFlag,
  type Deck,
  type DeckConfig,
  type HashiNote,
  type Notetype,
  type ReviewRating,
  type SyncPullResponse,
  type SyncPushRequest,
  type UserSettings,
} from '@kortex/shared';
import { sanitizeMediaFilename, type OmusubiDatabase } from '../db.js';
import { requireAuth, signJwt, verifyPassword } from '../auth.js';
import { guessMimeType } from '../apkg/importer.js';
import { authenticateWithLearnHouse } from '../learnhouse.js';

const SESSION_MAX_AGE_SECONDS = 365 * 86_400;
const BLOCKED_MEDIA_EXTENSIONS = new Set([
  '.html', '.htm', '.xhtml', '.shtml', '.mhtml',
  '.js', '.mjs', '.cjs', '.php', '.exe', '.bat', '.cmd', '.sh', '.ps1', '.vbs',
]);
const ALLOWED_DOWNLOAD_EXTENSIONS = new Set(['.apk', '.exe', '.msi', '.dmg', '.appimage', '.deb', '.rpm', '.zip', '.ipa']);
let lastManualBackupAt = 0;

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

function isAdminUsername(username: string): boolean {
  const configured =
    process.env.KORTEX_ADMIN_USERS ||
    process.env.OMUSUBI_ADMIN_USERS ||
    process.env.KORTEX_ADMIN_USER ||
    process.env.OMUSUBI_ADMIN_USER ||
    'admin';
  const adminSet = new Set(
    configured
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  return adminSet.has(username.trim().toLowerCase());
}

export async function registerCoreApiRoutes(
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

  app.post('/api/auth/login', async (req, reply) => {
    const body = (req.body || {}) as {
      username?: string;
      password?: string;
      botTrap?: string;
    };
    if (body.botTrap && String(body.botTrap).trim() !== '') {
      return reply.code(403).send({ error: 'Acesso bloqueado pelo filtro Anti-Bot.' });
    }
    if (typeof body.username !== 'string' || typeof body.password !== 'string' || !body.username.trim() || !body.password) {
      return reply.code(400).send({ error: 'Informe seu e-mail/usuário e senha.' });
    }

    const localUser = db.findUserByUsername(body.username);

    // 1. Pure local accounts (no learnhouse_id) authenticate directly against local scrypt hash
    if (localUser && !localUser.learnhouse_id && verifyPassword(body.password, localUser.password_hash)) {
      const token = signJwt(localUser.id, localUser.username);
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
      const token = signJwt(synced.id, synced.username);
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
      const token = signJwt(localUser.id, localUser.username);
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

  app.post('/api/auth/register', async (req, reply) => {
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
      const token = signJwt(synced.id, synced.username);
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
    const token = signJwt(created.id, created.username);
    reply.header('Set-Cookie', buildSessionCookie(req, token));
    return { token, user: created };
  });

  app.get('/api/auth/me', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    return { user: { id: user.sub, username: user.username } };
  });

  const cleanupStrayReadyDecksServer = (userId: string) => {
    const strayNames = new Set([
      'entrada',
      'aquecimento',
      'hoje',
      'desacelerar',
      'onigiri ready — inbox',
      'onigiri ready — warm up',
      'onigiri ready — today',
      'onigiri ready — cool-down',
    ]);
    const allDecks = db.getDecks(userId);
    const stray = allDecks.filter(
      (d) =>
        !d.deleted &&
        d.isFiltered &&
        (strayNames.has(d.name.trim().toLowerCase()) || d.name.startsWith('Tag: '))
    );
    if (stray.length === 0) return;

    const fallbackDeckId = allDecks.find((d) => !d.deleted && !d.isFiltered)?.id || 'deck-welcome';
    const now = Date.now();
    db.transaction(() => {
      const strayIds = new Set(stray.map((d) => d.id));
      for (const c of db.getCards(userId)) {
        if (!c.deleted && strayIds.has(c.deckId)) {
          db.upsertCard(userId, {
            ...c,
            deckId: c.originalDeckId || fallbackDeckId,
            due: c.originalDue ?? c.due,
            originalDeckId: null,
            originalDue: null,
            updatedAt: now,
            usn: 0,
          });
        }
      }
      for (const sd of stray) {
        db.upsertDeck(userId, { ...sd, deleted: true, updatedAt: now, usn: 0 });
      }
    });
  };

  app.get('/api/bootstrap', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    cleanupStrayReadyDecksServer(user.sub);
    return {
      serverUsn: db.getCurrentUsn(user.sub),
      decks: db.getDecks(user.sub).filter((d) => !d.deleted),
      deckConfigs: db.getDeckConfigs(user.sub).filter((c) => !c.deleted),
      notetypes: db.getNotetypes(user.sub).filter((nt) => !nt.deleted),
      notes: db.getNotes(user.sub).filter((n) => !n.deleted),
      cards: db.getCards(user.sub).filter((c) => !c.deleted),
      hashiNotes: db.getHashiNotes(user.sub).filter((h) => !h.deleted),
      settings: db.getSettings(user.sub),
      stats: db.computeDashboardStats(user.sub),
    };
  });

  app.get('/api/stats', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    return db.computeDashboardStats(user.sub);
  });

  app.get('/api/stats/full', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const query = (req.query || {}) as { deckId?: string; rangeDays?: string };
    const parsedDays = Number(query.rangeDays || 30);
    const rangeDays = ([30, 90, 365, 9999].includes(parsedDays) ? parsedDays : 30) as
      | 30
      | 90
      | 365
      | 9999;
    return computeFullAnkiStats({
      cards: db.getCards(user.sub),
      notes: db.getNotes(user.sub),
      decks: db.getDecks(user.sub),
      revlogs: db.getRevlogs(user.sub),
      scopeDeckId: query.deckId || null,
      rangeDays,
    });
  });

  app.get('/api/deck-configs', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    return { deckConfigs: db.getDeckConfigs(user.sub).filter((c) => !c.deleted) };
  });

  app.post('/api/deck-configs', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = (req.body || {}) as Partial<DeckConfig> & { name?: string };
    if (!body.name?.trim()) {
      return reply.code(400).send({ error: 'Nome do preset é obrigatório.' });
    }
    const saved = db.upsertDeckConfig(user.sub, {
      ...(body as DeckConfig),
      id: body.id || `preset_${crypto.randomUUID().slice(0, 10)}`,
      name: body.name.trim(),
      updatedAt: Date.now(),
      usn: 0,
    });
    return { deckConfig: saved };
  });

  app.post('/api/notetypes', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = (req.body || {}) as Partial<Notetype>;
    if (!body.name?.trim() || !Array.isArray(body.fields) || !Array.isArray(body.templates)) {
      return reply.code(400).send({ error: 'Informe nome, campos e templates do modelo.' });
    }
    const saved = db.upsertNotetype(user.sub, {
      id: body.id || `nt_${crypto.randomUUID().slice(0, 10)}`,
      name: body.name.trim(),
      kind: body.kind || 'normal',
      css: body.css || '',
      fields: body.fields,
      templates: body.templates,
      deleted: Boolean(body.deleted),
      updatedAt: Date.now(),
      usn: 0,
    });
    return { notetype: saved };
  });

  app.post('/api/decks', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = (req.body || {}) as Partial<Deck>;
    if (!body.name?.trim()) {
      return reply.code(400).send({ error: 'Nome do baralho é obrigatório.' });
    }
    const deck = db.upsertDeck(user.sub, {
      id: body.id || `d_${crypto.randomUUID().slice(0, 12)}`,
      name: body.name.trim(),
      description: body.description || '',
      icon: body.icon ?? '',
      accentColor: body.accentColor || '',
      favorite: Boolean(body.favorite),
      newLimitPerDay: body.newLimitPerDay ?? 25,
      reviewLimitPerDay: body.reviewLimitPerDay ?? 200,
      presetId: body.presetId || 'preset-default',
      isFiltered: Boolean(body.isFiltered),
      filteredConfig: body.filteredConfig || null,
      updatedAt: Date.now(),
      usn: 0,
    });
    return { deck };
  });

  app.patch('/api/decks/:id', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const existing = db.getDecks(user.sub).find((d) => d.id === id);
    if (!existing) return reply.code(404).send({ error: 'Baralho não encontrado.' });
    const patch = (req.body || {}) as Partial<Deck>;
    const updated = db.upsertDeck(user.sub, {
      ...existing,
      ...patch,
      id,
      updatedAt: Date.now(),
      usn: 0,
    });
    return { deck: updated };
  });

  app.delete('/api/decks/:id', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const allDecks = db.getDecks(user.sub);
    const target = allDecks.find((d) => d.id === id);
    if (!target) return reply.code(404).send({ error: 'Baralho não encontrado.' });

    const now = Date.now();
    db.transaction(() => {
      if (target.isFiltered) {
        // Empty filtered deck back to original decks before deleting
        for (const c of db.getCards(user.sub)) {
          if (c.deckId === id && !c.deleted) {
            db.upsertCard(user.sub, {
              ...c,
              deckId: c.originalDeckId || 'deck-welcome',
              due: c.originalDue ?? c.due,
              originalDeckId: null,
              originalDue: null,
              updatedAt: now,
              usn: 0,
            });
          }
        }
        db.upsertDeck(user.sub, { ...target, deleted: true, updatedAt: now, usn: 0 });
        return;
      }

      const batchUsn = db.nextUsn(user.sub);
      const affectedDecks = allDecks.filter(
        (d) => !d.deleted && (d.id === id || d.name.startsWith(`${target.name}::`))
      );
      const affectedIds = new Set(affectedDecks.map((d) => d.id));
      for (const d of affectedDecks) {
        db.upsertDeck(user.sub, { ...d, deleted: true, updatedAt: now, usn: batchUsn });
      }
      const allCards = db.getCards(user.sub);
      const candidateNoteIds = new Set<string>();
      const remainingActiveNoteIds = new Set<string>();
      for (const c of allCards) {
        if (c.deleted) continue;
        if (affectedIds.has(c.deckId)) {
          db.upsertCard(user.sub, { ...c, deleted: true, updatedAt: now, usn: batchUsn });
          candidateNoteIds.add(c.noteId);
        } else {
          remainingActiveNoteIds.add(c.noteId);
        }
      }
      for (const n of db.getNotes(user.sub)) {
        if (!n.deleted && candidateNoteIds.has(n.id) && !remainingActiveNoteIds.has(n.id)) {
          db.upsertNote(user.sub, { ...n, deleted: true, updatedAt: now, usn: batchUsn });
        }
      }
    });
    return { ok: true };
  });

  app.post('/api/notes', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = (req.body || {}) as {
      deckId?: string;
      notetypeId?: string;
      fields?: string[];
      tags?: string[];
    };
    if (!body.deckId || !body.notetypeId || !Array.isArray(body.fields)) {
      return reply.code(400).send({ error: 'Informe deckId, notetypeId e fields.' });
    }
    const result = db.createNoteAndCards(user.sub, {
      deckId: body.deckId,
      notetypeId: body.notetypeId,
      fields: body.fields,
      tags: body.tags || [],
    });
    return result;
  });

  app.patch('/api/notes/:id', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const existing = db.getNotes(user.sub).find((n) => n.id === id);
    if (!existing) return reply.code(404).send({ error: 'Nota não encontrada.' });
    const body = (req.body || {}) as {
      fields?: string[];
      tags?: string[];
      notetypeId?: string;
      deckId?: string;
    };
    const now = Date.now();
    let updated = existing;
    db.transaction(() => {
      updated = db.upsertNote(user.sub, {
        ...existing,
        notetypeId: body.notetypeId ?? existing.notetypeId,
        fields: body.fields ?? existing.fields,
        tags: body.tags ?? existing.tags,
        updatedAt: now,
        usn: 0,
      });
      if (body.deckId) {
        const noteCards = db.getCards(user.sub).filter((c) => !c.deleted && c.noteId === id);
        for (const c of noteCards) {
          if (c.deckId !== body.deckId) {
            db.upsertCard(user.sub, {
              ...c,
              deckId: body.deckId,
              originalDeckId: null,
              originalDue: null,
              updatedAt: now,
              usn: 0,
            });
          }
        }
      }
    });
    return { note: updated };
  });

  app.delete('/api/notes/:id', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const existing = db.getNotes(user.sub).find((n) => n.id === id);
    if (!existing) return reply.code(404).send({ error: 'Nota não encontrada.' });
    const now = Date.now();
    db.transaction(() => {
      db.upsertNote(user.sub, { ...existing, deleted: true, updatedAt: now, usn: 0 });
      for (const c of db.getCards(user.sub).filter((card) => card.noteId === id)) {
        db.upsertCard(user.sub, { ...c, deleted: true, updatedAt: now, usn: 0 });
      }
    });
    return { ok: true };
  });

  app.post('/api/reviews', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = (req.body || {}) as {
      cardId?: string;
      rating?: ReviewRating;
      durationMs?: number;
    };
    if (!body.cardId || !body.rating || ![1, 2, 3, 4].includes(body.rating)) {
      return reply.code(400).send({ error: 'cardId e rating (1..4) são obrigatórios.' });
    }
    const card = db.getCardById(user.sub, body.cardId);
    if (!card || card.deleted) return reply.code(404).send({ error: 'Cartão não encontrado.' });

    const settings = db.getSettings(user.sub);
    const deck = db.getDeckById(user.sub, card.deckId);
    const deckConfigs = db.getDeckConfigs(user.sub);
    const cfg = resolveDeckConfig(deck, deckConfigs);

    const outcome = applyCardReview(card, body.rating, body.durationMs ?? 5000, {
      ...cfg,
      desiredRetention: cfg.desiredRetention || settings.desiredRetention,
    });

    // Write card + revlog + optional leech tag in a tight write transaction (no full-table stats scan inside write lock!)
    const { updatedCard, reviewLog } = db.transaction(() => {
      const savedCard = db.upsertCard(user.sub, { ...outcome.updatedCard, usn: 0 });
      if (outcome.becameLeech) {
        const note = db.getNoteById(user.sub, card.noteId);
        if (note && !note.tags.includes('leech')) {
          db.upsertNote(user.sub, {
            ...note,
            tags: [...note.tags, 'leech'],
            updatedAt: Date.now(),
            usn: 0,
          });
        }
      }
      const savedLog = db.insertRevlog(user.sub, { ...outcome.reviewLog, usn: 0 });
      return { updatedCard: savedCard, reviewLog: savedLog };
    });

    const stats = db.computeDashboardStats(user.sub);
    const nextSettings: UserSettings = {
      ...settings,
      gamification: awardGamificationProgress(
        settings.gamification,
        outcome.xpGained,
        outcome.coinsGained,
        stats.studiedToday,
        stats.currentStreakDays
      ),
    };
    const savedSettings = db.saveSettings(user.sub, nextSettings);

    return {
      updatedCard,
      reviewLog,
      settings: savedSettings,
      stats,
      xpGained: outcome.xpGained,
      coinsGained: outcome.coinsGained,
      becameLeech: outcome.becameLeech,
      leechSuspended: outcome.leechSuspended,
    };
  });

  app.post('/api/cards/:id/action', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const card = db.getCardById(user.sub, id);
    if (!card) return reply.code(404).send({ error: 'Cartão não encontrado.' });
    const body = (req.body || {}) as {
      flags?: CardFlag;
      suspended?: boolean;
      buried?: boolean;
      reset?: boolean;
      due?: number;
      deckId?: string;
    };
    const now = Date.now();
    const updated = db.upsertCard(user.sub, {
      ...card,
      deckId: body.deckId !== undefined ? body.deckId : card.deckId,
      due: body.due !== undefined ? body.due : card.due,
      flags: body.flags !== undefined ? body.flags : card.flags,
      suspended: body.suspended !== undefined ? body.suspended : card.suspended,
      buried: body.buried !== undefined ? body.buried : card.buried,
      ...(body.reset
        ? {
            state: 0,
            due: now,
            stability: 0,
            difficulty: 0,
            elapsedDays: 0,
            scheduledDays: 0,
            reps: 0,
            lapses: 0,
            stepIndex: 0,
            lastReview: null,
          }
        : {}),
      updatedAt: now,
      usn: 0,
    });
    return { card: updated };
  });

  app.post('/api/hashi-notes', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = (req.body || {}) as Partial<HashiNote>;
    const saved = db.upsertHashiNote(user.sub, {
      id: body.id || `hn_${crypto.randomUUID().slice(0, 12)}`,
      title: (body.title || 'Nota Rápida').trim(),
      content: body.content || '',
      deckId: body.deckId || null,
      cardId: body.cardId || null,
      pinned: Boolean(body.pinned),
      color: body.color || '',
      folder: body.folder || 'Geral',
      priority: body.priority || 'none',
      tags: Array.isArray(body.tags) ? body.tags : [],
      expiresAt: body.expiresAt ?? null,
      sortIndex: body.sortIndex ?? 0,
      trashedAt: body.trashedAt ?? null,
      deleted: Boolean(body.deleted),
      updatedAt: Date.now(),
      usn: 0,
    });
    return { hashiNote: saved };
  });

  app.put('/api/settings', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const incoming = (req.body || {}) as Partial<UserSettings>;
    const current = db.getSettings(user.sub);
    const saved = db.saveSettings(user.sub, { ...current, ...incoming });
    return { settings: saved };
  });

  /**
   * Bidirectional Offline-First Delta Sync Endpoint
   */
  app.post('/api/sync', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const payload = (req.body || {}) as SyncPushRequest & { includeMediaManifest?: boolean };
    const sinceUsn = Math.max(0, Number(payload.lastSyncUsn || 0));

    if (payload.changes) {
      db.applyClientChanges(user.sub, payload.changes);
    }
    cleanupStrayReadyDecksServer(user.sub);

    const snapshot = db.getAtomicSyncSnapshot(
      user.sub,
      sinceUsn,
      Boolean(payload.includeMediaManifest)
    );
    const response: SyncPullResponse = {
      serverUsn: snapshot.serverUsn,
      serverTime: Date.now(),
      changes: snapshot.changes,
      mediaManifest: snapshot.mediaManifest,
    };
    return response;
  });

  /**
   * CSV / TSV Batch Import Endpoint
   */
  app.post('/api/csv/import', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = (req.body || {}) as {
      deckId?: string;
      notetypeId?: string;
      rows?: Array<{ fields: string[]; tags?: string[] }>;
    };
    if (!body.deckId || !body.notetypeId || !Array.isArray(body.rows)) {
      return reply.code(400).send({ error: 'Informe deckId, notetypeId e rows.' });
    }

    let importedNotes = 0;
    let importedCards = 0;
    db.transaction(() => {
      for (const row of body.rows!) {
        if (!Array.isArray(row.fields) || !row.fields.some((f) => String(f).trim())) continue;
        const created = db.createNoteAndCards(user.sub, {
          deckId: body.deckId!,
          notetypeId: body.notetypeId!,
          fields: row.fields.map((f) => String(f ?? '')),
          tags: row.tags || [],
        });
        importedNotes += 1;
        importedCards += created.cards.length;
      }
    });

    return {
      importedDecks: 0,
      importedNotetypes: 0,
      importedNotes,
      importedCards,
      importedMedia: 0,
      skippedDuplicates: 0,
      packageVersion: 'csv' as const,
    };
  });

  /**
   * Maintenance: Check Media & Check Database
   */
  app.get('/api/maintenance/check-media', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    return db.checkMedia(user.sub);
  });

  app.post('/api/maintenance/clean-media', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const body = (req.body || {}) as { filenames?: string[] };
    const removed = db.deleteUnusedMedia(user.sub, body.filenames || []);
    return { removed };
  });

  app.post('/api/maintenance/check-db', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    return db.checkDatabaseIntegrity(user.sub);
  });

  /**
   * Media Upload & Static Serving (for cards, wallpapers, audio)
   */
  app.post('/api/media', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'Nenhum arquivo enviado.' });
    const ext = path.extname(file.filename || '').toLowerCase();
    if (BLOCKED_MEDIA_EXTENSIONS.has(ext)) {
      return reply.code(400).send({ error: 'Tipo de arquivo não permitido por segurança.' });
    }
    const buf = await file.toBuffer();
    const meta = db.registerMediaFile(
      user.sub,
      file.filename,
      buf,
      file.mimetype || guessMimeType(file.filename)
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

    const stat = fs.statSync(resolvedPath);
    const totalSize = stat.size;
    const mimeType = guessMimeType(resolvedPath);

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
      const start = m[1] ? Number.parseInt(m[1], 10) : Math.max(0, totalSize - Number.parseInt(m[2] || '0', 10));
      const end = m[1] && m[2] ? Math.min(totalSize - 1, Number.parseInt(m[2], 10)) : totalSize - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
        reply.header('Content-Range', `bytes */${totalSize}`);
        return reply.code(416).send();
      }

      reply.code(206);
      reply.header('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      reply.header('Content-Length', String(end - start + 1));
      return reply.send(fs.createReadStream(resolvedPath, { start, end }));
    }

    reply.header('Content-Length', String(totalSize));
    return reply.send(fs.createReadStream(resolvedPath));
  });

  app.post('/api/admin/backup', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    if (!isAdminUsername(user.username)) {
      return reply.code(403).send({ error: 'Apenas o administrador pode gerar backups do servidor.' });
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

  app.post('/api/bug-reports', async (req, reply) => {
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
    const isAdmin = isAdminUsername(user.username);
    return {
      isAdmin,
      reports: db.listBugReports(isAdmin ? undefined : user.sub),
    };
  });

  app.patch('/api/bug-reports/:id', async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    if (!isAdminUsername(user.username)) {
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
    if (!isAdminUsername(user.username)) {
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
    if (!full.startsWith(downloadsRoot + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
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
