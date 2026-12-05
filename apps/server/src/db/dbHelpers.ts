import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  Card,
  Deck,
  HashiNote,
  Note,
  Notetype,
  ReviewLogEntry,
} from '@kortex/shared';

export interface DataPaths {
  rootDir: string;
  dbPath: string;
  mediaDir: string;
  chunksDir: string;
  backupsDir: string;
  downloadsDir: string;
}

export const PRAGMA_SETUP_SQL = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA temp_store = MEMORY;
  PRAGMA cache_size = -32000;
`;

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

export function mapDeckRow(r: Record<string, unknown>): Deck {
  return {
    id: String(r.id),
    name: String(r.name),
    description: String(r.description || ''),
    icon: String(r.icon ?? ''),
    accentColor: String(r.accent_color || ''),
    favorite: Boolean(r.favorite),
    newLimitPerDay: Number(r.new_limit ?? 25),
    reviewLimitPerDay: Number(r.review_limit ?? 200),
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

export function mapNotetypeRow(r: Record<string, unknown>): Notetype {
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

export function mapNoteRow(r: Record<string, unknown>): Note {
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

export function mapCardRow(r: Record<string, unknown>): Card {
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

export function mapRevlogRow(r: Record<string, unknown>): ReviewLogEntry {
  return {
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
  };
}

export function mapHashiNoteRow(r: Record<string, unknown>): HashiNote {
  return {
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
    expiresAt: r.expires_at !== null && r.expires_at !== undefined ? Number(r.expires_at) : null,
    sortIndex: r.sort_index !== null && r.sort_index !== undefined ? Number(r.sort_index) : 0,
    trashedAt: r.trashed_at !== null && r.trashed_at !== undefined ? Number(r.trashed_at) : null,
    deleted: Boolean(r.deleted),
    updatedAt: Number(r.updated_at),
    usn: Number(r.usn),
  };
}
