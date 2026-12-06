import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  applyCardReview,
  awardGamificationProgress,
  computeFullAnkiStats,
  mergeUserSettingsByDomain,
  normalizeUserSettings,
  resolveDeckConfig,
  stampSettingsDomains,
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
import type { OmusubiDatabase } from '../db.js';
import { requireAuth } from '../auth.js';
import {
  csvImportSchema,
  deckCreateSchema,
  noteCreateSchema,
  reviewBodySchema,
  syncBodySchema,
  updateNoteSchema,
  updateSettingsSchema,
} from '../schemas.js';
import { registerAuthRoutes } from './authRoutes.js';
import { registerOpsRoutes } from './opsRoutes.js';

export async function registerCoreApiRoutes(
  app: FastifyInstance,
  db: OmusubiDatabase
): Promise<void> {
  await registerAuthRoutes(app, db);
  await registerOpsRoutes(app, db);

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

  app.post('/api/decks', { schema: deckCreateSchema }, async (req, reply) => {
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

  app.post('/api/notes', { schema: noteCreateSchema }, async (req, reply) => {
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

  app.patch('/api/notes/:id', { schema: updateNoteSchema }, async (req, reply) => {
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

  app.post('/api/reviews', { schema: reviewBodySchema }, async (req, reply) => {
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
    const nextSettings: UserSettings = stampSettingsDomains(
      settings,
      {
        ...settings,
        gamification: awardGamificationProgress(
          settings.gamification,
          outcome.xpGained,
          outcome.coinsGained,
          stats.studiedToday,
          stats.currentStreakDays
        ),
      },
      Date.now(),
      ['gamification']
    );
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

  app.put('/api/settings', { schema: updateSettingsSchema }, async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const incomingRaw = (req.body || {}) as Partial<UserSettings>;
    const current = db.getSettings(user.sub);
    const mergedIncoming = normalizeUserSettings({
      ...current,
      ...incomingRaw,
      profile: incomingRaw.profile
        ? { ...current.profile!, ...incomingRaw.profile }
        : current.profile,
      mobileSettings: incomingRaw.mobileSettings
        ? { ...current.mobileSettings!, ...incomingRaw.mobileSettings }
        : current.mobileSettings,
      desktopSettings: incomingRaw.desktopSettings
        ? { ...current.desktopSettings!, ...incomingRaw.desktopSettings }
        : current.desktopSettings,
      studyTools: incomingRaw.studyTools
        ? { ...current.studyTools!, ...incomingRaw.studyTools }
        : current.studyTools,
      gamification: incomingRaw.gamification
        ? { ...current.gamification, ...incomingRaw.gamification }
        : current.gamification,
    });
    const stamped = stampSettingsDomains(current, mergedIncoming);
    const saved = db.saveSettings(
      user.sub,
      mergeUserSettingsByDomain(current, stamped)
    );
    return { settings: saved };
  });

  /**
   * Bidirectional Offline-First Delta Sync Endpoint
   */
  app.post('/api/sync', { schema: syncBodySchema }, async (req, reply) => {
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
  app.post('/api/csv/import', { schema: csvImportSchema }, async (req, reply) => {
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
}
