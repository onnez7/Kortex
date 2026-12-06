import type { DatabaseSync } from 'node:sqlite';
import { PRAGMA_SETUP_SQL } from './dbHelpers.js';

export const INIT_SCHEMA_SQL = `
${PRAGMA_SETUP_SQL}

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  usn_counter INTEGER NOT NULL DEFAULT 0,
  is_admin INTEGER NOT NULL DEFAULT 0,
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
  created_at INTEGER,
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
  created_at INTEGER,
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
`;

const COLUMN_MIGRATIONS: ReadonlyArray<[table: string, column: string, definition: string]> = [
  ['decks', 'preset_id', "TEXT NOT NULL DEFAULT 'preset-default'"],
  ['decks', 'today_new_override_json', 'TEXT'],
  ['decks', 'today_rev_override_json', 'TEXT'],
  ['decks', 'is_filtered', 'INTEGER NOT NULL DEFAULT 0'],
  ['decks', 'filtered_config_json', 'TEXT'],
  ['cards', 'step_index', 'INTEGER NOT NULL DEFAULT 0'],
  ['cards', 'original_deck_id', 'TEXT'],
  ['cards', 'original_due', 'INTEGER'],
  ['cards', 'custom_position', 'INTEGER'],
  ['notes', 'created_at', 'INTEGER'],
  ['cards', 'created_at', 'INTEGER'],
  ['revlog', 'scheduled_days_before', 'REAL'],
  ['hashi_notes', 'color', "TEXT NOT NULL DEFAULT ''"],
  ['hashi_notes', 'trashed_at', 'INTEGER'],
  ['hashi_notes', 'folder', "TEXT NOT NULL DEFAULT 'Geral'"],
  ['hashi_notes', 'priority', "TEXT NOT NULL DEFAULT 'none'"],
  ['hashi_notes', 'tags_json', "TEXT NOT NULL DEFAULT '[]'"],
  ['hashi_notes', 'expires_at', 'INTEGER'],
  ['hashi_notes', 'sort_index', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'email', "TEXT NOT NULL DEFAULT ''"],
  ['users', 'display_name', "TEXT NOT NULL DEFAULT ''"],
  ['users', 'learnhouse_id', "TEXT NOT NULL DEFAULT ''"],
  ['users', 'avatar_url', "TEXT NOT NULL DEFAULT ''"],
  ['users', 'token_version', 'INTEGER NOT NULL DEFAULT 1'],
  ['users', 'is_admin', 'INTEGER NOT NULL DEFAULT 0'],
];

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initDatabaseSchemaAndMigrations(db: DatabaseSync): void {
  db.exec(INIT_SCHEMA_SQL);
  for (const [table, column, definition] of COLUMN_MIGRATIONS) {
    ensureColumn(db, table, column, definition);
  }
}
