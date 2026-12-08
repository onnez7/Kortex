import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import protobuf from 'protobufjs';
import {
  convertAnkiCardScheduling,
  DEFAULT_CARD_CSS,
  type ApkgImportResult,
  type CardTemplateDef,
  type Deck,
  type NoteFieldDef,
  type Notetype,
} from '@kortex/shared';
import {
  sanitizeMediaFilename,
  writeFileAtomic,
  type OmusubiDatabase,
} from '../db.js';
import { ZipFileReader } from './zipReader.js';

export interface ApkgImportOptions {
  preserveScheduling?: boolean;
  deckPrefix?: string;
  updateExisting?: boolean;
  onProgress?: (pct: number, phase: string) => void;
}

/**
 * Protobuf definitions matching ankitects/anki/proto/anki/import_export.proto & notetypes.proto
 */
const ankiProtoRoot = protobuf.Root.fromJSON({
  nested: {
    anki: {
      nested: {
        PackageMetadata: {
          fields: {
            version: { type: 'int32', id: 1 },
          },
        },
        MediaEntry: {
          fields: {
            name: { type: 'string', id: 1 },
            size: { type: 'uint32', id: 2 },
            sha1: { type: 'bytes', id: 3 },
            legacyZipFilename: { type: 'uint32', id: 255 },
          },
        },
        MediaEntries: {
          fields: {
            entries: { rule: 'repeated', type: 'MediaEntry', id: 1 },
          },
        },
        NotetypeConfig: {
          fields: {
            kind: { type: 'int32', id: 1 },
            sortFieldIdx: { type: 'uint32', id: 2 },
            css: { type: 'string', id: 3 },
          },
        },
        TemplateConfig: {
          fields: {
            qFormat: { type: 'string', id: 1 },
            aFormat: { type: 'string', id: 2 },
          },
        },
      },
    },
  },
});

const PackageMetadataMsg = ankiProtoRoot.lookupType('anki.PackageMetadata');
const MediaEntriesMsg = ankiProtoRoot.lookupType('anki.MediaEntries');
const NotetypeConfigMsg = ankiProtoRoot.lookupType('anki.NotetypeConfig');
const TemplateConfigMsg = ankiProtoRoot.lookupType('anki.TemplateConfig');

function isZstdFrame(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x28 &&
    bytes[1] === 0xb5 &&
    bytes[2] === 0x2f &&
    bytes[3] === 0xfd
  );
}

/**
 * Uses Node 24's built-in native C++ Zstandard decompression (`zlib.zstdDecompressSync`)
 * which is ~20x faster and uses far less memory than pure-JS decompression.
 */
const MAX_ZSTD_DECOMPRESSED_BYTES = 512 * 1024 * 1024; // 512 MB anti-zip-bomb ceiling per entry
const MAX_TOTAL_EXTRACTED_MEDIA_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB cumulative media cap per import
const BLOCKED_APKG_MEDIA_EXTS = new Set([
  '.html', '.htm', '.xhtml', '.shtml', '.mhtml',
  '.js', '.mjs', '.cjs', '.php', '.exe', '.bat', '.cmd', '.sh', '.ps1', '.vbs',
]);

function maybeZstdDecompress(bytes: Buffer, expectCompressed: boolean): Buffer {
  if ((expectCompressed || isZstdFrame(bytes)) && isZstdFrame(bytes)) {
    return zlib.zstdDecompressSync(bytes, { maxOutputLength: MAX_ZSTD_DECOMPRESSED_BYTES });
  }
  return bytes;
}

export function guessMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  const map: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
  };
  return map[ext] || 'application/octet-stream';
}

function normalizeDeckName(rawName: string): string {
  const normalized = rawName.replace(/\x1f/g, '::').trim();
  if (!normalized || normalized.toLowerCase() === 'default' || normalized.toLowerCase() === 'padrão') {
    return 'Importados';
  }
  return normalized;
}

/**
 * Streaming, Low-Memory, Prepared-Statement Batch `.apkg` / `.colpkg` File Importer.
 * Designed to import 15,000+ cards and 15,000+ media files in a few seconds without RAM spikes.
 */
export function importApkgFromFile(
  omusubiDb: OmusubiDatabase,
  userId: string,
  apkgFilePath: string,
  options: ApkgImportOptions = {}
): ApkgImportResult {
  const preserveScheduling = options.preserveScheduling ?? true;
  const updateExisting = options.updateExisting ?? false;

  options.onProgress?.(82, 'Inspecionando índice do pacote .apkg...');
  const zip = new ZipFileReader(apkgFilePath);

  let packageVersion: 'legacy1' | 'legacy2' | 'anki21b' = 'legacy1';
  let collectionEntryName = 'collection.anki2';
  let zstdCompressed = false;

  let importedDecks = 0;
  let importedNotetypes = 0;
  let importedNotes = 0;
  let importedCards = 0;
  let importedMedia = 0;
  let skippedDuplicates = 0;

  try {
    const metaBytes = zip.readEntry('meta');
    if (metaBytes) {
      const decodedMeta = PackageMetadataMsg.decode(metaBytes) as unknown as {
        version?: number;
      };
      if (decodedMeta.version === 3 || zip.has('collection.anki21b')) {
        packageVersion = 'anki21b';
        collectionEntryName = 'collection.anki21b';
        zstdCompressed = true;
      } else if (decodedMeta.version === 2 || zip.has('collection.anki21')) {
        packageVersion = 'legacy2';
        collectionEntryName = 'collection.anki21';
      }
    } else if (zip.has('collection.anki21b')) {
      packageVersion = 'anki21b';
      collectionEntryName = 'collection.anki21b';
      zstdCompressed = true;
    } else if (zip.has('collection.anki21')) {
      packageVersion = 'legacy2';
      collectionEntryName = 'collection.anki21';
    }

    options.onProgress?.(84, 'Descompactando banco SQLite da coleção...');
    const rawCollectionBytes = zip.readEntry(collectionEntryName);
    if (!rawCollectionBytes) {
      throw new Error(
        'Arquivo .apkg inválido: nenhum banco collection.anki2 / anki21 / anki21b encontrado no pacote.'
      );
    }

    const sqliteBytes = maybeZstdDecompress(rawCollectionBytes, zstdCompressed);
    const tempSqlitePath = path.join(
      omusubiDb.paths.chunksDir,
      `apkg-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.sqlite`
    );
    fs.writeFileSync(tempSqlitePath, sqliteBytes);

    try {
      const srcDb = new DatabaseSync(tempSqlitePath);
      try {
        // Official Anki Rust collections (`anki21b` / modern `anki2`) define `fields`, `templates`,
        // `tags` (`WITHOUT ROWID`), `notetypes`, and `decks` with custom `COLLATE unicase`.
        // Without `unicase` registered in `node:sqlite`, SQLite fails with `no query solution`
        // or `no such collation sequence: unicase`. Rewrite `unicase` -> `nocase` on our disposable copy!
        // Harden untrusted SQLite database before schema inspection/rewrite
        srcDb.exec('PRAGMA trusted_schema = OFF;');
        const dbWithDefensive = srcDb as unknown as {
          enableDefensive?: (active: boolean) => void;
        };
        try {
          const unicaseObjects = srcDb
            .prepare(
              "SELECT rowid, sql FROM sqlite_master WHERE sql IS NOT NULL AND lower(sql) LIKE '%unicase%'"
            )
            .all() as Array<{ rowid: number | bigint; sql: string }>;

          if (unicaseObjects.length > 0) {
            dbWithDefensive.enableDefensive?.(false);
            try {
              srcDb.exec('PRAGMA writable_schema = ON;');
              const patchMasterStmt = srcDb.prepare(
                'UPDATE sqlite_master SET sql = ? WHERE rowid = ?'
              );
              for (const obj of unicaseObjects) {
                const cleanedSql = obj.sql.replace(
                  /collate\s+["'`]?unicase["'`]?/gi,
                  'COLLATE nocase'
                );
                patchMasterStmt.run(cleanedSql, obj.rowid);
              }
              srcDb.exec('PRAGMA writable_schema = RESET;');
            } finally {
              dbWithDefensive.enableDefensive?.(true);
            }
          }
        } catch {
          dbWithDefensive.enableDefensive?.(true);
        }

        const tables = new Set(
          (
            srcDb
              .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
              .all() as Array<{ name: string }>
          ).map((t) => t.name)
        );
        if (!tables.has('notes') || !tables.has('cards')) {
          throw new Error(
            'Arquivo .apkg inválido: tabelas obrigatórias `notes` e `cards` ausentes.'
          );
        }

        let colRow: { crt?: number; models?: string; decks?: string } | undefined;
        if (tables.has('col')) {
          const colCols = new Set(
            (srcDb.prepare('PRAGMA table_info(col)').all() as Array<{ name: string }>).map(
              (c) => c.name
            )
          );
          const selectCols = ['crt', 'models', 'decks'].filter((c) => colCols.has(c));
          if (selectCols.length > 0) {
            colRow = srcDb
              .prepare(`SELECT ${selectCols.join(', ')} FROM col LIMIT 1`)
              .get() as { crt?: number; models?: string; decks?: string } | undefined;
          }
        }
        const collectionCreatedSecs = colRow?.crt || Math.floor(Date.now() / 1000);

        // 1. Parse Notetypes
        const sourceNotetypes = new Map<string, Notetype>();
        const now = Date.now();

        if (tables.has('notetypes') && tables.has('fields') && tables.has('templates')) {
          const ntRows = srcDb.prepare('SELECT id, name, config FROM notetypes').all() as Array<{
            id: number | bigint;
            name: string;
            config: Uint8Array;
          }>;
          const fieldRows = srcDb
            .prepare('SELECT ntid, ord, name FROM fields')
            .all() as Array<{ ntid: number | bigint; ord: number; name: string }>;
          const tmplRows = srcDb
            .prepare('SELECT ntid, ord, name, config FROM templates')
            .all() as Array<{
            ntid: number | bigint;
            ord: number;
            name: string;
            config: Uint8Array;
          }>;

          for (const nt of ntRows) {
            const ntKey = String(nt.id);
            let cfg: { kind?: number; css?: string } = {};
            try {
              if (nt.config && nt.config.length > 0) {
                cfg = NotetypeConfigMsg.decode(nt.config) as unknown as {
                  kind?: number;
                  css?: string;
                };
              }
            } catch {
              cfg = {};
            }
            const fields: NoteFieldDef[] = fieldRows
              .filter((f) => String(f.ntid) === ntKey)
              .sort((a, b) => a.ord - b.ord)
              .map((f) => ({ ord: f.ord, name: f.name }));

            const templates: CardTemplateDef[] = tmplRows
              .filter((t) => String(t.ntid) === ntKey)
              .sort((a, b) => a.ord - b.ord)
              .map((t) => {
                let tCfg: { qFormat?: string; aFormat?: string } = {};
                try {
                  if (t.config && t.config.length > 0) {
                    tCfg = TemplateConfigMsg.decode(t.config) as unknown as {
                      qFormat?: string;
                      aFormat?: string;
                    };
                  }
                } catch {
                  tCfg = {};
                }
                return {
                  ord: t.ord,
                  name: t.name || `Card ${t.ord + 1}`,
                  qfmt: tCfg.qFormat || `{{${fields[0]?.name || 'Front'}}}`,
                  afmt:
                    tCfg.aFormat || `{{FrontSide}}<hr id="answer">{{${fields[1]?.name || 'Back'}}}`,
                };
              });

            sourceNotetypes.set(ntKey, {
              id: `nt_anki_${ntKey}`,
              name: nt.name || 'Modelo Importado',
              kind: cfg.kind === 1 ? 'cloze' : 'normal',
              css: cfg.css || DEFAULT_CARD_CSS,
              fields,
              templates,
              updatedAt: now,
              usn: 0,
            });
          }
        } else if (colRow?.models) {
          const modelsJson = JSON.parse(colRow.models) as Record<
            string,
            {
              id: number | string;
              name: string;
              type?: number;
              css?: string;
              flds?: Array<{ name: string; ord: number }>;
              tmpls?: Array<{ name: string; ord: number; qfmt: string; afmt: string }>;
            }
          >;
          for (const [mid, m] of Object.entries(modelsJson)) {
            const fields: NoteFieldDef[] = (m.flds || [])
              .sort((a, b) => a.ord - b.ord)
              .map((f, idx) => ({ ord: f.ord ?? idx, name: f.name }));
            const templates: CardTemplateDef[] = (m.tmpls || [])
              .sort((a, b) => a.ord - b.ord)
              .map((t, idx) => ({
                ord: t.ord ?? idx,
                name: t.name || `Card ${idx + 1}`,
                qfmt: t.qfmt || '',
                afmt: t.afmt || '',
              }));
            sourceNotetypes.set(String(mid), {
              id: `nt_anki_${mid}`,
              name: m.name || 'Modelo Importado',
              kind: m.type === 1 ? 'cloze' : 'normal',
              css: m.css || DEFAULT_CARD_CSS,
              fields,
              templates,
              updatedAt: now,
              usn: 0,
            });
          }
        }

        // 2. Parse Decks
        const sourceDecks = new Map<string, { name: string; description: string }>();
        if (tables.has('decks')) {
          const deckRows = srcDb.prepare('SELECT id, name FROM decks').all() as Array<{
            id: number | bigint;
            name: string;
          }>;
          for (const d of deckRows) {
            const baseName = normalizeDeckName(d.name);
            const fullName = options.deckPrefix ? `${options.deckPrefix}::${baseName}` : baseName;
            sourceDecks.set(String(d.id), { name: fullName, description: '' });
          }
        } else if (colRow?.decks) {
          const decksJson = JSON.parse(colRow.decks) as Record<
            string,
            { id: number | string; name: string; desc?: string }
          >;
          for (const [did, d] of Object.entries(decksJson)) {
            const baseName = normalizeDeckName(d.name);
            const fullName = options.deckPrefix ? `${options.deckPrefix}::${baseName}` : baseName;
            sourceDecks.set(String(did), { name: fullName, description: d.desc || '' });
          }
        }

        // 3. Read Notes & Cards
        options.onProgress?.(86, 'Carregando notas e cartões do pacote...');
        const srcNotes = srcDb
          .prepare('SELECT id, guid, mid, tags, flds FROM notes')
          .all() as Array<{
          id: number | bigint;
          guid: string;
          mid: number | bigint;
          tags: string;
          flds: string;
        }>;

        const srcCards = srcDb
          .prepare(
            'SELECT id, nid, did, ord, type, queue, due, ivl, factor, reps, lapses, flags, data FROM cards'
          )
          .all() as Array<{
          id: number | bigint;
          nid: number | bigint;
          did: number | bigint;
          ord: number;
          type: number;
          queue: number;
          due: number;
          ivl: number;
          factor: number;
          reps: number;
          lapses: number;
          flags: number;
          data: string;
        }>;

        // Allocate USNs *inside* each transaction batch so concurrent `/api/sync` snapshots
        // never observe an incremented `usn_counter` ahead of uncommitted imported rows.

        const existingDecksByName = new Map<string, Deck>();
        const activeDeckIds = new Set<string>();
        for (const d of omusubiDb.getDecks(userId)) {
          if (!d.deleted) {
            existingDecksByName.set(d.name.toLowerCase(), d);
            activeDeckIds.add(d.id);
          }
        }

        const existingNoteByGuid = new Map<string, { id: string; notetypeId: string }>();
        const existingNotesRaw = omusubiDb.db
          .prepare('SELECT id, guid, notetype_id FROM notes WHERE user_id = ? AND deleted = 0')
          .all(userId) as Array<{ id: string; guid: string; notetype_id: string }>;
        for (const n of existingNotesRaw) {
          existingNoteByGuid.set(n.guid, { id: n.id, notetypeId: n.notetype_id });
        }

        const existingActiveCardByNoteOrd = new Map<string, string>();
        const existingOrphanCardByNoteOrd = new Map<string, string>();
        const noteIdsWithActiveCards = new Set<string>();
        const existingCardsRaw = omusubiDb.db
          .prepare('SELECT id, note_id, ord, deck_id FROM cards WHERE user_id = ? AND deleted = 0')
          .all(userId) as Array<{ id: string; note_id: string; ord: number; deck_id: string }>;
        for (const c of existingCardsRaw) {
          const key = `${c.note_id}:${c.ord}`;
          if (activeDeckIds.has(c.deck_id)) {
            existingActiveCardByNoteOrd.set(key, c.id);
            noteIdsWithActiveCards.add(c.note_id);
          } else {
            existingOrphanCardByNoteOrd.set(key, c.id);
          }
        }

        const deckIdRemap = new Map<string, string>();
        const ensureDeckHierarchy = (fullName: string, desc: string, usn: number): string => {
          const parts = fullName
            .split('::')
            .map((p) => p.trim())
            .filter(Boolean);
          let lastId = 'deck-welcome';
          for (let i = 0; i < parts.length; i++) {
            const subPath = parts.slice(0, i + 1).join('::');
            const existing = existingDecksByName.get(subPath.toLowerCase());
            if (existing) {
              lastId = existing.id;
            } else {
              const created = omusubiDb.upsertDeck(userId, {
                id: `d_${crypto.randomUUID().slice(0, 12)}`,
                name: subPath,
                description: i === parts.length - 1 ? desc : '',
                icon: '',
                accentColor: '',
                favorite: false,
                newLimitPerDay: 25,
                reviewLimitPerDay: 200,
                updatedAt: now,
                usn,
              });
              existingDecksByName.set(subPath.toLowerCase(), created);
              lastId = created.id;
              importedDecks += 1;
            }
          }
          return lastId;
        };

        omusubiDb.transaction(() => {
          const metaUsn = omusubiDb.nextUsn(userId);
          const usedDeckIds = new Set(srcCards.map((c) => String(c.did)));
          for (const [srcDid, info] of sourceDecks.entries()) {
            if (usedDeckIds.has(srcDid) || sourceDecks.size === 1) {
              deckIdRemap.set(srcDid, ensureDeckHierarchy(info.name, info.description, metaUsn));
            }
          }

          const usedNotetypeIds = new Set(srcNotes.map((n) => String(n.mid)));
          for (const [srcMid, nt] of sourceNotetypes.entries()) {
            if (usedNotetypeIds.has(srcMid)) {
              omusubiDb.upsertNotetype(userId, { ...nt, usn: metaUsn });
              importedNotetypes += 1;
            }
          }
        });

        // Pre-compile SQLite statements ONCE for fast O(1) batch execution
        const stmtUpsertNote = omusubiDb.db.prepare(`
          INSERT INTO notes (id, user_id, guid, notetype_id, fields_json, tags_json, deleted, created_at, updated_at, usn)
          VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
          ON CONFLICT(user_id, id) DO UPDATE SET
            guid = excluded.guid,
            notetype_id = excluded.notetype_id,
            fields_json = excluded.fields_json,
            tags_json = excluded.tags_json,
            deleted = 0,
            created_at = COALESCE(notes.created_at, excluded.created_at),
            updated_at = excluded.updated_at,
            usn = excluded.usn
        `);

        const stmtUpsertCard = omusubiDb.db.prepare(`
          INSERT INTO cards (
            id, user_id, note_id, deck_id, ord, state, due, stability, difficulty,
            elapsed_days, scheduled_days, reps, lapses, step_index, last_review, flags,
            suspended, buried, original_deck_id, original_due, custom_position,
            deleted, created_at, updated_at, usn
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, NULL, NULL, NULL, 0, ?, ?, ?)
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
            last_review = excluded.last_review,
            flags = excluded.flags,
            suspended = excluded.suspended,
            buried = excluded.buried,
            deleted = 0,
            created_at = COALESCE(cards.created_at, excluded.created_at),
            updated_at = excluded.updated_at,
            usn = excluded.usn
        `);

        // Insert Notes in chunks of 2,500 rows so write-locks stay under ~20ms
        options.onProgress?.(
          87,
          `Gravando ${srcNotes.length} notas...`
        );
        const noteIdRemap = new Map<string, string>();
        const NOTE_CHUNK = 2500;
        for (let offset = 0; offset < srcNotes.length; offset += NOTE_CHUNK) {
          if (srcNotes.length > NOTE_CHUNK) {
            options.onProgress?.(
              87 + Math.round((offset / srcNotes.length) * 1),
              `Gravando notas (${Math.min(offset + NOTE_CHUNK, srcNotes.length)} / ${srcNotes.length})...`
            );
          }
          const slice = srcNotes.slice(offset, offset + NOTE_CHUNK);
          omusubiDb.transaction(() => {
            const chunkUsn = omusubiDb.nextUsn(userId);
            for (const sn of slice) {
              const fields = String(sn.flds || '').split('\x1f');
              const tags = String(sn.tags || '')
                .trim()
                .split(/\s+/)
                .filter(Boolean);

              const targetNtId = sourceNotetypes.get(String(sn.mid))?.id || 'nt-basic';
              const safeGuid = sn.guid || crypto.randomUUID().slice(0, 10);

              const existingNote = existingNoteByGuid.get(sn.guid);
              if (existingNote) {
                noteIdRemap.set(String(sn.id), existingNote.id);
                // Revive/update if explicitly requested OR if note was left orphaned when its deck was deleted
                if (updateExisting || !noteIdsWithActiveCards.has(existingNote.id)) {
                  stmtUpsertNote.run(
                    existingNote.id,
                    userId,
                    safeGuid,
                    updateExisting ? existingNote.notetypeId : targetNtId,
                    JSON.stringify(fields),
                    JSON.stringify(tags),
                    now,
                    now,
                    chunkUsn
                  );
                  importedNotes += 1;
                } else {
                  skippedDuplicates += 1;
                }
                continue;
              }

              const newNoteId = `n_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

              stmtUpsertNote.run(
                newNoteId,
                userId,
                safeGuid,
                targetNtId,
                JSON.stringify(fields),
                JSON.stringify(tags),
                now,
                now,
                chunkUsn
              );
              noteIdRemap.set(String(sn.id), newNoteId);
              existingNoteByGuid.set(safeGuid, { id: newNoteId, notetypeId: targetNtId });
              importedNotes += 1;
            }
          });
        }

        // Insert Cards in chunks of 2,500 rows
        options.onProgress?.(89, `Gravando ${srcCards.length} cartões...`);
        const CARD_CHUNK = 2500;
        let fallbackImportDeckId: string | null = null;
        for (let offset = 0; offset < srcCards.length; offset += CARD_CHUNK) {
          if (srcCards.length > CARD_CHUNK) {
            options.onProgress?.(
              89 + Math.round((offset / srcCards.length) * 1),
              `Gravando cartões (${Math.min(offset + CARD_CHUNK, srcCards.length)} / ${srcCards.length})...`
            );
          }
          const slice = srcCards.slice(offset, offset + CARD_CHUNK);
          omusubiDb.transaction(() => {
            const chunkUsn = omusubiDb.nextUsn(userId);
            for (const sc of slice) {
              const targetNoteId = noteIdRemap.get(String(sc.nid));
              if (!targetNoteId) continue;

              const cardKey = `${targetNoteId}:${Number(sc.ord)}`;
              const existingActiveCardId = existingActiveCardByNoteOrd.get(cardKey);
              if (existingActiveCardId && !updateExisting) {
                continue;
              }
              const existingCardId =
                existingActiveCardId || existingOrphanCardByNoteOrd.get(cardKey);

              let targetDeckId = deckIdRemap.get(String(sc.did));
              if (!targetDeckId) {
                if (!fallbackImportDeckId) {
                  fallbackImportDeckId = ensureDeckHierarchy('Importados', '', chunkUsn);
                }
                targetDeckId = fallbackImportDeckId;
              }

              const sched = convertAnkiCardScheduling({
                type: Number(sc.type),
                queue: Number(sc.queue),
                due: Number(sc.due),
                ivl: Number(sc.ivl),
                factor: Number(sc.factor),
                reps: Number(sc.reps),
                lapses: Number(sc.lapses),
                flags: Number(sc.flags),
                dataJson: String(sc.data || ''),
                collectionCreatedSecs,
                preserveScheduling,
                nowMs: now,
              });

              const newCardId = `c_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
              stmtUpsertCard.run(
                existingCardId || newCardId,
                userId,
                targetNoteId,
                targetDeckId,
                Number(sc.ord),
                sched.state,
                sched.due,
                sched.stability,
                sched.difficulty,
                sched.elapsedDays,
                sched.scheduledDays,
                sched.reps,
                sched.lapses,
                sched.lastReview ?? null,
                sched.flags,
                sched.suspended ? 1 : 0,
                sched.buried ? 1 : 0,
                now,
                now,
                chunkUsn
              );
              importedCards += 1;
            }
          });
        }
      } finally {
        srcDb.close();
      }
    } finally {
      for (const suffix of ['', '-wal', '-shm']) {
        try {
          fs.unlinkSync(`${tempSqlitePath}${suffix}`);
        } catch {
          // Ignore temp file cleanup errors
        }
      }
    }

    // 4. Stream Media Files 1-by-1 & Commit Metadata in Batched Transactions (no per-file fsync!)
    const rawMediaEntry = zip.readEntry('media');
    if (rawMediaEntry) {
      const rawMediaMap = maybeZstdDecompress(rawMediaEntry, zstdCompressed);
      const mediaTasks: Array<{ zipKey: string; filename: string; zstdEach: boolean }> = [];

      if (packageVersion === 'anki21b' && rawMediaMap[0] !== 0x7b /* '{' */) {
        const decoded = MediaEntriesMsg.decode(rawMediaMap) as unknown as {
          entries?: Array<{ name?: string; legacyZipFilename?: number }>;
        };
        const entries = decoded.entries || [];
        entries.forEach((entry, idx) => {
          if (entry.name) {
            const hasExplicitLegacyZip =
              Object.prototype.hasOwnProperty.call(entry, 'legacyZipFilename') &&
              typeof entry.legacyZipFilename === 'number';
            mediaTasks.push({
              zipKey: String(hasExplicitLegacyZip ? entry.legacyZipFilename : idx),
              filename: entry.name,
              zstdEach: true,
            });
          }
        });
      } else {
        const mediaJsonStr = rawMediaMap.toString('utf8');
        const mediaMap = JSON.parse(mediaJsonStr || '{}') as Record<string, string>;
        for (const [zipKey, filename] of Object.entries(mediaMap)) {
          if (filename) {
            mediaTasks.push({
              zipKey,
              filename,
              zstdEach: zstdCompressed,
            });
          }
        }
      }

      if (mediaTasks.length > 0) {
        const userMediaDir = path.join(omusubiDb.paths.mediaDir, userId);
        fs.mkdirSync(userMediaDir, { recursive: true });

        const existingMediaSha1 = new Map<string, string>();
        const existingMediaRows = omusubiDb.db
          .prepare('SELECT filename, sha1 FROM media_files WHERE user_id = ?')
          .all(userId) as Array<{ filename: string; sha1: string }>;
        for (const r of existingMediaRows) {
          existingMediaSha1.set(r.filename, r.sha1);
        }

        const stmtMedia = omusubiDb.db.prepare(`
          INSERT INTO media_files (user_id, filename, sha1, size, mime_type, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id, filename) DO UPDATE SET
            sha1 = excluded.sha1,
            size = excluded.size,
            mime_type = excluded.mime_type,
            updated_at = excluded.updated_at
        `);

        const MEDIA_BATCH = 500;
        const nowMedia = Date.now();
        let totalExtractedBytes = 0;

        for (let i = 0; i < mediaTasks.length; i += MEDIA_BATCH) {
          const chunk = mediaTasks.slice(i, i + MEDIA_BATCH);
          const pct = Math.min(99, 90 + Math.round((i / mediaTasks.length) * 9));
          options.onProgress?.(
            pct,
            `Extraindo mídias (${Math.min(i + chunk.length, mediaTasks.length)} / ${mediaTasks.length})...`
          );

          const pendingRows: Array<{
            safeName: string;
            sha1: string;
            size: number;
            mime: string;
          }> = [];

          for (const task of chunk) {
            const safeName = sanitizeMediaFilename(task.filename);
            if (!safeName) continue;
            if (BLOCKED_APKG_MEDIA_EXTS.has(path.extname(safeName).toLowerCase())) continue;

            const rawMediaFile = zip.readEntry(task.zipKey);
            if (!rawMediaFile) continue;
            const unpacked = maybeZstdDecompress(rawMediaFile, task.zstdEach);

            totalExtractedBytes += unpacked.length;
            if (totalExtractedBytes > MAX_TOTAL_EXTRACTED_MEDIA_BYTES) {
              throw new Error('Limite cumulativo de 2 GB de mídias por pacote .apkg excedido.');
            }

            const sha1 = crypto.createHash('sha1').update(unpacked).digest('hex');
            const resolvedDir = path.resolve(userMediaDir);
            const targetPath = path.resolve(resolvedDir, safeName);
            if (!targetPath.startsWith(resolvedDir + path.sep)) continue;

            let alreadyMatches = false;
            try {
              const st = fs.statSync(targetPath);
              if (st.size === unpacked.length && existingMediaSha1.get(safeName) === sha1) {
                alreadyMatches = true;
              }
            } catch {
              // File does not exist yet
            }
            if (!alreadyMatches) {
              // Atomic rename write prevents overwriting hardlinked shared media files in-place
              writeFileAtomic(targetPath, unpacked);
              existingMediaSha1.set(safeName, sha1);
            }

            pendingRows.push({
              safeName,
              sha1,
              size: unpacked.length,
              mime: guessMimeType(safeName),
            });
          }

          if (pendingRows.length > 0) {
            omusubiDb.transaction(() => {
              for (const row of pendingRows) {
                stmtMedia.run(userId, row.safeName, row.sha1, row.size, row.mime, nowMedia);
                importedMedia += 1;
              }
            });
          }
        }
      }
    }
  } finally {
    zip.close();
  }

  options.onProgress?.(100, 'Importação concluída!');
  return {
    importedDecks,
    importedNotetypes,
    importedNotes,
    importedCards,
    importedMedia,
    skippedDuplicates,
    packageVersion,
  };
}

/**
 * Buffer wrapper kept for unit tests and in-memory callers; delegates to `importApkgFromFile`.
 */
export function importApkgBuffer(
  omusubiDb: OmusubiDatabase,
  userId: string,
  apkgBuffer: Buffer,
  options: ApkgImportOptions = {}
): ApkgImportResult {
  const tempApkgPath = path.join(
    omusubiDb.paths.chunksDir,
    `buf-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.apkg`
  );
  fs.writeFileSync(tempApkgPath, apkgBuffer);
  try {
    return importApkgFromFile(omusubiDb, userId, tempApkgPath, options);
  } finally {
    try {
      fs.unlinkSync(tempApkgPath);
    } catch {
      // Ignore cleanup
    }
  }
}
