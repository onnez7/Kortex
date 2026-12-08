import type { Card, Deck, Note } from '@kortex/shared';
import { getAuthToken, getServerBaseUrl, isNativeAppShell, resolveMediaUrl } from './apiClient.js';
import { getNetworkStatus } from './nativeBridge.js';

const CACHE_NAME = 'kortex-offline-media-v1';
let mediaCacheEpoch = 0;

export interface OfflineMediaCacheStats {
  supported: boolean;
  fileCount: number;
  estimatedBytes: number;
}

function isCacheSupported(): boolean {
  return typeof window !== 'undefined' && 'caches' in window;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Extracts all `[sound:...]` and `<img src="...">` media filenames referenced by notes.
 */
export function extractReferencedMediaFilenames(notes: Note[]): string[] {
  const found = new Set<string>();
  const soundRe = /\[sound:([^\]]+)\]/gi;
  const mediaTagRe = /<(?:img|audio|source|video)\b[^>]*?\bsrc=["']([^"']+)["']/gi;
  const bareImageRe = /^[^<>:"\\|?*\r\n]+\.(?:png|jpe?g|gif|webp|avif|svg|bmp)$/i;

  for (const note of notes) {
    if (note.deleted) continue;
    const fieldsList = Object.values(note.fields || {});
    const first = (fieldsList[0] || '').trim();
    if (first && !first.includes('<') && bareImageRe.test(first)) {
      found.add(safeDecode(first.replace(/^\/api\/media\//i, '').split('?')[0].split('#')[0]));
    }
    for (const val of fieldsList) {
      if (!val) continue;
      let m: RegExpExecArray | null;
      soundRe.lastIndex = 0;
      while ((m = soundRe.exec(val)) !== null) {
        const name = safeDecode(m[1].trim().split('?')[0].split('#')[0]);
        if (name && !name.startsWith('http://') && !name.startsWith('https://')) {
          found.add(name);
        }
      }
      mediaTagRe.lastIndex = 0;
      while ((m = mediaTagRe.exec(val)) !== null) {
        const src = m[1].trim();
        if (!src || src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('/assets/')) {
          continue;
        }
        if (src.startsWith('http://') || src.startsWith('https://')) {
          const marker = '/api/media/';
          const idx = src.indexOf(marker);
          if (idx >= 0) {
            found.add(safeDecode(src.slice(idx + marker.length).split('?')[0].split('#')[0]));
          }
          continue;
        }
        found.add(safeDecode(src.replace(/^\/api\/media\//i, '').split('?')[0].split('#')[0]));
      }
    }
  }
  return Array.from(found);
}

/**
 * Extracts referenced media filenames belonging to a deck and all of its nested `::` subdecks.
 */
export function extractDeckMediaFilenames(
  deck: Deck,
  allDecks: Deck[],
  cards: Card[],
  notes: Note[]
): string[] {
  const prefix = `${deck.name}::`;
  const targetDeckIds = new Set<string>([deck.id]);
  for (const d of allDecks) {
    if (!d.deleted && (d.id === deck.id || d.name.startsWith(prefix))) {
      targetDeckIds.add(d.id);
    }
  }
  const targetNoteIds = new Set<string>();
  for (const c of cards) {
    if (!c.deleted && targetDeckIds.has(c.deckId)) {
      targetNoteIds.add(c.noteId);
    }
  }
  if (targetNoteIds.size === 0) return [];
  const deckNotes = notes.filter((n) => !n.deleted && targetNoteIds.has(n.id));
  return extractReferencedMediaFilenames(deckNotes);
}

function cacheKeyForFilename(filename: string): string {
  return `https://kortex-offline.local/media/${encodeURIComponent(filename)}`;
}

/**
 * Downloads media files from the server into Cache Storage so audio & images play 100% offline.
 * Uses Authorization headers (avoiding `?token=` in URLs) and FIFO eviction when cache reaches `maxCacheMb`.
 */
export async function cacheMediaFilesOffline(
  filenames: string[],
  opts: {
    wifiOnly?: boolean;
    maxCacheMb?: number;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number, currentFile: string) => void;
  } = {}
): Promise<{ ok: boolean; cached: number; skipped: number; failed: number; message: string }> {
  if (!isCacheSupported()) {
    return {
      ok: false,
      cached: 0,
      skipped: 0,
      failed: filenames.length,
      message: 'Cache offline de mídia não suportado neste ambiente.',
    };
  }

  const net = await getNetworkStatus();
  if (!net.connected) {
    return {
      ok: false,
      cached: 0,
      skipped: filenames.length,
      failed: 0,
      message: 'Sem conexão com a internet para baixar as mídias agora.',
    };
  }
  if (opts.wifiOnly && !net.isWifi) {
    return {
      ok: false,
      cached: 0,
      skipped: filenames.length,
      failed: 0,
      message: 'Download pausado: a opção "Baixar mídias apenas no Wi-Fi" está ativa.',
    };
  }

  const startEpoch = mediaCacheEpoch;
  const cache = await caches.open(CACHE_NAME);
  const maxBytes = Math.max(50, opts.maxCacheMb || 500) * 1024 * 1024;
  let stats = await getOfflineMediaCacheStats();
  let usedBytes = stats.estimatedBytes;

  const base = getServerBaseUrl();
  const token = getAuthToken();
  const fetchHeaders: HeadersInit | undefined = token ? { Authorization: `Bearer ${token}` } : undefined;
  const isSessionAborted = () =>
    mediaCacheEpoch !== startEpoch || getAuthToken() !== token || Boolean(opts.signal?.aborted);

  let cached = 0;
  let skipped = 0;
  let failed = 0;
  const total = filenames.length;

  for (let i = 0; i < total; i++) {
    if (isSessionAborted()) {
      return {
        ok: false,
        cached,
        skipped,
        failed,
        message: 'Download offline cancelado após encerramento ou troca de sessão.',
      };
    }
    const filename = safeDecode(filenames[i]);
    opts.onProgress?.(i, total, filename);
    const key = cacheKeyForFilename(filename);
    const existing = await cache.match(key);
    if (existing) {
      skipped++;
      continue;
    }

    try {
      const cleanUrl = `${base}/api/media/${encodeURIComponent(filename)}`;
      const res = await fetch(cleanUrl, {
        credentials: 'include',
        headers: fetchHeaders,
        signal: opts.signal,
      });
      if (res.status === 401) {
        return {
          ok: false,
          cached,
          skipped,
          failed: failed + 1,
          message: 'Sessão expirada durante o download de mídias offline. Faça login novamente.',
        };
      }
      if (!res.ok) {
        failed++;
        continue;
      }
      const blob = await res.blob();
      if (isSessionAborted()) {
        return {
          ok: false,
          cached,
          skipped,
          failed,
          message: 'Download offline cancelado após encerramento ou troca de sessão.',
        };
      }

      // Evict oldest entries if adding this file would exceed `maxBytes`
      if (usedBytes + blob.size > maxBytes) {
        const keys = await cache.keys();
        for (const oldReq of keys) {
          if (usedBytes + blob.size <= maxBytes) break;
          const oldRes = await cache.match(oldReq);
          const oldSize = Number(
            oldRes?.headers.get('X-Kortex-Size') ||
              oldRes?.headers.get('X-Omusubi-Size') ||
              oldRes?.headers.get('Content-Length') ||
              0
          );
          await cache.delete(oldReq);
          usedBytes = Math.max(0, usedBytes - (Number.isFinite(oldSize) ? oldSize : 0));
        }
      }

      const stored = new Response(blob, {
        status: 200,
        headers: {
          'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream',
          'X-Kortex-Size': String(blob.size),
        },
      });
      if (isSessionAborted()) {
        return {
          ok: false,
          cached,
          skipped,
          failed,
          message: 'Download offline cancelado após encerramento ou troca de sessão.',
        };
      }
      await cache.put(key, stored);
      usedBytes += blob.size;
      cached++;
    } catch {
      if (isSessionAborted()) {
        return {
          ok: false,
          cached,
          skipped,
          failed,
          message: 'Download offline cancelado.',
        };
      }
      failed++;
    }
  }

  opts.onProgress?.(total, total, '');
  stats = await getOfflineMediaCacheStats();
  return {
    ok: true,
    cached,
    skipped,
    failed,
    message:
      total === 0
        ? 'Seus cartões não possuem arquivos de mídia externos para baixar.'
        : `Download concluído! ${cached} baixados, ${skipped} já em cache${failed ? `, ${failed} indisponíveis` : ''} (${(stats.estimatedBytes / (1024 * 1024)).toFixed(1)} MB em cache).`,
  };
}

/**
 * Resolves a media filename or URL, returning a Blob URL from offline cache when available,
 * otherwise falling back to the live authenticated server URL.
 */
export async function resolveOfflineAwareMediaUrl(filenameOrUrl: string): Promise<{
  url: string;
  revoke?: () => void;
}> {
  if (!filenameOrUrl) return { url: '' };
  const cleanName = safeDecode(
    filenameOrUrl
      .replace(/^https?:\/\/[^/]+/i, '')
      .replace(/^\/api\/media\//i, '')
      .split('?')[0]
      .trim()
  );

  if (isCacheSupported() && cleanName && !filenameOrUrl.startsWith('data:') && !filenameOrUrl.startsWith('blob:')) {
    try {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(cacheKeyForFilename(cleanName));
      if (hit) {
        const blob = await hit.blob();
        const objectUrl = URL.createObjectURL(blob);
        return {
          url: objectUrl,
          revoke: () => URL.revokeObjectURL(objectUrl),
        };
      }
    } catch {
      // Fallback to network URL
    }
  }

  return { url: resolveMediaUrl(filenameOrUrl) };
}

export async function getOfflineMediaCacheStats(): Promise<OfflineMediaCacheStats> {
  if (!isCacheSupported()) {
    return { supported: false, fileCount: 0, estimatedBytes: 0 };
  }
  try {
    const cache = await caches.open(CACHE_NAME);
    const keys = await cache.keys();
    let totalBytes = 0;
    for (const req of keys) {
      const res = await cache.match(req);
      if (!res) continue;
      const sizeHeader =
        res.headers.get('X-Kortex-Size') ||
        res.headers.get('X-Omusubi-Size') ||
        res.headers.get('Content-Length');
      if (sizeHeader && Number.isFinite(Number(sizeHeader))) {
        totalBytes += Number(sizeHeader);
      } else {
        const blob = await res.clone().blob();
        totalBytes += blob.size;
      }
    }
    return {
      supported: true,
      fileCount: keys.length,
      estimatedBytes: totalBytes,
    };
  } catch {
    return { supported: true, fileCount: 0, estimatedBytes: 0 };
  }
}

export async function clearOfflineMediaCache(): Promise<void> {
  mediaCacheEpoch += 1;
  if (!isCacheSupported()) return;
  await caches.delete(CACHE_NAME).catch(() => {});
  await caches.delete('omusubi-offline-media-v1').catch(() => {});
  await caches.delete('kortex-media-runtime').catch(() => {});
}

/**
 * Hydrates `<img>` elements referencing `/api/media/...` inside a ShadowRoot or Light DOM container
 * from Cache Storage (so downloaded media renders offline even inside Capacitor/Electron shells).
 * Returns a cleanup function that cancels pending reads, restores original URLs, and revokes Blob URLs.
 */
export function hydrateContainerOfflineMedia(root: ShadowRoot | HTMLElement | null): () => void {
  const base = getServerBaseUrl();
  const token = getAuthToken();
  const needsAuthHeaderFetch = Boolean(token && (base !== '' || isNativeAppShell()));
  const cacheAvail = isCacheSupported();
  if (!root || (!cacheAvail && !needsAuthHeaderFetch)) return () => undefined;
  const imgs = Array.from(
    root.querySelectorAll<HTMLImageElement>('img[data-kortex-media-src], img[src*="/api/media/"]')
  );
  if (imgs.length === 0) return () => undefined;

  let cancelled = false;
  const startEpoch = mediaCacheEpoch;
  const hydrated: Array<{ img: HTMLImageElement; origSrc: string; objectUrl: string }> = [];

  void (async () => {
    try {
      const cache = cacheAvail ? await caches.open(CACHE_NAME).catch(() => null) : null;
      for (const img of imgs) {
        if (cancelled || mediaCacheEpoch !== startEpoch) break;
        const src = img.dataset.kortexMediaSrc || img.getAttribute('src') || '';
        const markerIdx = src.indexOf('/api/media/');
        if (markerIdx < 0) continue;
        const rawPart = src.slice(markerIdx + '/api/media/'.length).split('?')[0].split('#')[0];
        const cleanName = safeDecode(rawPart.trim());
        if (!cleanName) continue;

        let blob: Blob | null = null;
        if (cache) {
          const hit = await cache.match(cacheKeyForFilename(cleanName));
          if (cancelled || mediaCacheEpoch !== startEpoch) break;
          if (hit) blob = await hit.blob();
        }
        // In cross-origin native shells (Electron / Capacitor), uncached `<img>` tags lack SameSite=Lax cookies;
        // fetch via `Authorization: Bearer` header into a revocable Blob URL instead of embedding `?token=` in HTML.
        if (!blob && needsAuthHeaderFetch && getAuthToken() === token) {
          try {
            const res = await fetch(`${base}/api/media/${encodeURIComponent(cleanName)}`, {
              credentials: 'include',
              headers: { Authorization: `Bearer ${token}` },
            });
            if (res.ok) blob = await res.blob();
          } catch {
            // Offline or unreachable — leave normal img src intact
          }
        }
        if (cancelled || mediaCacheEpoch !== startEpoch || !blob) continue;
        const objectUrl = URL.createObjectURL(blob);
        img.dataset.kortexMediaSrc = src;
        hydrated.push({ img, origSrc: src, objectUrl });
        img.src = objectUrl;
      }
    } catch {
      // Ignore Cache Storage errors; normal img src stays intact
    }
  })();

  return () => {
    cancelled = true;
    for (const entry of hydrated) {
      try {
        if (entry.img.src === entry.objectUrl) {
          entry.img.src = entry.origSrc;
        }
        URL.revokeObjectURL(entry.objectUrl);
      } catch {
        // ignore
      }
    }
  };
}
