import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  computeDashboardAndSparklineStats,
  createDefaultDeckConfig,
  createDefaultUserSettings,
  createStockNotetypes,
  extractClozeOrdinals,
  extractImageOcclusionOrdinals,
  renderCardContent,
  stripHtmlForCheck,
  type Card,
  type Deck,
  type DeckConfig,
  type HashiNote,
  type Note,
  type Notetype,
  type ReviewLogEntry,
  type StudyDashboardStats,
  type SyncChangeset,
  type UserSettings,
  type BugReportItem,
  type SharedDeckSummary,
  type SharedDeckImportResult,
} from '@kortex/shared';
import { hashPassword } from './auth.js';

export interface DataPaths {
  rootDir: string;
  dbPath: string;
  mediaDir: string;
  chunksDir: string;
  backupsDir: string;
  downloadsDir: string;
}

export function sanitizeMediaFilename(raw: string): string {
  const base = path.basename(String(raw || '')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  if (!base || base === '.' || base === '..') return '';
  return base;
}

export function writeFileAtomic(targetPath: string, data: Buffer | Uint8Array): void {
  const dir = path.dirname(targetPath);
  const tmpPath = path.join(dir, `.tmp-${process.pid}-${crypto.randomUUID().slice(0, 8)}`);
  fs.writeFileSync(tmpPath, data);
  try {
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup error
    }
    throw err;
  }
}

export function ensureDataPaths(customRoot?: string): DataPaths {
  const rootDir = path.resolve(
    customRoot || process.env.KORTEX_DATA_DIR || process.env.OMUSUBI_DATA_DIR || './data'
  );
  const mediaDir = path.join(rootDir, 'media');
  const chunksDir = path.join(rootDir, 'chunks');
  const backupsDir = path.join(rootDir, 'backups');
  const downloadsDir = path.join(rootDir, 'downloads');
  for (const dir of [rootDir, mediaDir, chunksDir, backupsDir, downloadsDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const kortexDbPath = path.join(rootDir, 'kortex.sqlite');
  const legacyDbPath = path.join(rootDir, 'omusubi.sqlite');
  const dbPath =
    !fs.existsSync(kortexDbPath) && fs.existsSync(legacyDbPath) ? legacyDbPath : kortexDbPath;

  return {
    rootDir,
    dbPath,
    mediaDir,
    chunksDir,
    backupsDir,
    downloadsDir,
  };
}

export class OmusubiDatabase {
  public readonly db: DatabaseSync;
  public readonly paths: DataPaths;
  private shareSummaryCache = new Map<
    string,
    { summary: SharedDeckSummary | null; ownerUserId: string; ownerUsn: number; expiresAt: number }
  >();

  constructor(customRoot?: string, options?: { skipInit?: boolean }) {
    this.paths = ensureDataPaths(customRoot);
    this.db = new DatabaseSync(this.paths.dbPath);
    if (options?.skipInit) {
      this.db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;
        PRAGMA temp_store = MEMORY;
        PRAGMA cache_size = -32000;
      `);
    } else {
      this.initSchema();
      this.bootstrapDefaultAdmin();
    }
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      PRAGMA temp_store = MEMORY;
      PRAGMA cache_size = -32000;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        usn_counter INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS decks (
        id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT '',
        accent_color TEXT NOT NULL DEFAULT '',
        favorite INTEGER NOT NULL DEFAULT 0,
        new_limit INTEGER NOT NULL DEFAULT 25,
        review_limit INTEGER NOT NULL DEFAULT 200,
        preset_id TEXT NOT NULL DEFAULT 'preset-default',
        today_new_override_json TEXT,
        today_rev_override_json TEXT,
        is_filtered INTEGER NOT NULL DEFAULT 0,
        filtered_config_json TEXT,
        deleted INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        usn INTEGER NOT NULL,
        PRIMARY KEY (user_id, id)
      );

      CREATE TABLE IF NOT EXISTS deck_configs (
        id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        config_json TEXT NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        usn INTEGER NOT NULL,
        PRIMARY KEY (user_id, id)
      );

      CREATE TABLE IF NOT EXISTS notetypes (
        id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'normal',
        css TEXT NOT NULL DEFAULT '',
        fields_json TEXT NOT NULL,
        templates_json TEXT NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        usn INTEGER NOT NULL,
        PRIMARY KEY (user_id, id)
      );

      CREATE TABLE IF NOT EXISTS notes (
        id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        guid TEXT NOT NULL,
        notetype_id TEXT NOT NULL,
        fields_json TEXT NOT NULL,
        tags_json TEXT NOT NULL DEFAULT '[]',
        deleted INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        usn INTEGER NOT NULL,
        PRIMARY KEY (user_id, id)
      );
      CREATE INDEX IF NOT EXISTS idx_notes_guid ON notes (user_id, guid);
      CREATE INDEX IF NOT EXISTS idx_notes_usn ON notes (user_id, usn);

      CREATE TABLE IF NOT EXISTS cards (
        id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        note_id TEXT NOT NULL,
        deck_id TEXT NOT NULL,
        ord INTEGER NOT NULL DEFAULT 0,
        state INTEGER NOT NULL DEFAULT 0,
        due INTEGER NOT NULL,
        stability REAL NOT NULL DEFAULT 0,
        difficulty REAL NOT NULL DEFAULT 0,
        elapsed_days INTEGER NOT NULL DEFAULT 0,
        scheduled_days INTEGER NOT NULL DEFAULT 0,
        reps INTEGER NOT NULL DEFAULT 0,
        lapses INTEGER NOT NULL DEFAULT 0,
        step_index INTEGER NOT NULL DEFAULT 0,
        last_review INTEGER,
        flags INTEGER NOT NULL DEFAULT 0,
        suspended INTEGER NOT NULL DEFAULT 0,
        buried INTEGER NOT NULL DEFAULT 0,
        original_deck_id TEXT,
        original_due INTEGER,
        custom_position INTEGER,
        deleted INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        usn INTEGER NOT NULL,
        PRIMARY KEY (user_id, id)
      );
      CREATE INDEX IF NOT EXISTS idx_cards_sched ON cards (user_id, deck_id, state, due);
      CREATE INDEX IF NOT EXISTS idx_cards_note ON cards (user_id, note_id);
      CREATE INDEX IF NOT EXISTS idx_cards_usn ON cards (user_id, usn);

      CREATE TABLE IF NOT EXISTS revlog (
        id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        card_id TEXT NOT NULL,
        deck_id TEXT NOT NULL,
        rating INTEGER NOT NULL,
        state_before INTEGER NOT NULL,
        stability_after REAL NOT NULL,
        difficulty_after REAL NOT NULL,
        elapsed_days INTEGER NOT NULL,
        scheduled_days INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL,
        reviewed_at INTEGER NOT NULL,
        usn INTEGER NOT NULL,
        PRIMARY KEY (user_id, id)
      );
      CREATE INDEX IF NOT EXISTS idx_revlog_time ON revlog (user_id, reviewed_at);
      CREATE INDEX IF NOT EXISTS idx_revlog_usn ON revlog (user_id, usn);

      CREATE TABLE IF NOT EXISTS hashi_notes (
        id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        deck_id TEXT,
        card_id TEXT,
        pinned INTEGER NOT NULL DEFAULT 0,
        color TEXT NOT NULL DEFAULT '',
        trashed_at INTEGER,
        deleted INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        usn INTEGER NOT NULL,
        PRIMARY KEY (user_id, id)
      );

      CREATE TABLE IF NOT EXISTS user_settings (
        user_id TEXT PRIMARY KEY,
        settings_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        usn INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS media_files (
        user_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        sha1 TEXT NOT NULL,
        size INTEGER NOT NULL,
        mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, filename)
      );

      CREATE TABLE IF NOT EXISTS ankiweb_credentials (
        user_id TEXT PRIMARY KEY,
        ankiweb_username TEXT NOT NULL,
        encrypted_hkey TEXT NOT NULL,
        endpoint TEXT NOT NULL DEFAULT '',
        last_sync_at INTEGER NOT NULL DEFAULT 0,
        last_direction TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS social_profiles (
        user_id TEXT PRIMARY KEY,
        handle TEXT NOT NULL,
        bio TEXT NOT NULL DEFAULT '',
        is_public INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_social_handle ON social_profiles (handle);

      CREATE TABLE IF NOT EXISTS social_follows (
        follower_id TEXT NOT NULL,
        following_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (follower_id, following_id)
      );

      CREATE TABLE IF NOT EXISTS social_nudges (
        id TEXT PRIMARY KEY,
        from_user_id TEXT NOT NULL,
        to_user_id TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'encourage',
        message TEXT NOT NULL,
        seen INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_social_nudges_to ON social_nudges (to_user_id, created_at);

      CREATE TABLE IF NOT EXISTS bug_reports (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'bug',
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        page_url TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_bug_reports_created ON bug_reports (created_at DESC);

      CREATE TABLE IF NOT EXISTS shared_decks (
        code TEXT PRIMARY KEY,
        owner_user_id TEXT NOT NULL,
        deck_id TEXT NOT NULL,
        deck_name TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        default_parent_prefix TEXT NOT NULL DEFAULT '',
        include_subdecks INTEGER NOT NULL DEFAULT 1,
        is_public INTEGER NOT NULL DEFAULT 1,
        install_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_shared_decks_owner ON shared_decks (owner_user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_shared_decks_owner_deck ON shared_decks (owner_user_id, deck_id);
      CREATE INDEX IF NOT EXISTS idx_decks_user_usn ON decks (user_id, usn);
      CREATE INDEX IF NOT EXISTS idx_deck_configs_user_usn ON deck_configs (user_id, usn);
      CREATE INDEX IF NOT EXISTS idx_notetypes_user_usn ON notetypes (user_id, usn);
      CREATE INDEX IF NOT EXISTS idx_hashi_notes_user_usn ON hashi_notes (user_id, usn);
      CREATE INDEX IF NOT EXISTS idx_social_follows_following ON social_follows (following_id);
      CREATE INDEX IF NOT EXISTS idx_social_profiles_public ON social_profiles (is_public);
    `);

    // Incremental non-destructive migrations for existing Homelab SQLite files:
    this.ensureColumn('decks', 'preset_id', "TEXT NOT NULL DEFAULT 'preset-default'");
    this.ensureColumn('decks', 'today_new_override_json', 'TEXT');
    this.ensureColumn('decks', 'today_rev_override_json', 'TEXT');
    this.ensureColumn('decks', 'is_filtered', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('decks', 'filtered_config_json', 'TEXT');

    this.ensureColumn('cards', 'step_index', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('cards', 'original_deck_id', 'TEXT');
    this.ensureColumn('cards', 'original_due', 'INTEGER');
    this.ensureColumn('cards', 'custom_position', 'INTEGER');
    this.ensureColumn('notes', 'created_at', 'INTEGER');
    this.ensureColumn('cards', 'created_at', 'INTEGER');
    this.ensureColumn('revlog', 'scheduled_days_before', 'REAL');

    this.ensureColumn('hashi_notes', 'color', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('hashi_notes', 'trashed_at', 'INTEGER');
    this.ensureColumn('hashi_notes', 'folder', "TEXT NOT NULL DEFAULT 'Geral'");
    this.ensureColumn('hashi_notes', 'priority', "TEXT NOT NULL DEFAULT 'none'");
    this.ensureColumn('hashi_notes', 'tags_json', "TEXT NOT NULL DEFAULT '[]'");
    this.ensureColumn('hashi_notes', 'expires_at', 'INTEGER');
    this.ensureColumn('hashi_notes', 'sort_index', 'INTEGER NOT NULL DEFAULT 0');

    this.ensureColumn('users', 'email', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('users', 'display_name', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('users', 'learnhouse_id', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('users', 'avatar_url', "TEXT NOT NULL DEFAULT ''");

    // Ensure existing users get any newly added stock notetypes & default preset
    const users = this.db.prepare('SELECT id FROM users').all() as Array<{ id: string }>;
    const now = Date.now();
    for (const u of users) {
      const existingNts = new Set(this.getNotetypes(u.id).map((n) => n.id));
      for (const stock of createStockNotetypes(now)) {
        if (!existingNts.has(stock.id)) {
          this.upsertNotetype(u.id, { ...stock, usn: 0 });
        }
      }
      const cfgs = this.getDeckConfigs(u.id);
      if (!cfgs.some((c) => c.id === 'preset-default')) {
        this.upsertDeckConfig(u.id, createDefaultDeckConfig(now));
      }
    }

    // One-time clean migration: strip legacy forced '🍙' default icons on decks
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS app_migrations (
        key TEXT PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
    `);
    const migrated = this.db
      .prepare('SELECT 1 FROM app_migrations WHERE key = ?')
      .get('clear_legacy_onigiri_deck_icons_v1');
    if (!migrated) {
      this.db
        .prepare("UPDATE decks SET icon = '' WHERE icon = '🍙'")
        .run();
      this.db
        .prepare('INSERT INTO app_migrations (key, applied_at) VALUES (?, ?)')
        .run('clear_legacy_onigiri_deck_icons_v1', now);
    }
  }

  public nextUsn(userId: string): number {
    this.db
      .prepare('UPDATE users SET usn_counter = usn_counter + 1 WHERE id = ?')
      .run(userId);
    const row = this.db
      .prepare('SELECT usn_counter FROM users WHERE id = ?')
      .get(userId) as { usn_counter: number } | undefined;
    return row?.usn_counter ?? 1;
  }

  public getCurrentUsn(userId: string): number {
    const row = this.db
      .prepare('SELECT usn_counter FROM users WHERE id = ?')
      .get(userId) as { usn_counter: number } | undefined;
    return row?.usn_counter ?? 0;
  }

  public transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore if SQLite already rolled back the transaction
      }
      throw err;
    }
  }

  public readSnapshot<T>(fn: () => T): T {
    this.db.exec('BEGIN DEFERRED');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error
      }
      throw err;
    }
  }

  private bootstrapDefaultAdmin(): void {
    const countRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
    if (countRow.cnt > 0) return;

    const defaultUser =
      process.env.KORTEX_ADMIN_USER || process.env.OMUSUBI_ADMIN_USER || 'admin';
    const configuredPass = (
      process.env.KORTEX_ADMIN_PASSWORD || process.env.OMUSUBI_ADMIN_PASSWORD || ''
    ).trim();

    if (
      process.env.NODE_ENV === 'production' &&
      (!configuredPass || configuredPass === 'omusubi123' || configuredPass === 'troque-esta-senha-forte' || configuredPass.length < 10)
    ) {
      throw new Error(
        '[FATAL SECURITY] Defina KORTEX_ADMIN_PASSWORD (mín. 10 caracteres) no .env antes do primeiro boot em produção.'
      );
    }

    const defaultPass = configuredPass || 'omusubi123';
    this.createUserWithStarterPack(defaultUser, defaultPass);
  }

  public createUserWithStarterPack(
    username: string,
    passwordPlain: string
  ): { id: string; username: string } {
    const userId = `u_${crypto.randomUUID().slice(0, 12)}`;
    const now = Date.now();

    return this.transaction(() => {
      this.db
        .prepare(
          'INSERT INTO users (id, username, password_hash, usn_counter, created_at) VALUES (?, ?, ?, 1, ?)'
        )
        .run(userId, username.trim().toLowerCase(), hashPassword(passwordPlain), now);

      const settings = createDefaultUserSettings();
      settings.userName = username;
      settings.usn = 1;
      this.db
        .prepare(
          'INSERT INTO user_settings (user_id, settings_json, updated_at, usn) VALUES (?, ?, ?, 1)'
        )
        .run(userId, JSON.stringify(settings), now);

      this.upsertDeckConfig(userId, { ...createDefaultDeckConfig(now), usn: 1 });

      for (const nt of createStockNotetypes(now)) {
        this.upsertNotetype(userId, { ...nt, usn: 1 });
      }

      const welcomeDeck: Deck = {
        id: 'deck-welcome',
        name: 'Bem-vindo ao Onigiri',
        description: 'Baralho inicial para explorar o visual Onigiri, atalhos e motor FSRS.',
        icon: '',
        accentColor: '',
        favorite: false,
        newLimitPerDay: 25,
        reviewLimitPerDay: 200,
        presetId: 'preset-default',
        updatedAt: now,
        usn: 1,
      };
      this.upsertDeck(userId, welcomeDeck);

      this.createNoteAndCards(userId, {
        deckId: welcomeDeck.id,
        notetypeId: 'nt-basic',
        fields: [
          'O que é o algoritmo <b>FSRS</b> usado neste app?',
          '<b>Free Spaced Repetition Scheduler</b> — o agendador moderno oficial do Anki que calcula estabilidade e dificuldade reais da sua memória.',
        ],
        tags: ['omusubi', 'boas-vindas'],
      });

      this.createNoteAndCards(userId, {
        deckId: welcomeDeck.id,
        notetypeId: 'nt-cloze',
        fields: [
          'No Omusubi, seus pacotes {{c1::.apkg::formato do Anki}} (incluindo o formato moderno {{c2::anki21b com Zstandard}}) são sincronizados direto no seu {{c1::Homelab Docker}}.',
          'Funciona no PC (Tauri) e no Celular (PWA / Capacitor) com suporte Offline-First!',
        ],
        tags: ['omusubi', 'cloze'],
      });

      return { id: userId, username: username.trim().toLowerCase() };
    });
  }

  public findUserByUsername(username: string):
    | {
        id: string;
        username: string;
        password_hash: string;
        email?: string;
        display_name?: string;
        learnhouse_id?: string;
      }
    | undefined {
    const clean = username.trim().toLowerCase();
    return this.db
      .prepare(
        "SELECT id, username, password_hash, email, display_name, learnhouse_id FROM users WHERE username = ? OR (email != '' AND lower(email) = ?)"
      )
      .get(clean, clean) as
      | {
          id: string;
          username: string;
          password_hash: string;
          email?: string;
          display_name?: string;
          learnhouse_id?: string;
        }
      | undefined;
  }

  public upsertLearnHouseAccount(params: {
    learnhouseId: string;
    username: string;
    email: string;
    displayName: string;
    passwordPlain: string;
    avatarUrl?: string;
  }): { id: string; username: string; displayName: string } {
    const cleanEmail = params.email.trim().toLowerCase();
    const cleanHandle = (
      params.username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '') ||
      cleanEmail.split('@')[0] ||
      `aluno_${params.learnhouseId}`
    );

    // Security: NEVER auto-link a LearnHouse identity to a local account (where learnhouse_id = '')
    // by matching username alone — prevents Account Takeover of local accounts such as `admin`.
    const existing = this.db
      .prepare(
        "SELECT id, username, display_name FROM users WHERE (learnhouse_id != '' AND learnhouse_id = ?) OR (learnhouse_id != '' AND email != '' AND lower(email) = ?)"
      )
      .get(params.learnhouseId, cleanEmail) as
      | { id: string; username: string; display_name: string }
      | undefined;

    if (existing) {
      this.db
        .prepare(
          "UPDATE users SET password_hash = ?, email = ?, display_name = ?, learnhouse_id = ?, avatar_url = CASE WHEN ? != '' THEN ? ELSE avatar_url END WHERE id = ?"
        )
        .run(
          hashPassword(params.passwordPlain),
          cleanEmail,
          params.displayName || existing.display_name || existing.username,
          params.learnhouseId,
          params.avatarUrl || '',
          params.avatarUrl || '',
          existing.id
        );
      const currSettings = this.getSettings(existing.id);
      if (
        params.displayName &&
        (!currSettings.userName || currSettings.userName === 'Estudante')
      ) {
        this.saveSettings(existing.id, { ...currSettings, userName: params.displayName });
      }
      return {
        id: existing.id,
        username: existing.username,
        displayName: params.displayName || existing.display_name || existing.username,
      };
    }

    // Ensure unique username if handle collides
    let finalUsername = cleanHandle;
    if (this.db.prepare('SELECT 1 FROM users WHERE username = ?').get(finalUsername)) {
      finalUsername = `${cleanHandle}_${crypto.randomUUID().slice(0, 4)}`;
    }
    const created = this.createUserWithStarterPack(finalUsername, params.passwordPlain);
    this.db
      .prepare(
        'UPDATE users SET email = ?, display_name = ?, learnhouse_id = ?, avatar_url = ? WHERE id = ?'
      )
      .run(
        cleanEmail,
        params.displayName || finalUsername,
        params.learnhouseId,
        params.avatarUrl || '',
        created.id
      );
    if (params.displayName) {
      const currSettings = this.getSettings(created.id);
      this.saveSettings(created.id, { ...currSettings, userName: params.displayName });
    }
    return {
      id: created.id,
      username: created.username,
      displayName: params.displayName || created.username,
    };
  }

  public upsertDeckConfig(userId: string, cfg: DeckConfig): DeckConfig {
    const usn = cfg.usn > 0 ? cfg.usn : this.nextUsn(userId);
    const updated: DeckConfig = {
      ...createDefaultDeckConfig(),
      ...cfg,
      usn,
      updatedAt: cfg.updatedAt || Date.now(),
    };
    this.db
      .prepare(`
        INSERT INTO deck_configs (id, user_id, config_json, deleted, updated_at, usn)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, id) DO UPDATE SET
          config_json = excluded.config_json,
          deleted = excluded.deleted,
          updated_at = excluded.updated_at,
          usn = excluded.usn
      `)
      .run(
        updated.id,
        userId,
        JSON.stringify(updated),
        updated.deleted ? 1 : 0,
        updated.updatedAt,
        updated.usn
      );
    return updated;
  }

  public getDeckConfigs(userId: string, sinceUsn = 0): DeckConfig[] {
    const rows = this.db
      .prepare('SELECT * FROM deck_configs WHERE user_id = ? AND usn > ?')
      .all(userId, sinceUsn) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      ...createDefaultDeckConfig(),
      ...JSON.parse(String(r.config_json || '{}')),
      id: String(r.id),
      deleted: Boolean(r.deleted),
      updatedAt: Number(r.updated_at),
      usn: Number(r.usn),
    }));
  }

  public upsertDeck(userId: string, deck: Deck): Deck {
    const usn = deck.usn > 0 ? deck.usn : this.nextUsn(userId);
    const updated: Deck = { ...deck, usn, updatedAt: deck.updatedAt || Date.now() };
    this.db
      .prepare(`
        INSERT INTO decks (
          id, user_id, name, description, icon, accent_color, favorite,
          new_limit, review_limit, preset_id, today_new_override_json,
          today_rev_override_json, is_filtered, filtered_config_json,
          deleted, updated_at, usn
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, id) DO UPDATE SET
          name = excluded.name,
          description = excluded.description,
          icon = excluded.icon,
          accent_color = excluded.accent_color,
          favorite = excluded.favorite,
          new_limit = excluded.new_limit,
          review_limit = excluded.review_limit,
          preset_id = excluded.preset_id,
          today_new_override_json = excluded.today_new_override_json,
          today_rev_override_json = excluded.today_rev_override_json,
          is_filtered = excluded.is_filtered,
          filtered_config_json = excluded.filtered_config_json,
          deleted = excluded.deleted,
          updated_at = excluded.updated_at,
          usn = excluded.usn
      `)
      .run(
        updated.id,
        userId,
        updated.name,
        updated.description || '',
        updated.icon || '',
        updated.accentColor || '',
        updated.favorite ? 1 : 0,
        updated.newLimitPerDay ?? 25,
        updated.reviewLimitPerDay ?? 200,
        updated.presetId || 'preset-default',
        updated.todayNewLimitOverride ? JSON.stringify(updated.todayNewLimitOverride) : null,
        updated.todayReviewLimitOverride ? JSON.stringify(updated.todayReviewLimitOverride) : null,
        updated.isFiltered ? 1 : 0,
        updated.filteredConfig ? JSON.stringify(updated.filteredConfig) : null,
        updated.deleted ? 1 : 0,
        updated.updatedAt,
        updated.usn
      );
    return updated;
  }

  public upsertNotetype(userId: string, nt: Notetype): Notetype {
    const usn = nt.usn > 0 ? nt.usn : this.nextUsn(userId);
    const updated: Notetype = { ...nt, usn, updatedAt: nt.updatedAt || Date.now() };
    this.db
      .prepare(`
        INSERT INTO notetypes (id, user_id, name, kind, css, fields_json, templates_json, deleted, updated_at, usn)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, id) DO UPDATE SET
          name = excluded.name,
          kind = excluded.kind,
          css = excluded.css,
          fields_json = excluded.fields_json,
          templates_json = excluded.templates_json,
          deleted = excluded.deleted,
          updated_at = excluded.updated_at,
          usn = excluded.usn
      `)
      .run(
        updated.id,
        userId,
        updated.name,
        updated.kind,
        updated.css,
        JSON.stringify(updated.fields),
        JSON.stringify(updated.templates),
        updated.deleted ? 1 : 0,
        updated.updatedAt,
        updated.usn
      );
    return updated;
  }

  public upsertNote(userId: string, note: Note): Note {
    const usn = note.usn > 0 ? note.usn : this.nextUsn(userId);
    const updated: Note = { ...note, usn, updatedAt: note.updatedAt || Date.now() };
    this.db
      .prepare(`
        INSERT INTO notes (id, user_id, guid, notetype_id, fields_json, tags_json, deleted, updated_at, usn)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, id) DO UPDATE SET
          guid = excluded.guid,
          notetype_id = excluded.notetype_id,
          fields_json = excluded.fields_json,
          tags_json = excluded.tags_json,
          deleted = excluded.deleted,
          updated_at = excluded.updated_at,
          usn = excluded.usn
      `)
      .run(
        updated.id,
        userId,
        updated.guid,
        updated.notetypeId,
        JSON.stringify(updated.fields),
        JSON.stringify(updated.tags || []),
        updated.deleted ? 1 : 0,
        updated.updatedAt,
        updated.usn
      );
    return updated;
  }

  public upsertCard(userId: string, card: Card): Card {
    const usn = card.usn > 0 ? card.usn : this.nextUsn(userId);
    const updated: Card = { ...card, usn, updatedAt: card.updatedAt || Date.now() };
    this.db
      .prepare(`
        INSERT INTO cards (
          id, user_id, note_id, deck_id, ord, state, due, stability, difficulty,
          elapsed_days, scheduled_days, reps, lapses, step_index, last_review, flags,
          suspended, buried, original_deck_id, original_due, custom_position,
          deleted, updated_at, usn
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, id) DO UPDATE SET
          note_id = excluded.note_id,
          deck_id = excluded.deck_id,
          ord = excluded.ord,
          state = excluded.state,
          due = excluded.due,
          stability = excluded.stability,
          difficulty = excluded.difficulty,
          elapsed_days = excluded.elapsed_days,
          scheduled_days = excluded.scheduled_days,
          reps = excluded.reps,
          lapses = excluded.lapses,
          step_index = excluded.step_index,
          last_review = excluded.last_review,
          flags = excluded.flags,
          suspended = excluded.suspended,
          buried = excluded.buried,
          original_deck_id = excluded.original_deck_id,
          original_due = excluded.original_due,
          custom_position = excluded.custom_position,
          deleted = excluded.deleted,
          updated_at = excluded.updated_at,
          usn = excluded.usn
      `)
      .run(
        updated.id,
        userId,
        updated.noteId,
        updated.deckId,
        updated.ord,
        updated.state,
        updated.due,
        updated.stability,
        updated.difficulty,
        updated.elapsedDays,
        updated.scheduledDays,
        updated.reps,
        updated.lapses,
        updated.stepIndex ?? 0,
        updated.lastReview ?? null,
        updated.flags ?? 0,
        updated.suspended ? 1 : 0,
        updated.buried ? 1 : 0,
        updated.originalDeckId ?? null,
        updated.originalDue ?? null,
        updated.customPosition ?? null,
        updated.deleted ? 1 : 0,
        updated.updatedAt,
        updated.usn
      );
    return updated;
  }

  public insertRevlog(userId: string, entry: ReviewLogEntry): ReviewLogEntry {
    const usn = entry.usn > 0 ? entry.usn : this.nextUsn(userId);
    const saved: ReviewLogEntry = { ...entry, usn };
    this.db
      .prepare(`
        INSERT OR IGNORE INTO revlog (
          id, user_id, card_id, deck_id, rating, state_before,
          stability_after, difficulty_after, elapsed_days, scheduled_days_before,
          scheduled_days, duration_ms, reviewed_at, usn
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        saved.id,
        userId,
        saved.cardId,
        saved.deckId,
        saved.rating,
        saved.stateBefore,
        saved.stabilityAfter,
        saved.difficultyAfter,
        saved.elapsedDays,
        saved.scheduledDaysBefore ?? null,
        saved.scheduledDays,
        saved.durationMs,
        saved.reviewedAt,
        saved.usn
      );
    return saved;
  }

  public upsertHashiNote(userId: string, item: HashiNote): HashiNote {
    const usn = item.usn > 0 ? item.usn : this.nextUsn(userId);
    const updated: HashiNote = { ...item, usn, updatedAt: item.updatedAt || Date.now() };
    this.db
      .prepare(`
        INSERT INTO hashi_notes (
          id, user_id, title, content, deck_id, card_id, pinned, color,
          folder, priority, tags_json, expires_at, sort_index,
          trashed_at, deleted, updated_at, usn
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, id) DO UPDATE SET
          title = excluded.title,
          content = excluded.content,
          deck_id = excluded.deck_id,
          card_id = excluded.card_id,
          pinned = excluded.pinned,
          color = excluded.color,
          folder = excluded.folder,
          priority = excluded.priority,
          tags_json = excluded.tags_json,
          expires_at = excluded.expires_at,
          sort_index = excluded.sort_index,
          trashed_at = excluded.trashed_at,
          deleted = excluded.deleted,
          updated_at = excluded.updated_at,
          usn = excluded.usn
      `)
      .run(
        updated.id,
        userId,
        updated.title,
        updated.content,
        updated.deckId,
        updated.cardId,
        updated.pinned ? 1 : 0,
        updated.color || '',
        updated.folder || 'Geral',
        updated.priority || 'none',
        JSON.stringify(updated.tags || []),
        updated.expiresAt ?? null,
        updated.sortIndex ?? 0,
        updated.trashedAt ?? null,
        updated.deleted ? 1 : 0,
        updated.updatedAt,
        updated.usn
      );
    return updated;
  }

  public getSettings(userId: string): UserSettings {
    const defaults = createDefaultUserSettings();
    const row = this.db
      .prepare('SELECT settings_json FROM user_settings WHERE user_id = ?')
      .get(userId) as { settings_json: string } | undefined;
    if (!row) {
      this.saveSettings(userId, defaults);
      return defaults;
    }
    const parsed = JSON.parse(row.settings_json) as Partial<UserSettings>;
    // Upgrade legacy pixelated PNG wallpaper URLs if still stored on server
    const fixWp = (url: string | undefined, def: string) => {
      if (!url) return url ?? def;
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
    };

    return {
      ...defaults,
      ...parsed,
      wallpaperDark: fixWp(parsed.wallpaperDark, defaults.wallpaperDark),
      wallpaperLight: fixWp(parsed.wallpaperLight, defaults.wallpaperLight),
      profile: { ...defaults.profile!, ...(parsed.profile || {}) },
      syncPolicy: { ...defaults.syncPolicy!, ...(parsed.syncPolicy || {}) },
      immersion: { ...defaults.immersion!, ...(parsed.immersion || {}) },
      typography: { ...defaults.typography!, ...(parsed.typography || {}) },
      menuStyle: { ...defaults.menuStyle!, ...(parsed.menuStyle || {}) },
      sidebarStyle: { ...defaults.sidebarStyle!, ...(parsed.sidebarStyle || {}) },
      overviewStyle: { ...defaults.overviewStyle!, ...(parsed.overviewStyle || {}) },
      reviewerStyle: { ...defaults.reviewerStyle!, ...(parsed.reviewerStyle || {}) },
      studyTools: { ...defaults.studyTools!, ...(parsed.studyTools || {}) },
      komeSettings: {
        ...defaults.komeSettings!,
        ...(parsed.komeSettings || {}),
        activeCardColors: {
          ...defaults.komeSettings!.activeCardColors,
          ...(parsed.komeSettings?.activeCardColors || {}),
        },
      },
      galleryAssets: Array.isArray(parsed.galleryAssets)
        ? parsed.galleryAssets
        : defaults.galleryAssets,
      mobileSettings: { ...defaults.mobileSettings!, ...(parsed.mobileSettings || {}) },
      desktopSettings: { ...defaults.desktopSettings!, ...(parsed.desktopSettings || {}) },
      gamification: {
        ...defaults.gamification,
        ...(parsed.gamification || {}),
        companion: {
          ...defaults.gamification.companion,
          ...(parsed.gamification?.companion || {}),
        },
      },
    };
  }

  public saveSettings(userId: string, settings: UserSettings): UserSettings {
    const usn = this.nextUsn(userId);
    const updated: UserSettings = { ...settings, updatedAt: Date.now(), usn };
    this.db
      .prepare(`
        INSERT INTO user_settings (user_id, settings_json, updated_at, usn)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          settings_json = excluded.settings_json,
          updated_at = excluded.updated_at,
          usn = excluded.usn
      `)
      .run(userId, JSON.stringify(updated), updated.updatedAt, usn);
    return updated;
  }

  public createNoteAndCards(
    userId: string,
    params: { deckId: string; notetypeId: string; fields: string[]; tags: string[] }
  ): { note: Note; cards: Card[] } {
    const now = Date.now();
    const usn = this.nextUsn(userId);
    const nt = this.getNotetypes(userId).find((n) => n.id === params.notetypeId);
    if (!nt) {
      throw new Error(`Modelo de nota ${params.notetypeId} não encontrado.`);
    }

    const note: Note = {
      id: `n_${crypto.randomUUID().slice(0, 12)}`,
      guid: crypto.randomUUID().replace(/-/g, '').slice(0, 10),
      notetypeId: nt.id,
      fields: params.fields,
      tags: params.tags,
      updatedAt: now,
      usn,
    };
    this.upsertNote(userId, note);

    let ordinals: number[] = [];
    if (nt.kind === 'cloze') {
      const ords = extractClozeOrdinals(params.fields);
      ordinals = ords.length > 0 ? ords : [0];
    } else if (nt.kind === 'image_occlusion') {
      ordinals = extractImageOcclusionOrdinals(params.fields[1] || '[]');
    } else {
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
          ordinals.push(tpl.ord);
        }
      }
    }

    const cards: Card[] = ordinals.map((ord) =>
      this.upsertCard(userId, {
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
        usn,
      })
    );

    return { note, cards };
  }

  public getDecks(userId: string, sinceUsn = 0): Deck[] {
    const rows = this.db
      .prepare('SELECT * FROM decks WHERE user_id = ? AND usn > ?')
      .all(userId, sinceUsn) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      description: String(r.description || ''),
      icon: String(r.icon ?? ''),
      accentColor: String(r.accent_color || ''),
      favorite: Boolean(r.favorite),
      newLimitPerDay: Number(r.new_limit ?? 25),
      reviewLimitPerDay: Number(r.review_limit ?? 200),
      presetId: String(r.preset_id || 'preset-default'),
      todayNewLimitOverride: r.today_new_override_json
        ? JSON.parse(String(r.today_new_override_json))
        : null,
      todayReviewLimitOverride: r.today_rev_override_json
        ? JSON.parse(String(r.today_rev_override_json))
        : null,
      isFiltered: Boolean(r.is_filtered),
      filteredConfig: r.filtered_config_json
        ? JSON.parse(String(r.filtered_config_json))
        : null,
      deleted: Boolean(r.deleted),
      updatedAt: Number(r.updated_at),
      usn: Number(r.usn),
    }));
  }

  private mapNotetypeRow(r: Record<string, unknown>): Notetype {
    return {
      id: String(r.id),
      name: String(r.name),
      kind: (
        r.kind === 'cloze'
          ? 'cloze'
          : r.kind === 'image_occlusion'
          ? 'image_occlusion'
          : 'normal'
      ) as Notetype['kind'],
      css: String(r.css || ''),
      fields: JSON.parse(String(r.fields_json || '[]')),
      templates: JSON.parse(String(r.templates_json || '[]')),
      deleted: Boolean(r.deleted),
      updatedAt: Number(r.updated_at),
      usn: Number(r.usn),
    };
  }

  private mapNoteRow(r: Record<string, unknown>): Note {
    return {
      id: String(r.id),
      guid: String(r.guid),
      notetypeId: String(r.notetype_id),
      fields: JSON.parse(String(r.fields_json || '[]')),
      tags: JSON.parse(String(r.tags_json || '[]')),
      deleted: Boolean(r.deleted),
      createdAt:
        r.created_at !== null && r.created_at !== undefined
          ? Number(r.created_at)
          : Number(r.updated_at),
      updatedAt: Number(r.updated_at),
      usn: Number(r.usn),
    };
  }

  private mapCardRow(r: Record<string, unknown>): Card {
    return {
      id: String(r.id),
      noteId: String(r.note_id),
      deckId: String(r.deck_id),
      ord: Number(r.ord),
      state: Number(r.state) as Card['state'],
      due: Number(r.due),
      stability: Number(r.stability),
      difficulty: Number(r.difficulty),
      elapsedDays: Number(r.elapsed_days),
      scheduledDays: Number(r.scheduled_days),
      reps: Number(r.reps),
      lapses: Number(r.lapses),
      stepIndex: Number(r.step_index ?? 0),
      lastReview: r.last_review !== null ? Number(r.last_review) : null,
      flags: Number(r.flags) as Card['flags'],
      suspended: Boolean(r.suspended),
      buried: Boolean(r.buried),
      originalDeckId: r.original_deck_id ? String(r.original_deck_id) : null,
      originalDue:
        r.original_due !== null && r.original_due !== undefined
          ? Number(r.original_due)
          : null,
      customPosition:
        r.custom_position !== null && r.custom_position !== undefined
          ? Number(r.custom_position)
          : undefined,
      deleted: Boolean(r.deleted),
      createdAt:
        r.created_at !== null && r.created_at !== undefined
          ? Number(r.created_at)
          : Number(r.updated_at),
      updatedAt: Number(r.updated_at),
      usn: Number(r.usn),
    };
  }

  public getNotetypes(userId: string, sinceUsn = 0): Notetype[] {
    const rows = this.db
      .prepare('SELECT * FROM notetypes WHERE user_id = ? AND usn > ?')
      .all(userId, sinceUsn) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapNotetypeRow(r));
  }

  public getDeckById(userId: string, deckId: string): Deck | undefined {
    const r = this.db
      .prepare('SELECT * FROM decks WHERE user_id = ? AND id = ?')
      .get(userId, deckId) as Record<string, unknown> | undefined;
    if (!r) return undefined;
    return {
      id: String(r.id),
      name: String(r.name),
      description: String(r.description || ''),
      icon: String(r.icon || ''),
      accentColor: String(r.accent_color || ''),
      favorite: Boolean(r.favorite),
      newLimitPerDay: Number(r.new_limit),
      reviewLimitPerDay: Number(r.review_limit),
      presetId: r.preset_id ? String(r.preset_id) : 'preset-default',
      todayNewLimitOverride: r.today_new_override_json
        ? JSON.parse(String(r.today_new_override_json))
        : null,
      todayReviewLimitOverride: r.today_rev_override_json
        ? JSON.parse(String(r.today_rev_override_json))
        : null,
      isFiltered: Boolean(r.is_filtered),
      filteredConfig: r.filtered_config_json
        ? JSON.parse(String(r.filtered_config_json))
        : null,
      deleted: Boolean(r.deleted),
      updatedAt: Number(r.updated_at),
      usn: Number(r.usn),
    };
  }

  public getNoteById(userId: string, noteId: string): Note | undefined {
    const r = this.db
      .prepare('SELECT * FROM notes WHERE user_id = ? AND id = ?')
      .get(userId, noteId) as Record<string, unknown> | undefined;
    return r ? this.mapNoteRow(r) : undefined;
  }

  public getCardById(userId: string, cardId: string): Card | undefined {
    const r = this.db
      .prepare('SELECT * FROM cards WHERE user_id = ? AND id = ?')
      .get(userId, cardId) as Record<string, unknown> | undefined;
    return r ? this.mapCardRow(r) : undefined;
  }

  public getNotes(userId: string, sinceUsn = 0): Note[] {
    const rows = this.db
      .prepare('SELECT * FROM notes WHERE user_id = ? AND usn > ?')
      .all(userId, sinceUsn) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapNoteRow(r));
  }

  public getCards(userId: string, sinceUsn = 0): Card[] {
    const rows = this.db
      .prepare('SELECT * FROM cards WHERE user_id = ? AND usn > ?')
      .all(userId, sinceUsn) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapCardRow(r));
  }

  public getRevlogs(userId: string, sinceUsn = 0): ReviewLogEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM revlog WHERE user_id = ? AND usn > ? ORDER BY reviewed_at ASC')
      .all(userId, sinceUsn) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      cardId: String(r.card_id),
      deckId: String(r.deck_id),
      rating: Number(r.rating) as ReviewLogEntry['rating'],
      stateBefore: Number(r.state_before) as ReviewLogEntry['stateBefore'],
      stabilityAfter: Number(r.stability_after),
      difficultyAfter: Number(r.difficulty_after),
      elapsedDays: Number(r.elapsed_days),
      scheduledDaysBefore:
        r.scheduled_days_before !== null && r.scheduled_days_before !== undefined
          ? Number(r.scheduled_days_before)
          : undefined,
      scheduledDays: Number(r.scheduled_days),
      durationMs: Number(r.duration_ms),
      reviewedAt: Number(r.reviewed_at),
      usn: Number(r.usn),
    }));
  }

  public getHashiNotes(userId: string, sinceUsn = 0): HashiNote[] {
    const rows = this.db
      .prepare('SELECT * FROM hashi_notes WHERE user_id = ? AND usn > ? ORDER BY updated_at DESC')
      .all(userId, sinceUsn) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      content: String(r.content),
      deckId: r.deck_id ? String(r.deck_id) : null,
      cardId: r.card_id ? String(r.card_id) : null,
      pinned: Boolean(r.pinned),
      color: String(r.color || ''),
      folder: r.folder ? String(r.folder) : 'Geral',
      priority: (r.priority ? String(r.priority) : 'none') as HashiNote['priority'],
      tags: r.tags_json ? JSON.parse(String(r.tags_json)) : [],
      expiresAt:
        r.expires_at !== null && r.expires_at !== undefined ? Number(r.expires_at) : null,
      sortIndex: r.sort_index !== null && r.sort_index !== undefined ? Number(r.sort_index) : 0,
      trashedAt: r.trashed_at !== null && r.trashed_at !== undefined ? Number(r.trashed_at) : null,
      deleted: Boolean(r.deleted),
      updatedAt: Number(r.updated_at),
      usn: Number(r.usn),
    }));
  }

  public getChangesSince(userId: string, sinceUsn: number): SyncChangeset {
    const settingsRow = this.db
      .prepare('SELECT usn FROM user_settings WHERE user_id = ?')
      .get(userId) as { usn: number } | undefined;

    return {
      decks: this.getDecks(userId, sinceUsn),
      deckConfigs: this.getDeckConfigs(userId, sinceUsn),
      notetypes: this.getNotetypes(userId, sinceUsn),
      notes: this.getNotes(userId, sinceUsn),
      cards: this.getCards(userId, sinceUsn),
      revlogs: this.getRevlogs(userId, sinceUsn),
      hashiNotes: this.getHashiNotes(userId, sinceUsn),
      settings: settingsRow && settingsRow.usn > sinceUsn ? this.getSettings(userId) : undefined,
    };
  }

  public getAtomicSyncSnapshot(
    userId: string,
    sinceUsn: number,
    includeMediaManifest = false
  ): {
    serverUsn: number;
    changes: SyncChangeset;
    mediaManifest: Array<{ filename: string; sha1: string; size: number }>;
  } {
    return this.readSnapshot(() => ({
      serverUsn: this.getCurrentUsn(userId),
      changes: this.getChangesSince(userId, sinceUsn),
      mediaManifest: includeMediaManifest ? this.getMediaManifest(userId) : [],
    }));
  }

  public applyClientChanges(userId: string, changes: SyncChangeset): void {
    const hasAny =
      (changes.deckConfigs?.length || 0) > 0 ||
      (changes.notetypes?.length || 0) > 0 ||
      (changes.decks?.length || 0) > 0 ||
      (changes.notes?.length || 0) > 0 ||
      (changes.cards?.length || 0) > 0 ||
      (changes.revlogs?.length || 0) > 0 ||
      (changes.hashiNotes?.length || 0) > 0 ||
      Boolean(changes.settings);
    if (!hasAny) return;

    this.transaction(() => {
      // Single batch USN avoids inflating usn_counter N times per sync request
      const batchUsn = this.nextUsn(userId);
      for (const cfg of changes.deckConfigs || []) {
        const existing = this.db
          .prepare('SELECT updated_at FROM deck_configs WHERE user_id = ? AND id = ?')
          .get(userId, cfg.id) as { updated_at: number } | undefined;
        if (!existing || cfg.updatedAt >= existing.updated_at) {
          this.upsertDeckConfig(userId, { ...cfg, usn: batchUsn });
        }
      }
      for (const nt of changes.notetypes || []) {
        const existing = this.db
          .prepare('SELECT updated_at FROM notetypes WHERE user_id = ? AND id = ?')
          .get(userId, nt.id) as { updated_at: number } | undefined;
        if (!existing || nt.updatedAt >= existing.updated_at) {
          this.upsertNotetype(userId, { ...nt, usn: batchUsn });
        }
      }
      for (const deck of changes.decks || []) {
        const existing = this.db
          .prepare('SELECT updated_at FROM decks WHERE user_id = ? AND id = ?')
          .get(userId, deck.id) as { updated_at: number } | undefined;
        if (!existing || deck.updatedAt >= existing.updated_at) {
          this.upsertDeck(userId, { ...deck, usn: batchUsn });
        }
      }
      for (const note of changes.notes || []) {
        const existing = this.db
          .prepare('SELECT updated_at FROM notes WHERE user_id = ? AND id = ?')
          .get(userId, note.id) as { updated_at: number } | undefined;
        if (!existing || note.updatedAt >= existing.updated_at) {
          this.upsertNote(userId, { ...note, usn: batchUsn });
        }
      }
      for (const card of changes.cards || []) {
        const existing = this.db
          .prepare('SELECT updated_at FROM cards WHERE user_id = ? AND id = ?')
          .get(userId, card.id) as { updated_at: number } | undefined;
        if (!existing || card.updatedAt >= existing.updated_at) {
          this.upsertCard(userId, { ...card, usn: batchUsn });
        }
      }
      for (const rev of changes.revlogs || []) {
        this.insertRevlog(userId, { ...rev, usn: batchUsn });
      }
      for (const hn of changes.hashiNotes || []) {
        const existing = this.db
          .prepare('SELECT updated_at FROM hashi_notes WHERE user_id = ? AND id = ?')
          .get(userId, hn.id) as { updated_at: number } | undefined;
        if (!existing || hn.updatedAt >= existing.updated_at) {
          this.upsertHashiNote(userId, { ...hn, usn: batchUsn });
        }
      }
      if (changes.settings) {
        const existing = this.db
          .prepare('SELECT updated_at FROM user_settings WHERE user_id = ?')
          .get(userId) as { updated_at: number } | undefined;
        if (!existing || changes.settings.updatedAt >= existing.updated_at) {
          this.saveSettings(userId, changes.settings);
        }
      }
    });
  }

  public registerMediaFile(
    userId: string,
    filename: string,
    buffer: Buffer,
    mimeType = 'application/octet-stream'
  ): { filename: string; sha1: string; size: number } {
    const safeName = sanitizeMediaFilename(filename);
    if (!safeName) {
      throw new Error('Nome de arquivo de mídia inválido.');
    }
    const userMediaDir = path.resolve(this.paths.mediaDir, userId);
    fs.mkdirSync(userMediaDir, { recursive: true });
    const targetPath = path.resolve(userMediaDir, safeName);
    if (!targetPath.startsWith(userMediaDir + path.sep)) {
      throw new Error('Caminho de mídia inválido.');
    }
    // Atomic write-to-temp + rename guarantees hardlinked shared media files are never mutated across users
    writeFileAtomic(targetPath, buffer);
    const sha1 = crypto.createHash('sha1').update(buffer).digest('hex');

    this.db
      .prepare(`
        INSERT INTO media_files (user_id, filename, sha1, size, mime_type, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, filename) DO UPDATE SET
          sha1 = excluded.sha1,
          size = excluded.size,
          mime_type = excluded.mime_type,
          updated_at = excluded.updated_at
      `)
      .run(userId, safeName, sha1, buffer.length, mimeType, Date.now());

    return { filename: safeName, sha1, size: buffer.length };
  }

  public getMediaManifest(userId: string): Array<{ filename: string; sha1: string; size: number }> {
    return this.db
      .prepare('SELECT filename, sha1, size FROM media_files WHERE user_id = ?')
      .all(userId) as Array<{ filename: string; sha1: string; size: number }>;
  }

  public checkMedia(userId: string): {
    totalStored: number;
    unusedFiles: string[];
    missingFiles: string[];
  } {
    const stored = this.getMediaManifest(userId).map((m) => m.filename);
    const storedSet = new Set(stored);
    const referenced = new Set<string>();

    const activeNotes = this.getNotes(userId).filter((n) => !n.deleted);
    const soundRe = /\[sound:([^\]]+)\]/gi;
    const imgRe = /<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi;

    for (const n of activeNotes) {
      for (const f of n.fields) {
        let m: RegExpExecArray | null;
        const sRe = new RegExp(soundRe.source, 'gi');
        while ((m = sRe.exec(f)) !== null) {
          referenced.add(path.basename(decodeURIComponent(m[1].trim())));
        }
        const iRe = new RegExp(imgRe.source, 'gi');
        while ((m = iRe.exec(f)) !== null) {
          const raw = m[1].trim();
          if (!raw.startsWith('http') && !raw.startsWith('data:')) {
            const clean = raw.split('?')[0];
            referenced.add(path.basename(decodeURIComponent(clean)));
          }
        }
      }
    }

    const settingsRaw = JSON.stringify(this.getSettings(userId));
    const unusedFiles = stored.filter(
      (file) => !referenced.has(file) && !settingsRaw.includes(encodeURIComponent(file)) && !settingsRaw.includes(file)
    );
    const missingFiles = Array.from(referenced).filter(
      (file) => !storedSet.has(file) && !file.startsWith('assets/')
    );

    return {
      totalStored: stored.length,
      unusedFiles,
      missingFiles,
    };
  }

  public deleteUnusedMedia(userId: string, filenames: string[]): number {
    if (!Array.isArray(filenames) || filenames.length === 0) return 0;
    let removed = 0;
    const userDir = path.resolve(this.paths.mediaDir, userId);
    for (const raw of filenames) {
      if (typeof raw !== 'string') continue;
      const safe = sanitizeMediaFilename(raw);
      if (!safe) continue;
      const fp = path.resolve(userDir, safe);
      if (!fp.startsWith(userDir + path.sep)) continue;
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
        fs.rmSync(fp, { force: true });
      }
      this.db
        .prepare('DELETE FROM media_files WHERE user_id = ? AND filename = ?')
        .run(userId, safe);
      removed += 1;
    }
    return removed;
  }

  public checkDatabaseIntegrity(userId: string): {
    integrityOk: boolean;
    orphanedCardsCleaned: number;
    activeNotes: number;
    activeCards: number;
  } {
    const checkRow = this.db.prepare('PRAGMA integrity_check').get() as {
      integrity_check?: string;
    };
    const integrityOk = checkRow?.integrity_check === 'ok';

    const notes = this.getNotes(userId);
    const validNoteIds = new Set(notes.filter((n) => !n.deleted).map((n) => n.id));
    const cards = this.getCards(userId);
    let orphanedCardsCleaned = 0;
    const now = Date.now();

    this.transaction(() => {
      for (const c of cards) {
        if (!c.deleted && !validNoteIds.has(c.noteId)) {
          this.upsertCard(userId, { ...c, deleted: true, updatedAt: now, usn: 0 });
          orphanedCardsCleaned += 1;
        }
      }
    });

    return {
      integrityOk,
      orphanedCardsCleaned,
      activeNotes: validNoteIds.size,
      activeCards: cards.filter((c) => !c.deleted && validNoteIds.has(c.noteId)).length,
    };
  }

  public computeDashboardStats(userId: string): StudyDashboardStats {
    const revlogs = this.getRevlogs(userId);
    const activeCards = this.getCards(userId).filter((c) => !c.deleted);
    return computeDashboardAndSparklineStats(revlogs, activeCards);
  }

  public createAtomicBackup(): string {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const targetFile = path.join(this.paths.backupsDir, `kortex-backup-${stamp}.sqlite`);
    const escaped = targetFile.replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${escaped}'`);

    // Retain at most the 10 most recent manual SQLite snapshots so disk never fills up
    try {
      const manualBackups = fs
        .readdirSync(this.paths.backupsDir)
        .filter((f) => /^(?:kortex|omusubi)-backup-.*\.sqlite$/.test(f))
        .map((f) => {
          const full = path.join(this.paths.backupsDir, f);
          return { full, mtime: fs.statSync(full).mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime);
      for (const stale of manualBackups.slice(10)) {
        fs.rmSync(stale.full, { force: true });
      }
    } catch {
      // Ignore pruning errors
    }

    return targetFile;
  }

  public createBugReport(input: {
    userId: string;
    username: string;
    category: string;
    title: string;
    description: string;
    pageUrl: string;
    userAgent: string;
  }): BugReportItem {
    const id = `bug_${crypto.randomUUID()}`;
    const createdAt = Date.now();
    this.db
      .prepare(
        `INSERT INTO bug_reports (id, user_id, username, category, title, description, page_url, user_agent, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`
      )
      .run(
        id,
        input.userId,
        input.username,
        input.category || 'bug',
        input.title,
        input.description,
        input.pageUrl || '',
        input.userAgent || '',
        createdAt
      );
    return {
      id,
      userId: input.userId,
      username: input.username,
      category: input.category || 'bug',
      title: input.title,
      description: input.description,
      pageUrl: input.pageUrl || '',
      userAgent: input.userAgent || '',
      status: 'open',
      createdAt,
    };
  }

  public listBugReports(filterUserId?: string): BugReportItem[] {
    const mapRow = (r: {
      id: string;
      user_id: string;
      username: string;
      category: string;
      title: string;
      description: string;
      page_url: string;
      user_agent: string;
      status: string;
      created_at: number;
    }): BugReportItem => ({
      id: r.id,
      userId: r.user_id,
      username: r.username,
      category: r.category,
      title: r.title,
      description: r.description,
      pageUrl: r.page_url,
      userAgent: r.user_agent,
      status: r.status === 'resolved' ? 'resolved' : 'open',
      createdAt: r.created_at,
    });
    const rows = filterUserId
      ? (this.db
          .prepare('SELECT * FROM bug_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 200')
          .all(filterUserId) as Parameters<typeof mapRow>[0][])
      : (this.db
          .prepare('SELECT * FROM bug_reports ORDER BY created_at DESC LIMIT 500')
          .all() as Parameters<typeof mapRow>[0][]);
    return rows.map(mapRow);
  }

  public updateBugReportStatus(id: string, status: 'open' | 'resolved'): boolean {
    const info = this.db
      .prepare('UPDATE bug_reports SET status = ? WHERE id = ?')
      .run(status, id);
    return Number(info.changes) > 0;
  }

  public deleteBugReport(id: string): boolean {
    const info = this.db.prepare('DELETE FROM bug_reports WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  }

  // ---------- Deck Sharing ----------

  private extractMediaFilenamesFromNotes(notesList: Note[]): Set<string> {
    const referenced = new Set<string>();
    const soundRe = /\[sound:([^\]]+)\]/gi;
    const srcRe = /<(?:img|audio|source|video)\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi;
    const pushRaw = (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:')) {
        return;
      }
      const clean = trimmed.split('?')[0].split('#')[0];
      let decoded = clean;
      try {
        decoded = decodeURIComponent(clean);
      } catch {
        // Keep raw if malformed percent-encoding
      }
      const base = path.basename(decoded);
      if (base && !base.startsWith('assets')) {
        referenced.add(base);
      }
    };
    for (const n of notesList) {
      for (const f of n.fields) {
        let m: RegExpExecArray | null;
        const sRe = new RegExp(soundRe.source, 'gi');
        while ((m = sRe.exec(f)) !== null) pushRaw(m[1]);
        const iRe = new RegExp(srcRe.source, 'gi');
        while ((m = iRe.exec(f)) !== null) pushRaw(m[1]);
      }
    }
    return referenced;
  }

  private queryRowsByIdsChunked(
    table: 'cards' | 'notes' | 'notetypes',
    column: 'deck_id' | 'id',
    userId: string,
    ids: string[]
  ): Array<Record<string, unknown>> {
    if (ids.length === 0) return [];
    const results: Array<Record<string, unknown>> = [];
    const CHUNK = 500;
    for (let i = 0; i < ids.length; i += CHUNK) {
      const slice = ids.slice(i, i + CHUNK);
      const placeholders = slice.map(() => '?').join(',');
      const rows = this.db
        .prepare(
          `SELECT * FROM ${table} WHERE user_id = ? AND deleted = 0 AND ${column} IN (${placeholders})`
        )
        .all(userId, ...slice) as Array<Record<string, unknown>>;
      for (const r of rows) results.push(r);
    }
    return results;
  }

  private getSubtreeDeckBundle(ownerUserId: string, rootDeckId: string, includeSubdecks: boolean) {
    const allDecks = this.getDecks(ownerUserId).filter((d) => !d.deleted && !d.isFiltered);
    const rootDeck = allDecks.find((d) => d.id === rootDeckId);
    if (!rootDeck) return null;

    const prefix = `${rootDeck.name}::`;
    const matchedDecks = includeSubdecks
      ? allDecks.filter((d) => d.id === rootDeck.id || d.name.startsWith(prefix))
      : [rootDeck];
    const matchedDeckIds = matchedDecks.map((d) => d.id);

    // Fetch ONLY the cards belonging to this subtree using idx_cards_sched
    const allCards = this.queryRowsByIdsChunked('cards', 'deck_id', ownerUserId, matchedDeckIds).map(
      (r) => this.mapCardRow(r)
    );
    if (allCards.length === 0) {
      return {
        rootDeck,
        decks: matchedDecks,
        notes: [] as Note[],
        cards: [] as Card[],
        notetypes: [] as Notetype[],
        mediaFiles: new Set<string>(),
      };
    }

    const noteIdList = Array.from(new Set(allCards.map((c) => c.noteId)));
    const matchedNotes = this.queryRowsByIdsChunked('notes', 'id', ownerUserId, noteIdList).map(
      (r) => this.mapNoteRow(r)
    );
    const validNoteIds = new Set(matchedNotes.map((n) => n.id));
    const matchedCards = allCards.filter((c) => validNoteIds.has(c.noteId));

    const notetypeIdList = Array.from(new Set(matchedNotes.map((n) => n.notetypeId)));
    const matchedNotetypes = this.queryRowsByIdsChunked(
      'notetypes',
      'id',
      ownerUserId,
      notetypeIdList
    ).map((r) => this.mapNotetypeRow(r));
    const mediaFiles = this.extractMediaFilenamesFromNotes(matchedNotes);

    return {
      rootDeck,
      decks: matchedDecks,
      notes: matchedNotes,
      cards: matchedCards,
      notetypes: matchedNotetypes,
      mediaFiles,
    };
  }

  private getOwnerDisplayName(ownerUserId: string): string {
    const row = this.db
      .prepare('SELECT display_name, username FROM users WHERE id = ?')
      .get(ownerUserId) as { display_name?: string; username?: string } | undefined;
    return (row?.display_name || '').trim() || row?.username || 'Criador';
  }

  private mapSharedDeckRow(r: Record<string, unknown>): SharedDeckSummary | null {
    const ownerUserId = String(r.owner_user_id);
    const deckId = String(r.deck_id);
    const includeSubdecks = Boolean(r.include_subdecks);
    const bundle = this.getSubtreeDeckBundle(ownerUserId, deckId, includeSubdecks);
    const ownerName = this.getOwnerDisplayName(ownerUserId);

    return {
      code: String(r.code),
      ownerUserId,
      ownerName,
      deckId,
      deckName: bundle ? bundle.rootDeck.name : String(r.deck_name),
      title: String(r.title),
      description: String(r.description || ''),
      defaultParentPrefix: String(r.default_parent_prefix || ''),
      includeSubdecks,
      isPublic: Boolean(r.is_public),
      installCount: Number(r.install_count ?? 0),
      deckCount: bundle ? bundle.decks.length : 0,
      noteCount: bundle ? bundle.notes.length : 0,
      cardCount: bundle ? bundle.cards.length : 0,
      mediaCount: bundle ? bundle.mediaFiles.size : 0,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  public createOrUpdateDeckShare(input: {
    ownerUserId: string;
    deckId: string;
    title?: string;
    description?: string;
    defaultParentPrefix?: string;
    includeSubdecks?: boolean;
  }): SharedDeckSummary | null {
    const deck = this.getDecks(input.ownerUserId).find(
      (d) => d.id === input.deckId && !d.deleted && !d.isFiltered
    );
    if (!deck) return null;

    const existing = this.db
      .prepare('SELECT * FROM shared_decks WHERE owner_user_id = ? AND deck_id = ?')
      .get(input.ownerUserId, input.deckId) as Record<string, unknown> | undefined;

    const now = Date.now();
    const shortDefaultTitle = deck.name.split('::').pop() || deck.name;
    const title = (input.title ?? '').trim() || shortDefaultTitle;
    const description = (input.description ?? '').trim() || deck.description || '';
    const defaultParentPrefix = (input.defaultParentPrefix ?? '').trim().replace(/^:+|:+$/g, '');
    const includeSubdecks = input.includeSubdecks ?? true;

    if (existing) {
      const code = String(existing.code);
      this.db
        .prepare(
          `UPDATE shared_decks
           SET deck_name = ?, title = ?, description = ?, default_parent_prefix = ?,
               include_subdecks = ?, is_public = 1, updated_at = ?
           WHERE code = ? AND owner_user_id = ?`
        )
        .run(
          deck.name,
          title,
          description,
          defaultParentPrefix,
          includeSubdecks ? 1 : 0,
          now,
          code,
          input.ownerUserId
        );
      this.shareSummaryCache.delete(code);
      return this.getSharedDeckByCode(code);
    }

    const code = `sh_${crypto.randomBytes(6).toString('hex')}`;
    this.db
      .prepare(
        `INSERT INTO shared_decks (
           code, owner_user_id, deck_id, deck_name, title, description,
           default_parent_prefix, include_subdecks, is_public, install_count,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`
      )
      .run(
        code,
        input.ownerUserId,
        deck.id,
        deck.name,
        title,
        description,
        defaultParentPrefix,
        includeSubdecks ? 1 : 0,
        now,
        now
      );
    return this.getSharedDeckByCode(code);
  }

  public listUserDeckShares(ownerUserId: string): SharedDeckSummary[] {
    const rows = this.db
      .prepare('SELECT * FROM shared_decks WHERE owner_user_id = ? ORDER BY created_at DESC')
      .all(ownerUserId) as Array<Record<string, unknown>>;
    return rows
      .map((r) => this.mapSharedDeckRow(r))
      .filter((item): item is SharedDeckSummary => Boolean(item));
  }

  public getSharedDeckByCode(code: string): SharedDeckSummary | null {
    const now = Date.now();
    const cached = this.shareSummaryCache.get(code);
    if (cached && cached.expiresAt > now) {
      if (this.getCurrentUsn(cached.ownerUserId) === cached.ownerUsn) {
        return cached.summary;
      }
      this.shareSummaryCache.delete(code);
    }

    const row = this.db
      .prepare('SELECT * FROM shared_decks WHERE code = ?')
      .get(code) as Record<string, unknown> | undefined;
    if (!row) return null;

    const ownerUserId = String(row.owner_user_id);
    const ownerUsn = this.getCurrentUsn(ownerUserId);
    const summary = this.mapSharedDeckRow(row);

    if (this.shareSummaryCache.size >= 500) {
      const oldestKey = this.shareSummaryCache.keys().next().value;
      if (oldestKey !== undefined) this.shareSummaryCache.delete(oldestKey);
    }
    this.shareSummaryCache.set(code, {
      summary,
      ownerUserId,
      ownerUsn,
      expiresAt: now + 60_000,
    });
    return summary;
  }

  public getPublicDeckShare(code: string): SharedDeckSummary | null {
    const share = this.getSharedDeckByCode(code);
    if (!share || !share.isPublic || share.deckCount === 0) return null;
    return share;
  }

  public updateDeckShare(
    ownerUserId: string,
    code: string,
    patch: {
      title?: string;
      description?: string;
      defaultParentPrefix?: string;
      includeSubdecks?: boolean;
      isPublic?: boolean;
    }
  ): SharedDeckSummary | null {
    const row = this.db
      .prepare('SELECT * FROM shared_decks WHERE code = ? AND owner_user_id = ?')
      .get(code, ownerUserId) as Record<string, unknown> | undefined;
    if (!row) return null;

    const title = patch.title !== undefined ? patch.title.trim() || String(row.title) : String(row.title);
    const description = patch.description !== undefined ? patch.description.trim() : String(row.description || '');
    const defaultParentPrefix =
      patch.defaultParentPrefix !== undefined
        ? patch.defaultParentPrefix.trim().replace(/^:+|:+$/g, '')
        : String(row.default_parent_prefix || '');
    const includeSubdecks =
      patch.includeSubdecks !== undefined ? (patch.includeSubdecks ? 1 : 0) : Number(row.include_subdecks);
    const isPublic = patch.isPublic !== undefined ? (patch.isPublic ? 1 : 0) : Number(row.is_public);

    this.db
      .prepare(
        `UPDATE shared_decks
         SET title = ?, description = ?, default_parent_prefix = ?,
             include_subdecks = ?, is_public = ?, updated_at = ?
         WHERE code = ? AND owner_user_id = ?`
      )
      .run(title, description, defaultParentPrefix, includeSubdecks, isPublic, Date.now(), code, ownerUserId);

    this.shareSummaryCache.delete(code);
    return this.getSharedDeckByCode(code);
  }

  public deleteDeckShare(ownerUserId: string, code: string): boolean {
    const info = this.db
      .prepare('DELETE FROM shared_decks WHERE code = ? AND owner_user_id = ?')
      .run(code, ownerUserId);
    this.shareSummaryCache.delete(code);
    return Number(info.changes) > 0;
  }

  public importSharedDeckToUser(
    targetUserId: string,
    code: string,
    opts?: { targetParentPrefix?: string }
  ): SharedDeckImportResult | null {
    const shareRow = this.db
      .prepare('SELECT * FROM shared_decks WHERE code = ? AND is_public = 1')
      .get(code) as Record<string, unknown> | undefined;
    if (!shareRow) return null;

    const ownerUserId = String(shareRow.owner_user_id);
    const rootDeckId = String(shareRow.deck_id);
    const includeSubdecks = Boolean(shareRow.include_subdecks);
    const bundle = this.getSubtreeDeckBundle(ownerUserId, rootDeckId, includeSubdecks);
    if (!bundle) return null;

    const rawParent =
      opts?.targetParentPrefix !== undefined
        ? opts.targetParentPrefix
        : String(shareRow.default_parent_prefix || '');
    const cleanParent = rawParent.trim().replace(/^:+|:+$/g, '');

    const rootLeafName = bundle.rootDeck.name.split('::').pop() || bundle.rootDeck.name;
    const targetRootName = cleanParent ? `${cleanParent}::${rootLeafName}` : rootLeafName;

    const mapDeckName = (srcName: string): string => {
      if (srcName === bundle.rootDeck.name) return targetRootName;
      if (srcName.startsWith(`${bundle.rootDeck.name}::`)) {
        const suffix = srcName.slice(bundle.rootDeck.name.length + 2);
        return `${targetRootName}::${suffix}`;
      }
      return cleanParent ? `${cleanParent}::${srcName}` : srcName;
    };

    const now = Date.now();
    let createdDecks = 0;
    let importedNotes = 0;
    let skippedDuplicateNotes = 0;
    let importedCards = 0;
    let linkedMediaFiles = 0;
    let primaryDeckId = '';

    this.transaction(() => {
      // 1. Ensure destination decks exist (reuse by exact active deck name)
      const existingDecks = this.getDecks(targetUserId).filter((d) => !d.deleted);
      const existingDeckByName = new Map(existingDecks.map((d) => [d.name, d]));
      const deckIdMap = new Map<string, string>();

      const sortedSourceDecks = [...bundle.decks].sort((a, b) => a.name.localeCompare(b.name));
      for (const srcDeck of sortedSourceDecks) {
        const destName = mapDeckName(srcDeck.name);
        const existingDeck = existingDeckByName.get(destName);
        if (existingDeck) {
          deckIdMap.set(srcDeck.id, existingDeck.id);
          if (srcDeck.id === bundle.rootDeck.id) primaryDeckId = existingDeck.id;
        } else {
          const newDeckId = `deck_${crypto.randomUUID()}`;
          const newDeck: Deck = {
            id: newDeckId,
            name: destName,
            description: srcDeck.description || '',
            icon: srcDeck.icon || '',
            accentColor: srcDeck.accentColor || '',
            favorite: false,
            newLimitPerDay: srcDeck.newLimitPerDay ?? 25,
            reviewLimitPerDay: srcDeck.reviewLimitPerDay ?? 200,
            presetId: 'preset-default',
            todayNewLimitOverride: null,
            todayReviewLimitOverride: null,
            isFiltered: false,
            filteredConfig: null,
            deleted: false,
            updatedAt: now,
            usn: 0,
          };
          this.upsertDeck(targetUserId, newDeck);
          existingDeckByName.set(destName, newDeck);
          deckIdMap.set(srcDeck.id, newDeckId);
          createdDecks += 1;
          if (srcDeck.id === bundle.rootDeck.id) primaryDeckId = newDeckId;
        }
      }

      // 2. Ensure required notetypes exist on target user
      const targetNotetypes = this.getNotetypes(targetUserId).filter((nt) => !nt.deleted);
      const targetNtById = new Map(targetNotetypes.map((nt) => [nt.id, nt]));
      const targetNtByName = new Map(targetNotetypes.map((nt) => [nt.name, nt]));
      const notetypeIdMap = new Map<string, string>();

      for (const srcNt of bundle.notetypes) {
        const byId = targetNtById.get(srcNt.id);
        if (byId) {
          notetypeIdMap.set(srcNt.id, byId.id);
          continue;
        }
        const byName = targetNtByName.get(srcNt.name);
        if (byName && byName.kind === srcNt.kind && byName.fields.length === srcNt.fields.length) {
          notetypeIdMap.set(srcNt.id, byName.id);
          continue;
        }
        const clonedNtId = targetNtById.has(srcNt.id) ? `nt_${crypto.randomUUID()}` : srcNt.id;
        const clonedNt: Notetype = {
          ...srcNt,
          id: clonedNtId,
          deleted: false,
          updatedAt: now,
          usn: 0,
        };
        this.upsertNotetype(targetUserId, clonedNt);
        targetNtById.set(clonedNtId, clonedNt);
        targetNtByName.set(clonedNt.name, clonedNt);
        notetypeIdMap.set(srcNt.id, clonedNtId);
      }

      // 3. Import notes (deduplicated by GUID per student) & cards with fresh FSRS state
      const existingNotes = this.getNotes(targetUserId).filter((n) => !n.deleted);
      const existingGuids = new Set(existingNotes.map((n) => n.guid));
      const cardsByNoteId = new Map<string, Card[]>();
      for (const c of bundle.cards) {
        const list = cardsByNoteId.get(c.noteId) || [];
        list.push(c);
        cardsByNoteId.set(c.noteId, list);
      }

      for (const srcNote of bundle.notes) {
        if (existingGuids.has(srcNote.guid)) {
          skippedDuplicateNotes += 1;
          continue;
        }
        const targetNtId = notetypeIdMap.get(srcNote.notetypeId) || srcNote.notetypeId;
        const newNoteId = `note_${crypto.randomUUID()}`;
        this.upsertNote(targetUserId, {
          id: newNoteId,
          guid: srcNote.guid,
          notetypeId: targetNtId,
          fields: [...srcNote.fields],
          tags: [...(srcNote.tags || [])],
          deleted: false,
          updatedAt: now,
          usn: 0,
        });
        existingGuids.add(srcNote.guid);
        importedNotes += 1;

        const srcCards = cardsByNoteId.get(srcNote.id) || [];
        for (const srcCard of srcCards) {
          const destDeckId = deckIdMap.get(srcCard.deckId) || primaryDeckId;
          this.upsertCard(targetUserId, {
            id: `card_${crypto.randomUUID()}`,
            noteId: newNoteId,
            deckId: destDeckId,
            ord: srcCard.ord,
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
            originalDeckId: null,
            originalDue: null,
            deleted: false,
            updatedAt: now,
            usn: 0,
          });
          importedCards += 1;
        }
      }

      this.db
        .prepare('UPDATE shared_decks SET install_count = install_count + 1 WHERE code = ?')
        .run(code);
    });

    // 4. Link referenced media files from owner to target user without disk bloat
    const ownerMediaDir = path.join(this.paths.mediaDir, ownerUserId);
    const targetMediaDir = path.join(this.paths.mediaDir, targetUserId);
    if (bundle.mediaFiles.size > 0 && fs.existsSync(ownerMediaDir)) {
      fs.mkdirSync(targetMediaDir, { recursive: true });
      const ownerMediaRows = new Map(
        (
          this.db
            .prepare('SELECT filename, sha1, size, mime_type FROM media_files WHERE user_id = ?')
            .all(ownerUserId) as Array<{
            filename: string;
            sha1: string;
            size: number;
            mime_type: string;
          }>
        ).map((r) => [r.filename, r])
      );
      const targetMediaExisting = new Set(this.getMediaManifest(targetUserId).map((m) => m.filename));

      for (const fname of bundle.mediaFiles) {
        const safeName = path.basename(fname).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
        const srcPath = path.join(ownerMediaDir, safeName);
        if (!fs.existsSync(srcPath)) continue;
        const dstPath = path.join(targetMediaDir, safeName);
        if (!fs.existsSync(dstPath)) {
          try {
            fs.linkSync(srcPath, dstPath);
          } catch {
            fs.copyFileSync(srcPath, dstPath);
          }
        }
        if (!targetMediaExisting.has(safeName)) {
          const ownerRow = ownerMediaRows.get(safeName);
          let sha1 = ownerRow?.sha1 || '';
          let size = ownerRow?.size ?? 0;
          const mimeType = ownerRow?.mime_type || 'application/octet-stream';
          if (!sha1) {
            const buf = fs.readFileSync(dstPath);
            sha1 = crypto.createHash('sha1').update(buf).digest('hex');
            size = buf.length;
          }
          this.db
            .prepare(
              `INSERT INTO media_files (user_id, filename, sha1, size, mime_type, updated_at)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(user_id, filename) DO UPDATE SET
                 sha1 = excluded.sha1,
                 size = excluded.size,
                 mime_type = excluded.mime_type,
                 updated_at = excluded.updated_at`
            )
            .run(targetUserId, safeName, sha1, size, mimeType, now);
          targetMediaExisting.add(safeName);
        }
        linkedMediaFiles += 1;
      }
    }

    this.shareSummaryCache.delete(code);
    const updatedShare = this.getSharedDeckByCode(code);
    return {
      ok: true,
      shareCode: code,
      primaryDeckId,
      primaryDeckName: targetRootName,
      createdDecks,
      importedNotes,
      skippedDuplicateNotes,
      importedCards,
      linkedMediaFiles,
      installCount: updatedShare?.installCount ?? Number(shareRow.install_count ?? 0) + 1,
    };
  }
}

export const KortexDatabase = OmusubiDatabase;
export type KortexDatabase = OmusubiDatabase;
