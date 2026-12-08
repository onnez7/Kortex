import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Zip, ZipDeflate, ZipPassThrough, strToU8 } from 'fflate';
import type { OmusubiDatabase } from '../db.js';

function allocateStableNumericId(
  strId: string,
  indexFallback: number,
  usedIds: Set<number>
): number {
  let candidate: number;
  const digits = strId.replace(/\D+/g, '');
  if (digits.length >= 10 && digits.length <= 15) {
    candidate = Number(digits);
  } else {
    const hash = crypto.createHash('sha1').update(strId).digest();
    // Safe 48-bit positive integer timestamp-style ID
    candidate = hash.readUIntBE(0, 6) + indexFallback;
  }
  if (!Number.isSafeInteger(candidate) || candidate <= 1) {
    candidate = 1_000_000_000 + indexFallback;
  }
  while (usedIds.has(candidate)) {
    candidate += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

function extractReferencedMediaSet(fieldsList: string[]): Set<string> {
  const referenced = new Set<string>();
  const soundRe = /\[sound:([^\]]+)\]/gi;
  const srcRe = /\bsrc\s*=\s*["']([^"']+)["']/gi;

  for (const field of fieldsList) {
    if (!field) continue;
    let m: RegExpExecArray | null;
    while ((m = soundRe.exec(field)) !== null) {
      const f = m[1].trim();
      if (f) referenced.add(path.basename(f));
    }
    while ((m = srcRe.exec(field)) !== null) {
      const raw = m[1].trim().split('?')[0];
      if (!raw || raw.startsWith('data:') || raw.startsWith('blob:')) continue;
      let decoded = raw;
      try {
        decoded = decodeURIComponent(raw);
      } catch {
        decoded = raw;
      }
      referenced.add(path.basename(decoded));
    }
    // Also support bare Image Occlusion filename in fields[0]
    const trimmed = field.trim().split('?')[0];
    if (trimmed && !trimmed.includes('<') && /\.(png|jpe?g|gif|webp|svg|avif|mp3|ogg|wav|m4a|mp4|webm)$/i.test(trimmed)) {
      referenced.add(path.basename(trimmed));
    }
  }
  return referenced;
}

const PRECOMPRESSED_MEDIA_EXTS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.avif',
  '.mp3',
  '.ogg',
  '.opus',
  '.m4a',
  '.aac',
  '.mp4',
  '.webm',
]);

async function pushFileStreamToZipEntry(
  filePath: string,
  entry: ZipDeflate | ZipPassThrough
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const rs = fs.createReadStream(filePath, { highWaterMark: 256 * 1024 });
    rs.on('data', (chunk) => {
      try {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        entry.push(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), false);
      } catch (err) {
        rs.destroy();
        reject(err);
      }
    });
    rs.once('end', () => {
      try {
        entry.push(new Uint8Array(0), true);
        resolve();
      } catch (err) {
        reject(err);
      }
    });
    rs.once('error', reject);
  });
}

/**
 * Exports a deck (or entire collection) as a standard Anki-compatible `.apkg` archive
 * via streaming ZIP output to disk (avoids loading entire collection + media into RAM).
 */
export async function exportApkgToFile(
  kortexDb: OmusubiDatabase,
  userId: string,
  deckId?: string,
  customOutputPath?: string
): Promise<{ filePath: string; filename: string; cleanup: () => void }> {
  const allDecks = kortexDb.getDecks(userId).filter((d) => !d.deleted);
  const selectedRoot = deckId ? allDecks.find((d) => d.id === deckId) : undefined;
  if (deckId && !selectedRoot) {
    const err = new Error('Baralho especificado para exportação não encontrado.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 404;
    throw err;
  }

  const targetDecks = selectedRoot
    ? allDecks.filter(
        (d) => d.id === selectedRoot.id || d.name.startsWith(`${selectedRoot.name}::`)
      )
    : allDecks;

  const targetDeckIds = new Set(targetDecks.map((d) => d.id));
  const cards = kortexDb
    .getCards(userId)
    .filter((c) => !c.deleted && targetDeckIds.has(c.deckId));
  const targetNoteIds = new Set(cards.map((c) => c.noteId));
  const notes = kortexDb
    .getNotes(userId)
    .filter((n) => !n.deleted && targetNoteIds.has(n.id));
  const notetypes = kortexDb.getNotetypes(userId).filter((nt) => !nt.deleted);
  const cardIdSet = new Set(cards.map((c) => c.id));
  const revlogs = kortexDb
    .getRevlogs(userId)
    .filter((r) => cardIdSet.has(r.cardId));

  const tempId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const tempSqlite = path.join(kortexDb.paths.chunksDir, `export-${tempId}.anki2`);
  const outZipPath =
    customOutputPath || path.join(kortexDb.paths.chunksDir, `export-${tempId}.apkg`);

  const nowSecs = Math.floor(Date.now() / 1000);
  const usedDeckIds = new Set<number>([1]);
  const usedNtIds = new Set<number>();
  const usedNoteIds = new Set<number>();
  const usedCardIds = new Set<number>();
  const usedRevlogIds = new Set<number>();

  const deckNumMap = new Map<string, number>();
  const modelsObj: Record<string, unknown> = {};
  const decksObj: Record<string, unknown> = {
    '1': {
      id: 1,
      name: 'Default',
      mod: nowSecs,
      usn: -1,
      desc: '',
      dyn: 0,
      collapsed: false,
      conf: 1,
    },
  };

  targetDecks.forEach((d, idx) => {
    const numId = allocateStableNumericId(d.id, idx + 100, usedDeckIds);
    deckNumMap.set(d.id, numId);
    decksObj[String(numId)] = {
      id: numId,
      name: d.name,
      mod: Math.floor(d.updatedAt / 1000),
      usn: -1,
      desc: d.description || '',
      dyn: 0,
      collapsed: false,
      conf: 1,
    };
  });

  const ntNumMap = new Map<string, number>();
  notetypes.forEach((nt, idx) => {
    const numId = allocateStableNumericId(nt.id, idx + 1000, usedNtIds);
    ntNumMap.set(nt.id, numId);
    modelsObj[String(numId)] = {
      id: numId,
      name: nt.name,
      type: nt.kind === 'cloze' ? 1 : 0,
      mod: Math.floor(nt.updatedAt / 1000),
      usn: -1,
      sortf: 0,
      did: 1,
      css: nt.css,
      latexPre: '',
      latexPost: '',
      flds: nt.fields.map((f) => ({
        name: f.name,
        ord: f.ord,
        sticky: false,
        rtl: Boolean(f.rtl),
        font: 'Arial',
        size: 20,
      })),
      tmpls: nt.templates.map((t) => ({
        name: t.name,
        ord: t.ord,
        qfmt: t.qfmt,
        afmt: t.afmt,
        bqfmt: '',
        bafmt: '',
        did: null,
      })),
      tags: [],
      vers: [],
    };
  });

  const cleanup = () => {
    try {
      fs.unlinkSync(outZipPath);
    } catch {
      // Ignore cleanup errors
    }
  };

  try {
    const outDb = new DatabaseSync(tempSqlite);
    try {
      outDb.exec(`
        PRAGMA synchronous = OFF;
        PRAGMA journal_mode = MEMORY;
        CREATE TABLE col (
          id integer primary key, crt integer not null, mod integer not null,
          scm integer not null, ver integer not null, dty integer not null,
          usn integer not null, ls integer not null, conf text not null,
          models text not null, decks text not null, dconf text not null, tags text not null
        );
        CREATE TABLE notes (
          id integer primary key, guid text not null, mid integer not null,
          mod integer not null, usn integer not null, tags text not null,
          flds text not null, sfld integer not null, csum integer not null,
          flags integer not null, data text not null
        );
        CREATE TABLE cards (
          id integer primary key, nid integer not null, did integer not null,
          ord integer not null, mod integer not null, usn integer not null,
          type integer not null, queue integer not null, due integer not null,
          ivl integer not null, factor integer not null, reps integer not null,
          lapses integer not null, left integer not null, odue integer not null,
          odid integer not null, flags integer not null, data text not null
        );
        CREATE TABLE revlog (
          id integer primary key, cid integer not null, usn integer not null,
          ease integer not null, ivl integer not null, lastIvl integer not null,
          factor integer not null, time integer not null, type integer not null
        );
        CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
      `);

      outDb.exec('BEGIN');
      outDb
        .prepare('INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, ?)')
        .run(
          nowSecs,
          nowSecs * 1000,
          nowSecs * 1000,
          JSON.stringify({ nextPos: 1, estTimes: true, activeDecks: [1], sortType: 'noteFld' }),
          JSON.stringify(modelsObj),
          JSON.stringify(decksObj),
          JSON.stringify({ '1': { id: 1, name: 'Default', new: { perDay: 20 }, rev: { perDay: 200 } } }),
          '{}'
        );

      const noteNumMap = new Map<string, number>();
      const insertNote = outDb.prepare(
        'INSERT INTO notes VALUES (?, ?, ?, ?, -1, ?, ?, ?, 0, 0, ?)'
      );
      notes.forEach((n, idx) => {
        const nid = allocateStableNumericId(n.id, idx + 5000, usedNoteIds);
        noteNumMap.set(n.id, nid);
        const mid = ntNumMap.get(n.notetypeId) || Array.from(ntNumMap.values())[0] || 1000;
        const tagsStr = n.tags.length ? ` ${n.tags.join(' ')} ` : '';
        insertNote.run(
          nid,
          n.guid,
          mid,
          Math.floor(n.updatedAt / 1000),
          tagsStr,
          n.fields.join('\x1f'),
          n.fields[0] || '',
          ''
        );
      });

      const cardNumMap = new Map<string, number>();
      const insertCard = outDb.prepare(
        'INSERT INTO cards VALUES (?, ?, ?, ?, ?, -1, ?, ?, ?, ?, 2500, ?, ?, 0, 0, 0, ?, ?)'
      );
      cards.forEach((c, idx) => {
        const cid = allocateStableNumericId(c.id, idx + 9000, usedCardIds);
        const nid = noteNumMap.get(c.noteId);
        const did = deckNumMap.get(c.deckId) || 1;
        if (!nid) return;
        cardNumMap.set(c.id, cid);

        const type = c.state;
        const isIntradayLearning = (c.state === 1 || c.state === 3) && (c.scheduledDays ?? 0) < 1;
        const isInterdayLearning = (c.state === 1 || c.state === 3) && (c.scheduledDays ?? 0) >= 1;
        const queue = c.suspended
          ? -1
          : c.buried
            ? -2
            : isIntradayLearning
              ? 1
              : isInterdayLearning
                ? 3
                : c.state;
        let dueVal: number;
        if (c.state === 2 || isInterdayLearning) {
          dueVal = Math.round((c.due / 1000 - nowSecs) / 86_400);
        } else if (isIntradayLearning) {
          dueVal = Math.floor(c.due / 1000);
        } else {
          dueVal = c.customPosition ?? idx + 1;
        }
        const fsrsData =
          c.stability > 0
            ? JSON.stringify({
                s: c.stability,
                d: c.difficulty,
                ...(c.lastReview ? { lrt: Math.floor(c.lastReview / 1000) } : {}),
              })
            : '';

        insertCard.run(
          cid,
          nid,
          did,
          c.ord,
          Math.floor(c.updatedAt / 1000),
          type,
          queue,
          dueVal,
          Math.max(0, Math.round(c.scheduledDays)),
          c.reps,
          c.lapses,
          c.flags,
          fsrsData
        );
      });

      const insertRevlog = outDb.prepare(
        'INSERT INTO revlog VALUES (?, ?, -1, ?, ?, ?, 2500, ?, ?)'
      );
      for (const r of revlogs) {
        const cid = cardNumMap.get(r.cardId);
        if (!cid) continue;
        let revId = Math.max(1, Math.floor(r.reviewedAt));
        while (usedRevlogIds.has(revId)) revId += 1;
        usedRevlogIds.add(revId);
        const revType =
          r.stateBefore === 0 || r.stateBefore === 1 ? 0 : r.stateBefore === 2 ? 1 : 2;
        insertRevlog.run(
          revId,
          cid,
          r.rating,
          Math.round(r.scheduledDays || 0),
          Math.round(r.scheduledDaysBefore ?? r.elapsedDays ?? 0),
          Math.max(1, Math.round(r.durationMs)),
          revType
        );
      }

      outDb.exec('COMMIT');
    } finally {
      outDb.close();
    }

    const ws = fs.createWriteStream(outZipPath);
    const streamPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        ws.destroy();
        reject(err);
      };

      ws.once('error', fail);
      ws.once('finish', () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      const zip = new Zip((err, chunk, final) => {
        if (err) {
          fail(err);
          return;
        }
        if (chunk && chunk.length > 0) {
          ws.write(chunk);
        }
        if (final) {
          ws.end();
        }
      });

      void (async () => {
        try {
          const sqliteEntry = new ZipDeflate('collection.anki2', { level: 6 });
          zip.add(sqliteEntry);
          await pushFileStreamToZipEntry(tempSqlite, sqliteEntry);

          const mediaMap: Record<string, string> = {};
          const userMediaDir = path.resolve(kortexDb.paths.mediaDir, userId);
          if (fs.existsSync(userMediaDir)) {
            const referencedSet = extractReferencedMediaSet(notes.flatMap((n) => n.fields));
            const manifest = kortexDb.getMediaManifest(userId);
            let mediaIdx = 0;
            for (const item of manifest) {
              if (!referencedSet.has(item.filename)) continue;
              const fullPath = path.resolve(userMediaDir, item.filename);
              if (!fullPath.startsWith(userMediaDir + path.sep) || !fs.existsSync(fullPath)) {
                continue;
              }
              const idxKey = String(mediaIdx);
              mediaMap[idxKey] = item.filename;
              mediaIdx += 1;

              const ext = path.extname(item.filename).toLowerCase();
              const entry = PRECOMPRESSED_MEDIA_EXTS.has(ext)
                ? new ZipPassThrough(idxKey)
                : new ZipDeflate(idxKey, { level: 6 });
              zip.add(entry);
              await pushFileStreamToZipEntry(fullPath, entry);
            }
          }

          const mediaJsonEntry = new ZipDeflate('media', { level: 6 });
          zip.add(mediaJsonEntry);
          mediaJsonEntry.push(strToU8(JSON.stringify(mediaMap)), true);

          zip.end();
        } catch (err) {
          fail(err);
        }
      })();
    });

    await streamPromise;

    const safeDeckSlug = (selectedRoot?.name || 'kortex-collection')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 48);

    return {
      filePath: outZipPath,
      filename: `${safeDeckSlug}.apkg`,
      cleanup,
    };
  } catch (err) {
    cleanup();
    throw err;
  } finally {
    try {
      fs.unlinkSync(tempSqlite);
    } catch {
      // Ignore cleanup errors
    }
  }
}

export async function exportApkgBuffer(
  kortexDb: OmusubiDatabase,
  userId: string,
  deckId?: string
): Promise<{ buffer: Buffer; filename: string }> {
  const { filePath, filename, cleanup } = await exportApkgToFile(kortexDb, userId, deckId);
  try {
    const buffer = await fsp.readFile(filePath);
    return { buffer, filename };
  } finally {
    cleanup();
  }
}
