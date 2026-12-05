import Dexie, { type Table } from 'dexie';
import {
  applyCardReview,
  awardGamificationProgress,
  computeDashboardAndSparklineStats,
  createDefaultDeckConfig,
  createDefaultUserSettings,
  createStockNotetypes,
  extractClozeOrdinals,
  extractImageOcclusionOrdinals,
  filterCardsByAnkiQuery,
  findEmptyCardIds,
  getStartOfStudyDayMs,
  renderCardContent,
  resolveDeckConfig,
  stripHtmlForCheck,
  type Card,
  type CardFlag,
  type Deck,
  type DeckConfig,
  type FilteredDeckConfig,
  type HashiNote,
  type Note,
  type Notetype,
  type ReviewLogEntry,
  type ReviewRating,
  type StudyDashboardStats,
  type SyncChangeset,
  type UserSettings,
} from '@kortex/shared';
import { getAuthToken, syncWithServerApi } from './apiClient.js';
import { clearOfflineMediaCache } from './offlineMediaCache.js';
import { isNativeMobileRuntime } from './nativeBridge.js';

interface MetaEntry {
  key: string;
  value: unknown;
}

class OmusubiDexie extends Dexie {
  decks!: Table<Deck, string>;
  deckConfigs!: Table<DeckConfig, string>;
  notetypes!: Table<Notetype, string>;
  notes!: Table<Note, string>;
  cards!: Table<Card, string>;
  revlogs!: Table<ReviewLogEntry, string>;
  hashiNotes!: Table<HashiNote, string>;
  meta!: Table<MetaEntry, string>;

  constructor() {
    super('OmusubiOfflineDB');
    this.version(1).stores({
      decks: 'id, name, updatedAt',
      notetypes: 'id, name, updatedAt',
      notes: 'id, guid, notetypeId, updatedAt',
      cards: 'id, noteId, deckId, state, due, updatedAt',
      revlogs: 'id, cardId, deckId, reviewedAt',
      hashiNotes: 'id, deckId, cardId, updatedAt',
      meta: 'key',
    });
    this.version(2).stores({
      decks: 'id, name, updatedAt',
      deckConfigs: 'id, name, updatedAt',
      notetypes: 'id, name, updatedAt',
      notes: 'id, guid, notetypeId, updatedAt',
      cards: 'id, noteId, deckId, state, due, updatedAt',
      revlogs: 'id, cardId, deckId, reviewedAt',
      hashiNotes: 'id, deckId, cardId, updatedAt',
      meta: 'key',
    });
  }
}

export const localDb = new OmusubiDexie();

interface DirtyQueues {
  decks: string[];
  deckConfigs: string[];
  notetypes: string[];
  notes: string[];
  cards: string[];
  revlogs: string[];
  hashiNotes: string[];
  settingsDirty: boolean;
}

const EMPTY_DIRTY: DirtyQueues = {
  decks: [],
  deckConfigs: [],
  notetypes: [],
  notes: [],
  cards: [],
  revlogs: [],
  hashiNotes: [],
  settingsDirty: false,
};

async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const entry = await localDb.meta.get(key);
  return entry ? (entry.value as T) : fallback;
}

async function setMeta(key: string, value: unknown): Promise<void> {
  await localDb.meta.put({ key, value });
}

async function markDirty(
  bucket: keyof Omit<DirtyQueues, 'settingsDirty'>,
  id: string
): Promise<void> {
  await localDb.transaction('rw', localDb.meta, async () => {
    const raw = await getMeta<Partial<DirtyQueues>>('dirty', {});
    const dirty: DirtyQueues = { ...EMPTY_DIRTY, ...raw };
    if (!dirty[bucket].includes(id)) {
      dirty[bucket] = [...dirty[bucket], id];
    }
    await setMeta('dirty', dirty);
  });
}

async function markDirtyBatch(
  batch: Partial<Record<keyof Omit<DirtyQueues, 'settingsDirty'>, string[]>>
): Promise<void> {
  await localDb.transaction('rw', localDb.meta, async () => {
    const raw = await getMeta<Partial<DirtyQueues>>('dirty', {});
    const dirty: DirtyQueues = { ...EMPTY_DIRTY, ...raw };
    for (const key of Object.keys(batch) as Array<keyof Omit<DirtyQueues, 'settingsDirty'>>) {
      const ids = batch[key];
      if (!ids || ids.length === 0) continue;
      const set = new Set(dirty[key]);
      for (const id of ids) set.add(id);
      dirty[key] = Array.from(set);
    }
    await setMeta('dirty', dirty);
  });
}

export async function getDirtyCount(): Promise<number> {
  const raw = await getMeta<Partial<DirtyQueues>>('dirty', {});
  const d: DirtyQueues = { ...EMPTY_DIRTY, ...raw };
  return (
    d.decks.length +
    d.deckConfigs.length +
    d.notetypes.length +
    d.notes.length +
    d.cards.length +
    d.revlogs.length +
    d.hashiNotes.length +
    (d.settingsDirty ? 1 : 0)
  );
}

function fixLegacyWallpaperUrl(url: string | undefined, fallback: string): string {
  if (!url) return url ?? fallback;
  if (url.includes('/assets/onigiri/wallpapers/mountain-dusk.png'))
    return '/assets/wallpapers/mountain-dusk.svg';
  if (url.includes('/assets/onigiri/wallpapers/forest-sanctuary.png'))
    return '/assets/wallpapers/forest-sanctuary.svg';
  if (url.includes('/assets/onigiri/wallpapers/nature-valley.png'))
    return '/assets/wallpapers/sakura-valley.svg';
  if (url.includes('/assets/onigiri/wallpapers/dreamy-clouds.png'))
    return '/assets/wallpapers/dreamy-clouds.svg';
  if (url.includes('/assets/onigiri/wallpapers/tokyo-twilight.png'))
    return '/assets/wallpapers/tokyo-twilight.svg';
  return url;
}

function fixLegacyProfileUrl(url: string | undefined, fallback: string): string {
  if (!url) return fallback;
  if (url.includes('/assets/onigiri/profile/onigiri-san.png')) return '/assets/kortex/avatar.svg';
  if (url.includes('/assets/onigiri/profile/onigiri-bg.png')) return '/assets/kortex/cover.svg';
  return url;
}

export function normalizeUserSettings(raw?: Partial<UserSettings>): UserSettings {
  const defaults = createDefaultUserSettings();
  if (!raw) return defaults;

  // Ensure any newly introduced bento widget IDs exist in bentoWidgets
  const existingWidgets = Array.isArray(raw.bentoWidgets) ? [...raw.bentoWidgets] : [];
  const seenIds = new Set(existingWidgets.map((w) => w.id));
  let maxOrder = existingWidgets.reduce((m, w) => Math.max(m, w.order), 0);
  for (const defW of defaults.bentoWidgets) {
    if (!seenIds.has(defW.id)) {
      existingWidgets.push({ ...defW, order: ++maxOrder });
    }
  }

  const normalizedAppName =
    !raw.appName || raw.appName === 'Onigiri' || raw.appName === 'Omusubi'
      ? defaults.appName
      : raw.appName;
  const normalizedGreeting =
    raw.greetingTitle === 'Welcome to Onigiri!' ? '' : raw.greetingTitle ?? defaults.greetingTitle;

  const mergedProfile = { ...defaults.profile!, ...(raw.profile || {}) };
  mergedProfile.avatarUrl = fixLegacyProfileUrl(mergedProfile.avatarUrl, defaults.profile!.avatarUrl);
  mergedProfile.bannerUrl = fixLegacyProfileUrl(mergedProfile.bannerUrl, defaults.profile!.bannerUrl);

  return {
    ...defaults,
    ...raw,
    appName: normalizedAppName,
    greetingTitle: normalizedGreeting,
    wallpaperDark: fixLegacyWallpaperUrl(raw.wallpaperDark, defaults.wallpaperDark),
    wallpaperLight: fixLegacyWallpaperUrl(raw.wallpaperLight, defaults.wallpaperLight),
    bentoWidgets: existingWidgets.length > 0 ? existingWidgets : defaults.bentoWidgets,
    profile: mergedProfile,
    syncPolicy: { ...defaults.syncPolicy!, ...(raw.syncPolicy || {}) },
    immersion: { ...defaults.immersion!, ...(raw.immersion || {}) },
    typography: { ...defaults.typography!, ...(raw.typography || {}) },
    menuStyle: { ...defaults.menuStyle!, ...(raw.menuStyle || {}) },
    sidebarStyle: { ...defaults.sidebarStyle!, ...(raw.sidebarStyle || {}) },
    overviewStyle: { ...defaults.overviewStyle!, ...(raw.overviewStyle || {}) },
    reviewerStyle: { ...defaults.reviewerStyle!, ...(raw.reviewerStyle || {}) },
    studyTools: { ...defaults.studyTools!, ...(raw.studyTools || {}) },
    komeSettings: {
      ...defaults.komeSettings!,
      ...(raw.komeSettings || {}),
      activeCardColors: {
        ...defaults.komeSettings!.activeCardColors,
        ...(raw.komeSettings?.activeCardColors || {}),
      },
    },
    galleryAssets: Array.isArray(raw.galleryAssets) ? raw.galleryAssets : defaults.galleryAssets,
    mobileSettings: { ...defaults.mobileSettings!, ...(raw.mobileSettings || {}) },
    desktopSettings: { ...defaults.desktopSettings!, ...(raw.desktopSettings || {}) },
    gamification: {
      ...defaults.gamification,
      ...(raw.gamification || {}),
      companion: {
        ...defaults.gamification.companion,
        ...(raw.gamification?.companion || {}),
      },
    },
  };
}

export async function ensureLocalInitialized(): Promise<void> {
  const now = Date.now();
  const initialized = await getMeta<boolean>('initialized', false);

  if (!initialized) {
    await localDb.deckConfigs.put(createDefaultDeckConfig(now));
    await localDb.notetypes.bulkPut(createStockNotetypes(now));

    const welcomeDeck: Deck = {
      id: 'deck-welcome',
      name: 'Bem-vindo ao Kortex',
      description: 'Explore os modos Classic, Kome e Shima, 31 temas oficiais e agendador Anki v3 + FSRS.',
      icon: '',
      accentColor: '',
      favorite: false,
      newLimitPerDay: 25,
      reviewLimitPerDay: 200,
      presetId: 'preset-default',
      updatedAt: now,
      usn: 0,
    };
    await localDb.decks.put(welcomeDeck);

    const sampleNote1: Note = {
      id: 'n-welcome-1',
      guid: 'kortex001',
      notetypeId: 'nt-basic',
      fields: [
        'Como funciona o modo <b>Offline-First</b> do Kortex?',
        'Todas as suas revisões e cartões ficam salvos instantaneamente em <b>IndexedDB</b> no PC e no Celular, e sincronizam por delta (USN) com seu servidor Docker quando houver internet!',
      ],
      tags: ['boas-vindas', 'offline'],
      updatedAt: now,
      usn: 0,
    };

    const sampleNote2: Note = {
      id: 'n-welcome-2',
      guid: 'kortex002',
      notetypeId: 'nt-cloze',
      fields: [
        'O Kortex traz 3 layouts de estudo: {{c1::Classic Bento::grade de widgets}}, {{c2::Kome::editorial minimalista}} e {{c1::Shima::ilha flutuante}}.',
        'Você pode alternar entre eles e escolher entre 31 temas oficiais nas Configurações!',
      ],
      tags: ['boas-vindas', 'kortex'],
      updatedAt: now,
      usn: 0,
    };

    await localDb.notes.bulkPut([sampleNote1, sampleNote2]);
    await localDb.cards.bulkPut([
      {
        id: 'c-welcome-1',
        noteId: sampleNote1.id,
        deckId: welcomeDeck.id,
        ord: 0,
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
        flags: 0,
        suspended: false,
        buried: false,
        updatedAt: now,
        usn: 0,
      },
      {
        id: 'c-welcome-2a',
        noteId: sampleNote2.id,
        deckId: welcomeDeck.id,
        ord: 0,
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
        flags: 0,
        suspended: false,
        buried: false,
        updatedAt: now,
        usn: 0,
      },
      {
        id: 'c-welcome-2b',
        noteId: sampleNote2.id,
        deckId: welcomeDeck.id,
        ord: 1,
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
        flags: 0,
        suspended: false,
        buried: false,
        updatedAt: now,
        usn: 0,
      },
    ]);

    await setMeta('settings', createDefaultUserSettings());
    await setMeta('clientId', `cli_${crypto.randomUUID().slice(0, 10)}`);
    await setMeta('lastSyncUsn', 0);
    await setMeta('initialized', true);
    await setMeta('uiMigratedCrispWallpapersV3', true);
    await setMeta('uiMigratedAuthenticOnigiriV4', true);
    return;
  }

  // Ensure default preset & all 6 stock notetypes exist for existing installations:
  const defaultCfg = await localDb.deckConfigs.get('preset-default');
  if (!defaultCfg) {
    await localDb.deckConfigs.put(createDefaultDeckConfig(now));
  }
  const existingNtIds = new Set((await localDb.notetypes.toArray()).map((n) => n.id));
  for (const stock of createStockNotetypes(now)) {
    if (!existingNtIds.has(stock.id)) {
      await localDb.notetypes.put(stock);
    }
  }

  // Seamless migration to Authentic Onigiri V4 (solid dark canvas, clean 5-widget Bento, Home/Sort popovers, monochrome SVG deck icons)
  const migratedV4 = await getMeta<boolean>('uiMigratedAuthenticOnigiriV4', false);
  if (!migratedV4) {
    const rawSettings = await getMeta<Partial<UserSettings>>('settings', {});
    const def = createDefaultUserSettings();
    const migratedSettings = normalizeUserSettings({
      ...rawSettings,
      greetingTitle:
        !rawSettings.greetingTitle ||
        rawSettings.greetingTitle === 'Bem-vindo de volta ao seu santuário de estudos'
          ? 'Welcome to Onigiri!'
          : rawSettings.greetingTitle,
      themeName:
        !rawSettings.themeName || rawSettings.themeName === 'Catppuccin Mocha'
          ? 'Tokyo Drift'
          : rawSettings.themeName,
      wallpaperDark:
        rawSettings.wallpaperDark?.startsWith('/assets/wallpapers/') ? '' : rawSettings.wallpaperDark || '',
      wallpaperLight:
        rawSettings.wallpaperLight?.startsWith('/assets/wallpapers/') ? '' : rawSettings.wallpaperLight || '',
      settingsComplexity: 'advanced',
      bentoWidgets: def.bentoWidgets,
      profile: {
        ...def.profile!,
        ...(rawSettings.profile || {}),
        headerStyle: 'minimal',
      },
      menuStyle: {
        ...def.menuStyle!,
        ...(rawSettings.menuStyle || {}),
        backgroundMode: 'color',
        greetingShowCard: false,
        showZeroDeckCheckmark: false,
        statsWidgetStyle: 'minimal',
      },
      sidebarStyle: {
        ...def.sidebarStyle!,
        ...(rawSettings.sidebarStyle || {}),
        widthPx: 340,
        actionBarMode: 'archived',
        readyLayoutMode: 'list',
        deckSortOrder: 'custom',
        showDeckIcons: true,
      },
    });
    await setMeta('settings', migratedSettings);

    // Strip auto-default food emojis on imported/existing decks so clean monochrome outline SVG icons render
    const allDecks = await localDb.decks.toArray();
    for (const d of allDecks) {
      if (d.icon === '🍙' || d.icon === '📚' || d.icon === '🗂️') {
        await localDb.decks.put({ ...d, icon: '' });
      }
    }

    await setMeta('uiMigratedCrispWallpapersV3', true);
    await setMeta('uiMigratedAuthenticOnigiriV4', true);
  }
}

export async function loadLocalSnapshot(): Promise<{
  decks: Deck[];
  deckConfigs: DeckConfig[];
  notetypes: Notetype[];
  notes: Note[];
  cards: Card[];
  revlogs: ReviewLogEntry[];
  hashiNotes: HashiNote[];
  settings: UserSettings;
  stats: StudyDashboardStats;
}> {
  await ensureLocalInitialized();

  const [decks, deckConfigs, notetypes, notes, cards, hashiNotes, rawSettings, revlogs] =
    await Promise.all([
      localDb.decks.toArray(),
      localDb.deckConfigs.toArray(),
      localDb.notetypes.toArray(),
      localDb.notes.toArray(),
      localDb.cards.toArray(),
      localDb.hashiNotes.toArray(),
      getMeta<Partial<UserSettings>>('settings', {}),
      localDb.revlogs.toArray(),
    ]);

  const settings = normalizeUserSettings(rawSettings);

  // Auto-cleanup accidental Ready-to-Go filtered decks created in older builds (Entrada, Aquecimento, Hoje, Desacelerar)
  const legacyReadyNames = new Set([
    'entrada',
    'aquecimento',
    'hoje',
    'desacelerar',
    'onigiri ready — inbox',
    'onigiri ready — warm up',
    'onigiri ready — today',
    'onigiri ready — cool-down',
  ]);
  const strayReadyDecks = decks.filter(
    (d) =>
      !d.deleted &&
      d.isFiltered &&
      (legacyReadyNames.has(d.name.trim().toLowerCase()) || d.name.startsWith('Tag: '))
  );
  if (strayReadyDecks.length > 0) {
    const validRemainingDeckId =
      decks.find((d) => !d.deleted && !d.isFiltered)?.id || 'deck-welcome';
    const nowClean = Date.now();
    for (const sd of strayReadyDecks) {
      for (const c of cards) {
        if (!c.deleted && c.deckId === sd.id) {
          c.deckId = c.originalDeckId || validRemainingDeckId;
          c.due = c.originalDue ?? c.due;
          c.originalDeckId = null;
          c.originalDue = null;
          c.updatedAt = nowClean;
          await localDb.cards.put(c);
          await markDirty('cards', c.id);
        }
      }
      sd.deleted = true;
      sd.updatedAt = nowClean;
      await localDb.decks.put(sd);
      await markDirty('decks', sd.id);
    }
  }

  // Auto-unbury cards at start of a new study day (Anki behavior)
  const rolloverHour = settings.gamification.dayRolloverHour ?? 4;
  const startOfStudyDay = getStartOfStudyDayMs(Date.now(), rolloverHour);
  const lastUnburyCheck = await getMeta<number>('lastUnburyDayMs', 0);
  if (lastUnburyCheck < startOfStudyDay) {
    const buriedCards = cards.filter((c) => !c.deleted && c.buried);
    for (const bc of buriedCards) {
      bc.buried = false;
      bc.updatedAt = Date.now();
      await localDb.cards.put(bc);
    }
    await setMeta('lastUnburyDayMs', startOfStudyDay);
  }

  // Auto-move expired Hashi Notes into trash (`expiresAt`) & auto-purge trashed Hashi Notes past grace period
  const graceMs = Math.max(1, settings.studyTools?.hashiTrashGraceDays ?? 14) * 86_400_000;
  const nowCheck = Date.now();
  for (const hn of hashiNotes) {
    if (!hn.deleted && !hn.trashedAt && hn.expiresAt && nowCheck > hn.expiresAt) {
      hn.trashedAt = nowCheck;
      hn.updatedAt = nowCheck;
      await localDb.hashiNotes.put(hn);
      await markDirty('hashiNotes', hn.id);
    }
    if (!hn.deleted && hn.trashedAt && nowCheck - hn.trashedAt > graceMs) {
      hn.deleted = true;
      hn.updatedAt = nowCheck;
      await localDb.hashiNotes.put(hn);
      await markDirty('hashiNotes', hn.id);
    }
  }

  const activeCards = cards.filter((c) => !c.deleted);
  return {
    decks: decks.filter((d) => !d.deleted),
    deckConfigs: deckConfigs.filter((c) => !c.deleted),
    notetypes: notetypes.filter((nt) => !nt.deleted),
    notes: notes.filter((n) => !n.deleted),
    cards: activeCards,
    revlogs,
    hashiNotes: hashiNotes.filter((h) => !h.deleted).sort((a, b) => b.updatedAt - a.updatedAt),
    settings,
    stats: computeDashboardAndSparklineStats(
      revlogs,
      activeCards,
      Date.now(),
      settings.gamification.dayRolloverHour ?? 4
    ),
  };
}

export async function saveLocalSettings(next: UserSettings): Promise<UserSettings> {
  const updated: UserSettings = normalizeUserSettings({ ...next, updatedAt: Date.now() });
  await localDb.transaction('rw', [localDb.meta], async () => {
    await setMeta('settings', updated);
    const raw = await getMeta<Partial<DirtyQueues>>('dirty', {});
    const dirty: DirtyQueues = { ...EMPTY_DIRTY, ...raw, settingsDirty: true };
    await setMeta('dirty', dirty);
  });
  return updated;
}

export async function upsertLocalDeckConfig(
  partial: Partial<DeckConfig> & { name: string }
): Promise<DeckConfig> {
  const existing = partial.id ? await localDb.deckConfigs.get(partial.id) : undefined;
  const cfg: DeckConfig = {
    ...createDefaultDeckConfig(),
    ...(existing || {}),
    ...partial,
    id: existing?.id || partial.id || `preset_${crypto.randomUUID().slice(0, 10)}`,
    name: partial.name.trim(),
    updatedAt: Date.now(),
    usn: 0,
  };
  await localDb.deckConfigs.put(cfg);
  await markDirty('deckConfigs', cfg.id);
  return cfg;
}

export async function deleteLocalDeckConfig(presetId: string): Promise<void> {
  if (presetId === 'preset-default') return;
  const existing = await localDb.deckConfigs.get(presetId);
  if (!existing) return;
  const now = Date.now();
  await localDb.deckConfigs.put({ ...existing, deleted: true, updatedAt: now });
  await markDirty('deckConfigs', presetId);

  const decks = await localDb.decks.toArray();
  for (const d of decks) {
    if (!d.deleted && d.presetId === presetId) {
      await upsertLocalDeck({ ...d, presetId: 'preset-default' });
    }
  }
}

export async function applyPresetToSubdecksLocal(
  rootDeckName: string,
  presetId: string
): Promise<void> {
  const preset = await localDb.deckConfigs.get(presetId);
  const decks = await localDb.decks.toArray();
  for (const d of decks) {
    if (!d.deleted && (d.name === rootDeckName || d.name.startsWith(`${rootDeckName}::`))) {
      await upsertLocalDeck({
        ...d,
        presetId,
        newLimitPerDay: preset?.newPerDay ?? d.newLimitPerDay,
        reviewLimitPerDay: preset?.reviewsPerDay ?? d.reviewLimitPerDay,
      });
    }
  }
}

export async function upsertLocalDeck(partial: Partial<Deck> & { name: string }): Promise<Deck> {
  const existing = partial.id ? await localDb.decks.get(partial.id) : undefined;
  const deck: Deck = {
    id: existing?.id || partial.id || `d_${crypto.randomUUID().slice(0, 12)}`,
    name: partial.name.trim(),
    description: partial.description ?? existing?.description ?? '',
    icon: partial.icon ?? existing?.icon ?? '',
    accentColor: partial.accentColor ?? existing?.accentColor ?? '',
    favorite: partial.favorite ?? existing?.favorite ?? false,
    newLimitPerDay: partial.newLimitPerDay ?? existing?.newLimitPerDay ?? 25,
    reviewLimitPerDay: partial.reviewLimitPerDay ?? existing?.reviewLimitPerDay ?? 200,
    presetId: partial.presetId ?? existing?.presetId ?? 'preset-default',
    todayNewLimitOverride:
      partial.todayNewLimitOverride !== undefined
        ? partial.todayNewLimitOverride
        : existing?.todayNewLimitOverride ?? null,
    todayReviewLimitOverride:
      partial.todayReviewLimitOverride !== undefined
        ? partial.todayReviewLimitOverride
        : existing?.todayReviewLimitOverride ?? null,
    isFiltered: partial.isFiltered ?? existing?.isFiltered ?? false,
    filteredConfig:
      partial.filteredConfig !== undefined
        ? partial.filteredConfig
        : existing?.filteredConfig ?? null,
    deleted: partial.deleted ?? false,
    updatedAt: Date.now(),
    usn: 0,
  };
  await localDb.decks.put(deck);
  await markDirty('decks', deck.id);
  return deck;
}

export async function renameDeckCascadeLocal(deckId: string, newFullName: string): Promise<void> {
  const target = await localDb.decks.get(deckId);
  if (!target) return;
  const oldPrefix = `${target.name}::`;
  const trimmed = newFullName.trim();
  if (!trimmed) return;

  await upsertLocalDeck({ ...target, name: trimmed });
  const all = await localDb.decks.toArray();
  for (const d of all) {
    if (!d.deleted && d.name.startsWith(oldPrefix)) {
      const subSuffix = d.name.slice(oldPrefix.length);
      await upsertLocalDeck({ ...d, name: `${trimmed}::${subSuffix}` });
    }
  }
}

export async function deleteLocalDeck(deckId: string): Promise<void> {
  const target = await localDb.decks.get(deckId);
  if (!target) return;
  const now = Date.now();

  if (target.isFiltered) {
    await emptyFilteredDeckLocal(deckId);
    await localDb.decks.put({ ...target, deleted: true, updatedAt: now });
    await markDirty('decks', deckId);
    return;
  }

  await localDb.transaction(
    'rw',
    [localDb.decks, localDb.cards, localDb.notes, localDb.meta],
    async () => {
      const [allDecks, allCards, allNotes] = await Promise.all([
        localDb.decks.toArray(),
        localDb.cards.toArray(),
        localDb.notes.toArray(),
      ]);

      const affected = allDecks.filter(
        (d) => !d.deleted && (d.id === deckId || d.name.startsWith(`${target.name}::`))
      );
      const affectedIds = new Set(affected.map((d) => d.id));
      const deletedDeckUpdates = affected.map((d) => ({ ...d, deleted: true, updatedAt: now }));

      const deletedCardUpdates: Card[] = [];
      const activeNoteIdsRemaining = new Set<string>();
      const candidateNoteIds = new Set<string>();

      for (const c of allCards) {
        if (c.deleted) continue;
        if (affectedIds.has(c.deckId)) {
          deletedCardUpdates.push({ ...c, deleted: true, updatedAt: now });
          candidateNoteIds.add(c.noteId);
        } else {
          activeNoteIdsRemaining.add(c.noteId);
        }
      }

      const orphanNotesToDelete: Note[] = [];
      for (const n of allNotes) {
        if (!n.deleted && candidateNoteIds.has(n.id) && !activeNoteIdsRemaining.has(n.id)) {
          orphanNotesToDelete.push({ ...n, deleted: true, updatedAt: now });
        }
      }

      if (deletedDeckUpdates.length > 0) await localDb.decks.bulkPut(deletedDeckUpdates);
      if (deletedCardUpdates.length > 0) await localDb.cards.bulkPut(deletedCardUpdates);
      if (orphanNotesToDelete.length > 0) await localDb.notes.bulkPut(orphanNotesToDelete);

      await markDirtyBatch({
        decks: deletedDeckUpdates.map((d) => d.id),
        cards: deletedCardUpdates.map((c) => c.id),
        notes: orphanNotesToDelete.map((n) => n.id),
      });
    }
  );
}

/**
 * Filtered Decks: Rebuild & Empty (Anki Custom Study / Filtered Deck Engine)
 */
export async function createOrRebuildFilteredDeckLocal(params: {
  deckId?: string;
  name: string;
  config: FilteredDeckConfig;
}): Promise<Deck> {
  if (params.deckId) {
    await emptyFilteredDeckLocal(params.deckId);
  }
  const fDeck = await upsertLocalDeck({
    id: params.deckId,
    name: params.name.trim() || 'Baralho Filtrado',
    icon: '',
    accentColor: '#38bdf8',
    isFiltered: true,
    filteredConfig: params.config,
    newLimitPerDay: params.config.limit,
    reviewLimitPerDay: 9999,
  });

  const [cards, notes, decks, notetypes, revlogs] = await Promise.all([
    localDb.cards.toArray(),
    localDb.notes.toArray(),
    localDb.decks.toArray(),
    localDb.notetypes.toArray(),
    localDb.revlogs.toArray(),
  ]);

  const matched = filterCardsByAnkiQuery(params.config.searchQuery, {
    cards: cards.filter((c) => !c.deleted && !c.suspended && c.deckId !== fDeck.id),
    notes,
    decks,
    notetypes,
    revlogs,
  });

  const sorted = [...matched].sort((a, b) => {
    switch (params.config.sortOrder) {
      case 'random':
        return Math.random() - 0.5;
      case 'ivl_asc':
        return a.scheduledDays - b.scheduledDays;
      case 'ivl_desc':
        return b.scheduledDays - a.scheduledDays;
      case 'lapses_desc':
        return b.lapses - a.lapses;
      case 'due_asc':
        return a.due - b.due;
      case 'added_asc':
        return a.id.localeCompare(b.id);
      case 'oldest':
      default:
        return (a.lastReview || 0) - (b.lastReview || 0);
    }
  });

  const chosen = sorted.slice(0, Math.max(1, params.config.limit));
  const now = Date.now();
  for (const c of chosen) {
    const moved: Card = {
      ...c,
      originalDeckId: c.originalDeckId || c.deckId,
      originalDue: c.originalDue ?? c.due,
      deckId: fDeck.id,
      buried: false,
      due: c.state === 0 ? c.due : Math.min(c.due, now),
      updatedAt: now,
    };
    await localDb.cards.put(moved);
    await markDirty('cards', moved.id);
  }

  return fDeck;
}

export async function emptyFilteredDeckLocal(filteredDeckId: string): Promise<void> {
  const cards = await localDb.cards.where('deckId').equals(filteredDeckId).toArray();
  const decks = await localDb.decks.toArray();
  const fallbackDeckId = decks.find((d) => !d.deleted && !d.isFiltered)?.id || 'deck-welcome';
  const now = Date.now();

  for (const c of cards) {
    if (c.deleted) continue;
    const restored: Card = {
      ...c,
      deckId: c.originalDeckId || fallbackDeckId,
      due: c.originalDue ?? c.due,
      originalDeckId: null,
      originalDue: null,
      updatedAt: now,
    };
    await localDb.cards.put(restored);
    await markDirty('cards', restored.id);
  }
}

export async function unburyDeckCardsLocal(deckId: string): Promise<number> {
  const decks = await localDb.decks.toArray();
  const root = decks.find((d) => d.id === deckId);
  if (!root) return 0;
  const targetIds = new Set(
    decks.filter((d) => d.id === root.id || d.name.startsWith(`${root.name}::`)).map((d) => d.id)
  );
  const cards = await localDb.cards.toArray();
  let count = 0;
  const now = Date.now();
  for (const c of cards) {
    if (!c.deleted && c.buried && targetIds.has(c.deckId)) {
      await localDb.cards.put({ ...c, buried: false, updatedAt: now });
      await markDirty('cards', c.id);
      count += 1;
    }
  }
  return count;
}

export async function upsertLocalNotetype(nt: Notetype): Promise<Notetype> {
  const saved: Notetype = { ...nt, updatedAt: Date.now(), usn: 0 };
  await localDb.notetypes.put(saved);
  await markDirty('notetypes', saved.id);
  return saved;
}

export async function deleteLocalNotetype(notetypeId: string): Promise<void> {
  const existing = await localDb.notetypes.get(notetypeId);
  if (!existing) return;
  const notesUsing = await localDb.notes
    .where('notetypeId')
    .equals(notetypeId)
    .filter((n) => !n.deleted)
    .count();
  if (notesUsing > 0) {
    throw new Error(
      `Existem ${notesUsing} notas usando este modelo. Mude o modelo dessas notas antes de excluí-lo.`
    );
  }
  await localDb.notetypes.put({ ...existing, deleted: true, updatedAt: Date.now() });
  await markDirty('notetypes', notetypeId);
}

export async function cleanupEmptyCardsLocal(): Promise<number> {
  const [cards, notes, notetypes] = await Promise.all([
    localDb.cards.toArray(),
    localDb.notes.toArray(),
    localDb.notetypes.toArray(),
  ]);
  const emptyIds = findEmptyCardIds(cards, notes, notetypes);
  const now = Date.now();
  for (const id of emptyIds) {
    const c = await localDb.cards.get(id);
    if (c && !c.deleted) {
      await localDb.cards.put({ ...c, deleted: true, updatedAt: now });
      await markDirty('cards', id);
    }
  }
  return emptyIds.length;
}

export async function saveLocalNote(params: {
  noteId?: string;
  deckId: string;
  notetypeId: string;
  fields: string[];
  tags: string[];
}): Promise<void> {
  const now = Date.now();
  const nt = await localDb.notetypes.get(params.notetypeId);
  if (!nt) throw new Error('Modelo de nota não encontrado.');

  const computeDesiredOrdinals = (): number[] => {
    if (nt.kind === 'cloze') {
      const ords = extractClozeOrdinals(params.fields);
      return ords.length > 0 ? ords : [0];
    }
    if (nt.kind === 'image_occlusion') {
      return extractImageOcclusionOrdinals(params.fields[1] || '[]');
    }
    const out: number[] = [];
    for (const tpl of nt.templates) {
      const rendered = renderCardContent({
        notetype: nt,
        fields: params.fields,
        tags: params.tags,
        cardOrd: tpl.ord,
      });
      if (
        stripHtmlForCheck(rendered.questionHtml).length > 0 ||
        /<img\b/i.test(rendered.questionHtml) ||
        rendered.audioFilesFront.length > 0 ||
        tpl.ord === 0
      ) {
        out.push(tpl.ord);
      }
    }
    return out;
  };

  if (params.noteId) {
    const existing = await localDb.notes.get(params.noteId);
    if (!existing) return;
    const updated: Note = {
      ...existing,
      notetypeId: nt.id,
      fields: params.fields,
      tags: params.tags,
      updatedAt: now,
    };
    await localDb.notes.put(updated);
    await markDirty('notes', updated.id);

    const existingCards = await localDb.cards.where('noteId').equals(updated.id).toArray();
    for (const c of existingCards) {
      if (!c.deleted && params.deckId && c.deckId !== params.deckId) {
        const movedCard: Card = {
          ...c,
          deckId: params.deckId,
          originalDeckId: null,
          originalDue: null,
          updatedAt: now,
        };
        await localDb.cards.put(movedCard);
        await markDirty('cards', movedCard.id);
      }
    }
    const existingOrds = new Set(existingCards.filter((c) => !c.deleted).map((c) => c.ord));
    for (const ord of computeDesiredOrdinals()) {
      if (!existingOrds.has(ord)) {
        const newCard: Card = {
          id: `c_${crypto.randomUUID().slice(0, 12)}`,
          noteId: updated.id,
          deckId: params.deckId,
          ord,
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
          flags: 0,
          suspended: false,
          buried: false,
          updatedAt: now,
          usn: 0,
        };
        await localDb.cards.put(newCard);
        await markDirty('cards', newCard.id);
      }
    }
    return;
  }

  const note: Note = {
    id: `n_${crypto.randomUUID().slice(0, 12)}`,
    guid: crypto.randomUUID().replace(/-/g, '').slice(0, 10),
    notetypeId: nt.id,
    fields: params.fields,
    tags: params.tags,
    updatedAt: now,
    usn: 0,
  };
  await localDb.notes.put(note);
  await markDirty('notes', note.id);

  for (const ord of computeDesiredOrdinals()) {
    const card: Card = {
      id: `c_${crypto.randomUUID().slice(0, 12)}`,
      noteId: note.id,
      deckId: params.deckId,
      ord,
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
      flags: 0,
      suspended: false,
      buried: false,
      updatedAt: now,
      usn: 0,
    };
    await localDb.cards.put(card);
    await markDirty('cards', card.id);
  }
}

export async function deleteLocalNote(noteId: string): Promise<void> {
  const existing = await localDb.notes.get(noteId);
  if (!existing) return;
  const now = Date.now();
  await localDb.notes.put({ ...existing, deleted: true, updatedAt: now });
  await markDirty('notes', noteId);
  const cards = await localDb.cards.where('noteId').equals(noteId).toArray();
  for (const c of cards) {
    await localDb.cards.put({ ...c, deleted: true, updatedAt: now });
    await markDirty('cards', c.id);
  }
}

export async function recordLocalReview(
  card: Card,
  rating: ReviewRating,
  durationMs: number,
  comboBonusMultiplier = 1
): Promise<{
  previousCardSnapshot: Card;
  updatedCard: Card;
  reviewLog: ReviewLogEntry;
  xpGained: number;
  coinsGained: number;
  becameLeech: boolean;
  leechSuspended: boolean;
  updatedSettings: UserSettings;
}> {
  const [rawSettings, deck, deckConfigs] = await Promise.all([
    getMeta<Partial<UserSettings>>('settings', {}),
    localDb.decks.get(card.deckId),
    localDb.deckConfigs.toArray(),
  ]);
  const settings = normalizeUserSettings(rawSettings);
  const activeCfg = resolveDeckConfig(deck, deckConfigs);

  // If studying inside a Filtered Deck with `reschedule === false`, return card on pass without altering FSRS!
  let updatedCard: Card;
  let reviewLog: ReviewLogEntry;
  let xpGained = 10;
  let coinsGained = 2;
  let becameLeech = false;
  let leechSuspended = false;

  if (deck?.isFiltered && deck.filteredConfig && !deck.filteredConfig.reschedule) {
    const now = Date.now();
    if (rating === 1) {
      updatedCard = { ...card, due: now + 60_000, updatedAt: now };
    } else {
      updatedCard = {
        ...card,
        deckId: card.originalDeckId || 'deck-welcome',
        due: card.originalDue ?? card.due,
        originalDeckId: null,
        originalDue: null,
        updatedAt: now,
      };
    }
    reviewLog = {
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      cardId: card.id,
      deckId: card.deckId,
      rating,
      stateBefore: card.state,
      stabilityAfter: card.stability,
      difficultyAfter: card.difficulty,
      elapsedDays: card.elapsedDays,
      scheduledDays: card.scheduledDays,
      durationMs: Math.max(250, Math.min(60_000, durationMs)),
      reviewedAt: now,
      usn: 0,
    };
  } else {
    const outcome = applyCardReview(card, rating, durationMs, {
      ...activeCfg,
      desiredRetention: activeCfg.desiredRetention || settings.desiredRetention,
    });
    updatedCard = outcome.updatedCard;
    // If card graduated out of learning inside a rescheduling Filtered Deck, return it to home deck!
    if (deck?.isFiltered && updatedCard.state === 2 && card.originalDeckId) {
      updatedCard = {
        ...updatedCard,
        deckId: card.originalDeckId,
        originalDeckId: null,
        originalDue: null,
      };
    }
    reviewLog = outcome.reviewLog;
    xpGained = outcome.xpGained;
    coinsGained = outcome.coinsGained;
    becameLeech = outcome.becameLeech;
    leechSuspended = outcome.leechSuspended;

    if (becameLeech) {
      const note = await localDb.notes.get(card.noteId);
      if (note && !note.tags.includes('leech')) {
        const tagged: Note = {
          ...note,
          tags: [...note.tags, 'leech'],
          updatedAt: Date.now(),
        };
        await localDb.notes.put(tagged);
        await markDirty('notes', tagged.id);
      }
    }
  }

  await localDb.cards.put(updatedCard);
  await localDb.revlogs.put(reviewLog);
  await markDirty('cards', updatedCard.id);
  await markDirty('revlogs', reviewLog.id);

  // Fast indexed count of today's reviews (avoids O(N) full IndexedDB scan on every card rating!)
  const rolloverHour = settings.gamification.dayRolloverHour ?? 4;
  const startOfToday = getStartOfStudyDayMs(Date.now(), rolloverHour);
  const studiedToday = await localDb.revlogs
    .where('reviewedAt')
    .aboveOrEqual(startOfToday)
    .count();

  const safeMult = Math.max(1, Math.min(2, comboBonusMultiplier || 1));
  const finalXp = Math.round(xpGained * safeMult);

  const updatedSettings: UserSettings = {
    ...settings,
    gamification: awardGamificationProgress(
      settings.gamification,
      finalXp,
      coinsGained,
      studiedToday,
      0
    ),
    updatedAt: Date.now(),
  };
  const savedSettings = await saveLocalSettings(updatedSettings);

  return {
    previousCardSnapshot: card,
    updatedCard,
    reviewLog,
    updatedSettings: savedSettings,
    xpGained: finalXp,
    coinsGained,
    becameLeech,
    leechSuspended,
  };
}

export async function undoLocalReview(
  previousCard: Card,
  reviewLogId: string
): Promise<void> {
  await localDb.cards.put({ ...previousCard, updatedAt: Date.now() });
  await localDb.revlogs.delete(reviewLogId);
  await markDirty('cards', previousCard.id);
}

export async function updateLocalCardAction(
  cardId: string,
  action: {
    flags?: CardFlag;
    suspended?: boolean;
    buried?: boolean;
    reset?: boolean;
    due?: number;
    deckId?: string;
    customPosition?: number;
  }
): Promise<Card | undefined> {
  const existing = await localDb.cards.get(cardId);
  if (!existing) return undefined;
  const now = Date.now();
  const updated: Card = {
    ...existing,
    deckId: action.deckId !== undefined ? action.deckId : existing.deckId,
    due: action.due !== undefined ? action.due : existing.due,
    customPosition:
      action.customPosition !== undefined ? action.customPosition : existing.customPosition,
    flags: action.flags !== undefined ? action.flags : existing.flags,
    suspended: action.suspended !== undefined ? action.suspended : existing.suspended,
    buried: action.buried !== undefined ? action.buried : existing.buried,
    ...(action.reset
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
  };
  await localDb.cards.put(updated);
  await markDirty('cards', updated.id);
  return updated;
}

export async function applyNoteSiblingsActionLocal(
  noteId: string,
  action: { buried?: boolean; suspended?: boolean; toggleMarked?: boolean }
): Promise<void> {
  const now = Date.now();
  if (action.toggleMarked) {
    const note = await localDb.notes.get(noteId);
    if (note) {
      const has = note.tags.includes('marked');
      const nextTags = has ? note.tags.filter((t) => t !== 'marked') : [...note.tags, 'marked'];
      await localDb.notes.put({ ...note, tags: nextTags, updatedAt: now });
      await markDirty('notes', noteId);
    }
  }
  if (action.buried !== undefined || action.suspended !== undefined) {
    const siblings = await localDb.cards.where('noteId').equals(noteId).toArray();
    for (const c of siblings) {
      if (c.deleted) continue;
      await updateLocalCardAction(c.id, {
        buried: action.buried,
        suspended: action.suspended,
      });
    }
  }
}

/**
 * Batch Browser Operations (Move Deck, Add/Remove Tags, Set Due Date `0` or `3-7`, Reposition, Find & Replace)
 */
export async function batchBrowserCardsActionLocal(
  cardIds: string[],
  op:
    | { type: 'move_deck'; deckId: string }
    | { type: 'suspend'; value: boolean }
    | { type: 'bury'; value: boolean }
    | { type: 'flag'; flag: CardFlag }
    | { type: 'reset' }
    | { type: 'set_due_days'; spec: string }
    | { type: 'reposition'; start: number; step: number; randomize: boolean }
    | { type: 'add_tag'; tag: string }
    | { type: 'remove_tag'; tag: string }
    | { type: 'find_replace'; find: string; replace: string; useRegex: boolean }
): Promise<number> {
  const cards = (await localDb.cards.bulkGet(cardIds)).filter(Boolean) as Card[];
  if (cards.length === 0) return 0;
  const now = Date.now();

  if (op.type === 'add_tag' || op.type === 'remove_tag' || op.type === 'find_replace') {
    const noteIds = Array.from(new Set(cards.map((c) => c.noteId)));
    const notes = (await localDb.notes.bulkGet(noteIds)).filter(Boolean) as Note[];
    for (const n of notes) {
      if (op.type === 'add_tag') {
        const clean = op.tag.trim();
        if (clean && !n.tags.includes(clean)) {
          await localDb.notes.put({ ...n, tags: [...n.tags, clean], updatedAt: now });
          await markDirty('notes', n.id);
        }
      } else if (op.type === 'remove_tag') {
        const clean = op.tag.trim();
        await localDb.notes.put({
          ...n,
          tags: n.tags.filter((t) => t !== clean),
          updatedAt: now,
        });
        await markDirty('notes', n.id);
      } else if (op.type === 'find_replace' && op.find) {
        const nextFields = n.fields.map((f) => {
          if (op.useRegex) {
            try {
              return f.replace(new RegExp(op.find, 'g'), op.replace);
            } catch {
              return f;
            }
          }
          return f.split(op.find).join(op.replace);
        });
        await localDb.notes.put({ ...n, fields: nextFields, updatedAt: now });
        await markDirty('notes', n.id);
      }
    }
    return notes.length;
  }

  if (op.type === 'reposition') {
    const ordered = op.randomize ? [...cards].sort(() => Math.random() - 0.5) : [...cards];
    let pos = op.start;
    for (const c of ordered) {
      await updateLocalCardAction(c.id, { customPosition: pos, due: now + pos });
      pos += op.step;
    }
    return ordered.length;
  }

  for (const c of cards) {
    switch (op.type) {
      case 'move_deck':
        await updateLocalCardAction(c.id, { deckId: op.deckId });
        break;
      case 'suspend':
        await updateLocalCardAction(c.id, { suspended: op.value });
        break;
      case 'bury':
        await updateLocalCardAction(c.id, { buried: op.value });
        break;
      case 'flag':
        await updateLocalCardAction(c.id, { flags: op.flag });
        break;
      case 'reset':
        await updateLocalCardAction(c.id, { reset: true });
        break;
      case 'set_due_days': {
        const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(op.spec.trim());
        let days = 0;
        if (rangeMatch) {
          const min = parseInt(rangeMatch[1], 10);
          const max = Math.max(min, parseInt(rangeMatch[2], 10));
          days = min + Math.floor(Math.random() * (max - min + 1));
        } else {
          days = Math.max(0, parseInt(op.spec.trim(), 10) || 0);
        }
        await localDb.cards.put({
          ...c,
          state: c.state === 0 ? 2 : c.state,
          stability: Math.max(1, c.stability || days || 1),
          scheduledDays: days,
          due: now + days * 86_400_000,
          updatedAt: now,
        });
        await markDirty('cards', c.id);
        break;
      }
    }
  }
  return cards.length;
}

/**
 * CSV / TSV Offline-First Importer & Exporter
 */
export async function importCsvNotesLocal(params: {
  deckId: string;
  notetypeId: string;
  rows: Array<{ fields: string[]; tags: string[] }>;
}): Promise<{ importedNotes: number }> {
  let count = 0;
  for (const row of params.rows) {
    if (!row.fields.some((f) => f.trim().length > 0)) continue;
    await saveLocalNote({
      deckId: params.deckId,
      notetypeId: params.notetypeId,
      fields: row.fields,
      tags: row.tags,
    });
    count += 1;
  }
  return { importedNotes: count };
}

export async function exportDeckNotesToCsvString(
  deckId?: string,
  delimiter = '\t'
): Promise<string> {
  const [decks, notes, cards] = await Promise.all([
    localDb.decks.toArray(),
    localDb.notes.toArray(),
    localDb.cards.toArray(),
  ]);
  let targetDeckIds: Set<string> | null = null;
  if (deckId) {
    const root = decks.find((d) => d.id === deckId);
    if (root) {
      targetDeckIds = new Set(
        decks.filter((d) => d.id === root.id || d.name.startsWith(`${root.name}::`)).map((d) => d.id)
      );
    }
  }
  const allowedNoteIds = targetDeckIds
    ? new Set(cards.filter((c) => !c.deleted && targetDeckIds!.has(c.deckId)).map((c) => c.noteId))
    : null;

  const escapeCell = (val: string) => {
    const clean = val.replace(/\r?\n/g, '<br>');
    if (clean.includes(delimiter) || clean.includes('"')) {
      return `"${clean.replace(/"/g, '""')}"`;
    }
    return clean;
  };

  const lines: string[] = [];
  for (const n of notes) {
    if (n.deleted) continue;
    if (allowedNoteIds && !allowedNoteIds.has(n.id)) continue;
    const cols = [...n.fields.map(escapeCell), escapeCell(n.tags.join(' '))];
    lines.push(cols.join(delimiter));
  }
  return lines.join('\n');
}

export async function upsertLocalHashiNote(
  partial: Partial<HashiNote> & { title: string; content: string }
): Promise<HashiNote> {
  const existing = partial.id ? await localDb.hashiNotes.get(partial.id) : undefined;
  const item: HashiNote = {
    id: existing?.id || partial.id || `hn_${crypto.randomUUID().slice(0, 12)}`,
    title: partial.title.trim() || 'Nota Hashi',
    content: partial.content,
    deckId: partial.deckId !== undefined ? partial.deckId : existing?.deckId ?? null,
    cardId: partial.cardId !== undefined ? partial.cardId : existing?.cardId ?? null,
    pinned: partial.pinned !== undefined ? Boolean(partial.pinned) : Boolean(existing?.pinned),
    color: partial.color !== undefined ? partial.color : existing?.color ?? '',
    folder: partial.folder !== undefined ? partial.folder : existing?.folder ?? 'Geral',
    priority: partial.priority !== undefined ? partial.priority : existing?.priority ?? 'none',
    tags: partial.tags !== undefined ? partial.tags : existing?.tags ?? [],
    expiresAt:
      partial.expiresAt !== undefined ? partial.expiresAt : existing?.expiresAt ?? null,
    sortIndex:
      partial.sortIndex !== undefined ? partial.sortIndex : existing?.sortIndex ?? 0,
    trashedAt:
      partial.trashedAt !== undefined ? partial.trashedAt : existing?.trashedAt ?? null,
    deleted: Boolean(partial.deleted),
    updatedAt: Date.now(),
    usn: 0,
  };
  await localDb.hashiNotes.put(item);
  await markDirty('hashiNotes', item.id);
  return item;
}

let syncInFlight: Promise<{ pulledCards: number; pushedItems: number }> | null = null;
let queuedForceFullPull = false;

/**
 * Bidirectional Delta Sync between Local IndexedDB and Self-Hosted Docker Server
 * (respecting Kortex Sync Policy, queuing concurrent forceFullPull, and protecting concurrent local edits).
 */
export async function performDeltaSync(forceFullPull = false): Promise<{
  pulledCards: number;
  pushedItems: number;
}> {
  if (syncInFlight) {
    if (forceFullPull) queuedForceFullPull = true;
    const first = await syncInFlight;
    if (queuedForceFullPull) {
      queuedForceFullPull = false;
      return performDeltaSync(true);
    }
    return first;
  }
  syncInFlight = performDeltaSyncInternal(forceFullPull).finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

async function performDeltaSyncInternal(forceFullPull = false): Promise<{
  pulledCards: number;
  pushedItems: number;
}> {
  if (!getAuthToken()) {
    throw new Error('Conecte-se à sua conta do Homelab antes de sincronizar.');
  }

  const clientId = await getMeta<string>('clientId', 'cli_default');
  const lastSyncUsn = forceFullPull ? 0 : await getMeta<number>('lastSyncUsn', 0);
  const rawDirty = await getMeta<Partial<DirtyQueues>>('dirty', {});
  const dirty: DirtyQueues = { ...EMPTY_DIRTY, ...rawDirty };

  const [decks, deckConfigs, notetypes, notes, cards, revlogs, hashiNotes, settings] =
    await Promise.all([
      localDb.decks.bulkGet(dirty.decks),
      localDb.deckConfigs.bulkGet(dirty.deckConfigs),
      localDb.notetypes.bulkGet(dirty.notetypes),
      localDb.notes.bulkGet(dirty.notes),
      localDb.cards.bulkGet(dirty.cards),
      localDb.revlogs.bulkGet(dirty.revlogs),
      localDb.hashiNotes.bulkGet(dirty.hashiNotes),
      dirty.settingsDirty ? getMeta<UserSettings>('settings', createDefaultUserSettings()) : undefined,
    ]);

  const changes: SyncChangeset = {
    decks: decks.filter(Boolean) as Deck[],
    deckConfigs: deckConfigs.filter(Boolean) as DeckConfig[],
    notetypes: notetypes.filter(Boolean) as Notetype[],
    notes: notes.filter(Boolean) as Note[],
    cards: cards.filter(Boolean) as Card[],
    revlogs: revlogs.filter(Boolean) as ReviewLogEntry[],
    hashiNotes: hashiNotes.filter(Boolean) as HashiNote[],
    settings,
  };

  // Track exact timestamps of pushed records so edits made DURING the network call are NOT dropped
  const pushedDeckTs = new Map(changes.decks.map((x) => [x.id, x.updatedAt]));
  const pushedCfgTs = new Map((changes.deckConfigs || []).map((x) => [x.id, x.updatedAt]));
  const pushedNtTs = new Map(changes.notetypes.map((x) => [x.id, x.updatedAt]));
  const pushedNoteTs = new Map(changes.notes.map((x) => [x.id, x.updatedAt]));
  const pushedCardTs = new Map(changes.cards.map((x) => [x.id, x.updatedAt]));
  const pushedRevlogIds = new Set(changes.revlogs.map((x) => x.id));
  const pushedHashiTs = new Map(changes.hashiNotes.map((x) => [x.id, x.updatedAt]));
  const pushedSettingsTs = changes.settings?.updatedAt ?? 0;

  const pushedItems =
    changes.decks.length +
    (changes.deckConfigs?.length || 0) +
    changes.notetypes.length +
    changes.notes.length +
    changes.cards.length +
    changes.revlogs.length +
    changes.hashiNotes.length +
    (changes.settings ? 1 : 0);

  const pull = await syncWithServerApi({
    clientId,
    lastSyncUsn,
    changes,
  });

  await localDb.transaction(
    'rw',
    [
      localDb.decks,
      localDb.deckConfigs,
      localDb.notetypes,
      localDb.notes,
      localDb.cards,
      localDb.revlogs,
      localDb.hashiNotes,
      localDb.meta,
    ],
    async () => {
      // Read liveDirty BEFORE applying remote changes so concurrent local edits made while sync was in flight are NEVER clobbered!
      const liveDirty: DirtyQueues = {
        ...EMPTY_DIRTY,
        ...(await getMeta<Partial<DirtyQueues>>('dirty', {})),
      };

      const mergeTableSafely = async <T extends { id: string; updatedAt: number }>(
        incoming: T[] | undefined,
        dirtyIds: string[],
        pushedMap: Map<string, number>,
        table: Table<T, string>
      ): Promise<string[]> => {
        const dirtySet = new Set(dirtyIds);
        const existingDirtyRows = dirtyIds.length > 0 ? await table.bulkGet(dirtyIds) : [];
        const protectedLocal = new Map<string, number>();
        const remainingDirty: string[] = [];

        dirtyIds.forEach((id, idx) => {
          const sentTs = pushedMap.get(id);
          const row = existingDirtyRows[idx];
          // Still dirty if never sent in this request OR modified locally after we sent it
          if (sentTs === undefined || (row && row.updatedAt > sentTs)) {
            remainingDirty.push(id);
            if (row) protectedLocal.set(id, row.updatedAt);
          }
        });

        if (incoming && incoming.length > 0) {
          const toPut = incoming.filter((remoteItem) => {
            if (!dirtySet.has(remoteItem.id)) return true;
            const localTs = protectedLocal.get(remoteItem.id);
            return localTs === undefined || remoteItem.updatedAt > localTs;
          });
          if (toPut.length > 0) {
            await table.bulkPut(toPut);
          }
        }
        return remainingDirty;
      };

      const nextDirtyDeckConfigs = await mergeTableSafely(
        pull.changes.deckConfigs,
        liveDirty.deckConfigs,
        pushedCfgTs,
        localDb.deckConfigs
      );
      const nextDirtyNotetypes = await mergeTableSafely(
        pull.changes.notetypes,
        liveDirty.notetypes,
        pushedNtTs,
        localDb.notetypes
      );
      const nextDirtyDecks = await mergeTableSafely(
        pull.changes.decks,
        liveDirty.decks,
        pushedDeckTs,
        localDb.decks
      );
      const nextDirtyNotes = await mergeTableSafely(
        pull.changes.notes,
        liveDirty.notes,
        pushedNoteTs,
        localDb.notes
      );
      const nextDirtyCards = await mergeTableSafely(
        pull.changes.cards,
        liveDirty.cards,
        pushedCardTs,
        localDb.cards
      );
      if (pull.changes.revlogs.length) {
        await localDb.revlogs.bulkPut(pull.changes.revlogs);
      }
      const nextDirtyHashi = await mergeTableSafely(
        pull.changes.hashiNotes,
        liveDirty.hashiNotes,
        pushedHashiTs,
        localDb.hashiNotes
      );

      const localCurBefore = normalizeUserSettings(
        await getMeta<Partial<UserSettings>>('settings', {})
      );
      const localSettingsModifiedInFlight = Boolean(
        liveDirty.settingsDirty && (!pushedSettingsTs || localCurBefore.updatedAt > pushedSettingsTs)
      );

      if (pull.changes.settings && !localSettingsModifiedInFlight) {
        const localCur = localCurBefore;
        const remoteNorm = normalizeUserSettings(pull.changes.settings);
        const pol = localCur.syncPolicy;
        // Preserve device-local mobile/desktop preferences when merging settings from another device
        const devicePreserved = isNativeMobileRuntime()
          ? { mobileSettings: localCur.mobileSettings }
          : { desktopSettings: localCur.desktopSettings };
        if (!pol || pol.mode === 'everything') {
          await setMeta('settings', { ...remoteNorm, ...devicePreserved });
        } else if (pol.mode === 'theme_only') {
          await setMeta('settings', {
            ...localCur,
            themeName: remoteNorm.themeName,
            themeMode: remoteNorm.themeMode,
            customThemes: remoteNorm.customThemes,
          });
        } else if (pol.mode === 'games_only') {
          await setMeta('settings', {
            ...localCur,
            gamification: remoteNorm.gamification,
          });
        } else {
          await setMeta('settings', {
            ...localCur,
            ...(pol.syncTheme
              ? {
                  themeName: remoteNorm.themeName,
                  themeMode: remoteNorm.themeMode,
                  customThemes: remoteNorm.customThemes,
                }
              : {}),
            ...(pol.syncProfile ? { userName: remoteNorm.userName, profile: remoteNorm.profile } : {}),
            ...(pol.syncGames ? { gamification: remoteNorm.gamification } : {}),
            ...(pol.syncTools ? { studyTools: remoteNorm.studyTools } : {}),
            ...(pol.syncAssets
              ? { wallpaperDark: remoteNorm.wallpaperDark, wallpaperLight: remoteNorm.wallpaperLight }
              : {}),
            ...(pol.syncBento ? { bentoWidgets: remoteNorm.bentoWidgets } : {}),
          });
        }
      }

      const nextDirty: DirtyQueues = {
        decks: nextDirtyDecks,
        deckConfigs: nextDirtyDeckConfigs,
        notetypes: nextDirtyNotetypes,
        notes: nextDirtyNotes,
        cards: nextDirtyCards,
        revlogs: liveDirty.revlogs.filter((id) => !pushedRevlogIds.has(id)),
        hashiNotes: nextDirtyHashi,
        settingsDirty: localSettingsModifiedInFlight,
      };

      await setMeta('lastSyncUsn', pull.serverUsn);
      await setMeta('dirty', nextDirty);
    }
  );

  return {
    pulledCards: pull.changes.cards.length,
    pushedItems,
  };
}

export async function createLocalPreSyncBackup(): Promise<void> {
  const [decks, deckConfigs, notetypes, notes, cards, revlogs] = await Promise.all([
    localDb.decks.toArray(),
    localDb.deckConfigs.toArray(),
    localDb.notetypes.toArray(),
    localDb.notes.toArray(),
    localDb.cards.toArray(),
    localDb.revlogs.toArray(),
  ]);
  await setMeta('pre_full_sync_backup', {
    createdAt: Date.now(),
    decks,
    deckConfigs,
    notetypes,
    notes,
    cards,
    revlogs,
  });
}

export async function clearLocalSessionData(): Promise<void> {
  await clearOfflineMediaCache().catch(() => {});
  await localDb.transaction(
    'rw',
    [
      localDb.decks,
      localDb.deckConfigs,
      localDb.notetypes,
      localDb.notes,
      localDb.cards,
      localDb.revlogs,
      localDb.hashiNotes,
      localDb.meta,
    ],
    async () => {
      await Promise.all([
        localDb.decks.clear(),
        localDb.deckConfigs.clear(),
        localDb.notetypes.clear(),
        localDb.notes.clear(),
        localDb.cards.clear(),
        localDb.revlogs.clear(),
        localDb.hashiNotes.clear(),
        localDb.meta.clear(),
      ]);
    }
  );
}
