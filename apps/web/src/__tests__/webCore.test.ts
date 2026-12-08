import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultMobileSettings, createDefaultUserSettings } from '@kortex/shared';
import {
  buildShareDeckUrl,
  clearAuthSession,
  getApkgExportUrl,
  isNativeAppShell,
  resolveMediaUrl,
  setAuthSession,
} from '../lib/apiClient.js';
import { extractShareCodeFromUrlString, getAppPlatform } from '../lib/nativeBridge.js';
import {
  cacheMediaFilesOffline,
  clearOfflineMediaCache,
  extractDeckMediaFilenames,
  hydrateContainerOfflineMedia,
} from '../lib/offlineMediaCache.js';
import {
  clearLocalSessionData,
  deleteLocalDeck,
  ensureLocalInitialized,
  getDirtyCount,
  loadLocalSnapshot,
  localDb,
  performDeltaSync,
  recordLocalReview,
  saveLocalNote,
  saveLocalSettings,
  undoLocalReview,
  upsertLocalDeck,
} from '../lib/offlineStore.js';
import { extractSafePlainText, sanitizeCardCss, sanitizeCardHtml } from '../lib/sanitizeHtml.js';

describe('Kortex Web Core (XSS Sanitization, Native Bridge & Offline IndexedDB)', () => {
  beforeEach(async () => {
    await clearLocalSessionData();
  });

  it('sanitizeCardHtml & sanitizeCardCss strip scripts, event handlers, dangerous URLs, and Light DOM traps', () => {
    const dirtyHtml =
      '<div style="color: #10b981; position: fixed; z-index: 99999; top: 0; background: url(https://evil.test/x.png)">Olá</div>' +
      '<div style="position: fixed !important; inset: 0">Trap</div>' +
      '<div class="kortex-io-svg" style="position: absolute; top: 0; left: 0">FakeIO</div>' +
      '<img src="https://example.com/a.png" onerror="alert(1)" />' +
      '<a href="javascript:alert(2)" target="_BLANK">Link</a>' +
      '<script>window.__hacked = true</script>';

    const cleanHtml = sanitizeCardHtml(dirtyHtml);
    expect(cleanHtml).not.toContain('<script');
    expect(cleanHtml).not.toContain('onerror');
    expect(cleanHtml).not.toContain('javascript:');
    expect(cleanHtml).not.toContain('position: fixed');
    expect(cleanHtml).not.toContain('position: absolute');
    expect(cleanHtml).not.toContain('inset: 0');
    expect(cleanHtml).not.toContain('z-index');
    expect(cleanHtml).not.toContain('url(');
    expect(cleanHtml).toContain('color: #10b981');

    const safeSvgIo = sanitizeCardHtml(
      '<svg class="kortex-io-svg" style="position: absolute; top: 10px; left: 5px; z-index: 99"></svg>'
    );
    expect(safeSvgIo).toContain('position: absolute');
    expect(safeSvgIo).toContain('top: 10px');
    expect(safeSvgIo).not.toContain('z-index');

    const dirtyCss =
      '@import url("https://evil.test/leak.css"); body { background: u\\72l("https://evil.test/p"); image-set("https://evil.test/i"); behavior: url(xss.htc); } </sty</style>le><script>alert(1)</script>';
    const cleanCss = sanitizeCardCss(dirtyCss);
    expect(cleanCss).not.toContain('@import');
    expect(cleanCss).not.toContain('</style>');
    expect(cleanCss).not.toContain('behavior');
    expect(cleanCss).not.toContain('https://evil.test');
    expect(cleanCss).not.toContain('image-set');

    expect(extractSafePlainText('<b>Frente</b> &amp; <i>Verso</i>')).toBe('Frente & Verso');
  });

  it('nativeBridge detects runtime platforms and extracts share codes from web/deep links', () => {
    expect(getAppPlatform()).toBe('web');

    const w = window as unknown as {
      kortexDesktop?: { isElectron: true };
      Capacitor?: { getPlatform?: () => string; isNativePlatform?: () => boolean };
    };
    try {
      w.kortexDesktop = { isElectron: true };
      expect(getAppPlatform()).toBe('desktop');
      expect(isNativeAppShell()).toBe(true);
      expect(buildShareDeckUrl('sh_test')).toBe('https://anki.orizn.digital/share/sh_test');
      delete w.kortexDesktop;

      w.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true };
      expect(getAppPlatform()).toBe('android');
      expect(isNativeAppShell()).toBe(true);
    } finally {
      delete w.kortexDesktop;
      delete w.Capacitor;
    }

    expect(extractShareCodeFromUrlString('https://anki.orizn.digital/share/sh_abc123')).toBe(
      'sh_abc123'
    );
    expect(extractShareCodeFromUrlString('kortex://share/sh_xyz789')).toBe('sh_xyz789');
    expect(extractShareCodeFromUrlString('https://anki.orizn.digital/?share=sh_q1')).toBe('sh_q1');
  });

  it('offlineStore initializes collection, stamps domain timestamps, records FSRS reviews, and cascades deck deletion', async () => {
    await ensureLocalInitialized();
    const initialSnap = await loadLocalSnapshot();
    expect(initialSnap.decks.length).toBeGreaterThanOrEqual(1);
    expect(initialSnap.cards.length).toBeGreaterThanOrEqual(2);

    const baseSettings = await saveLocalSettings({
      ...createDefaultUserSettings(),
      themeName: 'Nord',
    });
    const uiTsBefore = baseSettings.sectionUpdatedAt?.ui ?? 0;
    expect(uiTsBefore).toBeGreaterThan(0);

    // Wait briefly so Date.now() ticks cleanly, then update ONLY profile bio
    await new Promise((r) => setTimeout(r, 15));
    const afterProfile = await saveLocalSettings({
      ...baseSettings,
      profile: { ...baseSettings.profile!, bio: 'Vitest Offline Bio' },
    });
    expect(afterProfile.sectionUpdatedAt?.ui).toBe(uiTsBefore);
    expect((afterProfile.sectionUpdatedAt?.profile ?? 0)).toBeGreaterThan(uiTsBefore);

    const customDeck = await upsertLocalDeck({ name: 'Medicina::Cardio' });
    await saveLocalNote({
      deckId: customDeck.id,
      notetypeId: 'nt-basic',
      fields: ['Onda P representa?', 'Despolarização atrial'],
      tags: ['ecg'],
    });

    const snapWithCard = await loadLocalSnapshot();
    const targetCard = snapWithCard.cards.find((c) => c.deckId === customDeck.id);
    expect(targetCard).toBeDefined();

    const revOutcome = await recordLocalReview(targetCard!, 3, 2400);
    expect(revOutcome.xpGained).toBeGreaterThan(0);
    expect(revOutcome.updatedCard.reps).toBe(1);
    expect(await getDirtyCount()).toBeGreaterThanOrEqual(3);

    await deleteLocalDeck(customDeck.id);
    const storedDeck = await localDb.decks.get(customDeck.id);
    const storedCard = await localDb.cards.get(targetCard!.id);
    expect(storedDeck?.deleted).toBe(true);
    expect(storedCard?.deleted).toBe(true);
  });

  it('extractDeckMediaFilenames collects subdeck media only and defaults to dedicated mobile layout', () => {
    expect(createDefaultMobileSettings().preferDesktopLayout).toBe(false);

    const baseDeckFields = {
      description: '',
      icon: '',
      accentColor: '',
      favorite: false,
      newLimitPerDay: 20,
      reviewLimitPerDay: 200,
      updatedAt: 1,
      usn: 0,
    };
    const parentDeck = { ...baseDeckFields, id: 'd-parent', name: 'Idiomas' };
    const childDeck = { ...baseDeckFields, id: 'd-child', name: 'Idiomas::Japonês' };
    const otherDeck = { ...baseDeckFields, id: 'd-other', name: 'Biologia' };

    const baseCardFields = {
      ord: 0,
      due: 0,
      reps: 0,
      lapses: 0,
      state: 0 as const,
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      lastReview: null,
      flags: 0 as const,
      suspended: false,
      buried: false,
      updatedAt: 1,
      usn: 0,
    };

    const files = extractDeckMediaFilenames(
      parentDeck,
      [parentDeck, childDeck, otherDeck],
      [
        { ...baseCardFields, id: 'c1', noteId: 'n1', deckId: 'd-child' },
        { ...baseCardFields, id: 'c2', noteId: 'n2', deckId: 'd-other' },
      ],
      [
        {
          id: 'n1',
          guid: 'g1',
          notetypeId: 'nt-basic',
          fields: ['[sound:nihongo.mp3] <img src="/api/media/kanji.png">', 'Verso'],
          tags: [],
          updatedAt: 1,
          usn: 0,
        },
        {
          id: 'n2',
          guid: 'g2',
          notetypeId: 'nt-basic',
          fields: ['[sound:bio.mp3]', 'Verso'],
          tags: [],
          updatedAt: 1,
          usn: 0,
        },
      ]
    );

    expect(files).toEqual(['nihongo.mp3', 'kanji.png']);
  });

  it('omits ?token= in getApkgExportUrl on same-origin web and purges kortex-media-runtime on cache clear', async () => {
    setAuthSession('secret_jwt_123', 'tester');
    try {
      const exportUrl = getApkgExportUrl('d1', 'apkg');
      expect(exportUrl).not.toContain('token=');
      expect(exportUrl).toContain('/api/apkg/export');
    } finally {
      clearAuthSession();
    }

    const deletedCaches: string[] = [];
    const origCaches = (window as unknown as { caches?: unknown }).caches;
    (window as unknown as { caches?: unknown }).caches = {
      delete: async (name: string) => {
        deletedCaches.push(name);
        return true;
      },
    };
    try {
      await clearOfflineMediaCache();
      expect(deletedCaches).toContain('kortex-offline-media-v1');
      expect(deletedCaches).toContain('omusubi-offline-media-v1');
      expect(deletedCaches).toContain('kortex-media-runtime');
    } finally {
      (window as unknown as { caches?: unknown }).caches = origCaches;
    }
  });

  it('performDeltaSync pushes dirty records, dequeues undone revlogs, and aborts merge on mid-sync logout', async () => {
    await ensureLocalInitialized();
    const deck = await upsertLocalDeck({ name: 'Cardiologia' });
    await saveLocalNote({
      deckId: deck.id,
      notetypeId: 'nt-basic',
      fields: ['Frente', 'Verso'],
      tags: ['sync'],
    });
    const snap = await loadLocalSnapshot();
    const savedCard = snap.cards.find((c) => c.deckId === deck.id);
    expect(savedCard).toBeDefined();
    const reviewOutcome = await recordLocalReview(savedCard!, 3, 1500);
    // Undoing review must dequeue its reviewLogId so undone revlog is NOT pushed
    await undoLocalReview(reviewOutcome.previousCardSnapshot, reviewOutcome.reviewLog.id);

    const dirtyBefore = await localDb.meta.get('dirty');
    const queuedRevlogs = ((dirtyBefore?.value as { revlogs?: string[] } | undefined)?.revlogs) || [];
    expect(queuedRevlogs).not.toContain(reviewOutcome.reviewLog.id);

    setAuthSession('jwt_onda3', 'tester');
    const origFetch = globalThis.fetch;
    const pushedBodies: Array<{ changes: { notes: Array<{ id: string }>; revlogs: Array<{ id: string }> } }> = [];

    try {
      globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.body && typeof init.body === 'string') {
          pushedBodies.push(JSON.parse(init.body));
        }
        return new Response(
          JSON.stringify({
            serverUsn: 77,
            changes: {
              decks: [],
              deckConfigs: [],
              notetypes: [],
              notes: [],
              cards: [],
              revlogs: [],
              hashiNotes: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const syncRes = await performDeltaSync(false);
      expect(syncRes.pushedItems).toBeGreaterThan(0);
      expect(pushedBodies[0]?.changes.notes.some((n) => n.id === savedCard!.noteId)).toBe(true);
      expect(pushedBodies[0]?.changes.revlogs.some((r) => r.id === reviewOutcome.reviewLog.id)).toBe(false);
      expect(await getDirtyCount()).toBe(0);

      // Mid-sync logout: resolve server response AFTER clearLocalSessionData() advances sessionEpoch
      let resolveServer!: (res: Response) => void;
      globalThis.fetch = (() =>
        new Promise<Response>((resolve) => {
          resolveServer = resolve;
        })) as typeof fetch;

      const inFlight = performDeltaSync(false);
      await new Promise((r) => setTimeout(r, 10));
      await clearLocalSessionData();
      clearAuthSession();

      resolveServer(
        new Response(
          JSON.stringify({
            serverUsn: 99,
            changes: {
              decks: [
                {
                  id: 'd-leaked-from-old-account',
                  name: 'Old Account Deck',
                  description: '',
                  icon: '',
                  accentColor: '',
                  favorite: false,
                  newLimitPerDay: 25,
                  reviewLimitPerDay: 200,
                  updatedAt: Date.now(),
                  usn: 99,
                },
              ],
              deckConfigs: [],
              notetypes: [],
              notes: [],
              cards: [],
              revlogs: [],
              hashiNotes: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      const abortedRes = await inFlight;
      expect(abortedRes).toEqual({ pulledCards: 0, pushedItems: 0 });
      const leakedDeck = await localDb.decks.get('d-leaked-from-old-account');
      expect(leakedDeck).toBeUndefined();
    } finally {
      clearAuthSession();
      globalThis.fetch = origFetch;
    }
  });

  it('hydrateContainerOfflineMedia swaps cached image src to Blob URL and restores original src before revoking', async () => {
    const container = document.createElement('div');
    container.innerHTML = '<img src="https://anki.orizn.digital/api/media/brain%20map.png" alt="Brain" />';
    const img = container.querySelector('img') as HTMLImageElement;

    const events: string[] = [];
    const origCaches = (window as unknown as { caches?: unknown }).caches;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;

    const fakeBlob = new Blob(['pngdata'], { type: 'image/png' });
    (window as unknown as { caches?: unknown }).caches = {
      open: async () => ({
        match: async (key: string) =>
          key.includes('brain%20map.png') ? new Response(fakeBlob, { status: 200 }) : undefined,
      }),
    };
    URL.createObjectURL = () => 'blob:kortex/offline-brain';
    URL.revokeObjectURL = (url: string) => {
      events.push(`revoke:${url}|srcNow=${img.src}`);
    };

    try {
      const cleanup = hydrateContainerOfflineMedia(container);
      // Wait for async Cache Storage hydration
      await new Promise((r) => setTimeout(r, 20));
      expect(img.src).toBe('blob:kortex/offline-brain');
      expect(img.dataset.kortexMediaSrc).toBe('https://anki.orizn.digital/api/media/brain%20map.png');

      cleanup();
      expect(img.src).toBe('https://anki.orizn.digital/api/media/brain%20map.png');
      expect(events[0]).toBe(
        'revoke:blob:kortex/offline-brain|srcNow=https://anki.orizn.digital/api/media/brain%20map.png'
      );
    } finally {
      (window as unknown as { caches?: unknown }).caches = origCaches;
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it('blocks multi-pass CSS/style sanitizer bypasses, protocol-relative token leaks, and post-logout media cache writes', async () => {
    const bypassCss = [
      '@im@import x;port "https://evil.test/a.css";',
      '@font-face { font-family: X; src: url("https://evil.test/f.woff2"); }',
      'a { background: url(//*a*/*b*/ "https://evil.test/p.png"); }',
      'b { background: url(\\2f*x*\\2f "https://evil.test/q.png"); }',
      'c { background: url("ht\\9 tps://evil.test/t.png"); }',
      'd { background: src("https://evil.test/s.png"); }',
      'e { background: url("/api/media/safe_card.png"); }',
      '</styexpression()le><script>alert(1)</script>',
    ].join('\n');
    const cleanCss = sanitizeCardCss(bypassCss);
    expect(cleanCss).not.toContain('@import');
    expect(cleanCss).not.toContain('@font-face');
    expect(cleanCss).not.toContain('</style>');
    expect(cleanCss).not.toContain('evil.test');
    expect(cleanCss).toContain('url("/api/media/safe_card.png")');

    const sneakyHtml =
      '<div style="//*a*/*b*/position: fixed; position: //*a*/*b*/fixed; inset-inline-start: 0; color: #22c55e">ok</div>';
    const cleanHtml = sanitizeCardHtml(sneakyHtml);
    expect(cleanHtml).not.toContain('position');
    expect(cleanHtml).not.toContain('inset-inline');
    expect(cleanHtml).toContain('color: #22c55e');

    // resolveMediaUrl must NEVER attach ?token= to protocol-relative URLs
    const w = window as unknown as { kortexDesktop?: { isElectron: true } };
    setAuthSession('secret_jwt_456', 'tester');
    w.kortexDesktop = { isElectron: true };
    try {
      expect(resolveMediaUrl('//evil.test/steal.png')).toBe('');
      expect(resolveMediaUrl('/\\evil.test/steal.png')).toBe('');
      expect(resolveMediaUrl('card.png#frag')).toContain('token=secret_jwt_456#frag');
    } finally {
      delete w.kortexDesktop;
      clearAuthSession();
    }

    // extractShareCodeFromUrlString must not throw URIError on malformed percent encoding
    expect(extractShareCodeFromUrlString('kortex://share/%E0%A4%A')).toBe('%E0%A4%A');

    // cacheMediaFilesOffline must abort and NOT call cache.put after clearOfflineMediaCache()
    const putKeys: string[] = [];
    const origCaches = (window as unknown as { caches?: unknown }).caches;
    const origFetch = globalThis.fetch;
    (window as unknown as { caches?: unknown }).caches = {
      open: async () => ({
        match: async () => undefined,
        keys: async () => [],
        put: async (k: string) => {
          putKeys.push(k);
        },
        delete: async () => true,
      }),
      delete: async () => true,
    };
    let resolveMediaFetch!: (res: Response) => void;
    globalThis.fetch = (() =>
      new Promise<Response>((resolve) => {
        resolveMediaFetch = resolve;
      })) as typeof fetch;

    setAuthSession('jwt_user_a', 'user_a');
    try {
      const dlPromise = cacheMediaFilesOffline(['private_a.png']);
      await new Promise((r) => setTimeout(r, 15));
      await clearOfflineMediaCache();
      clearAuthSession();
      resolveMediaFetch(new Response(new Blob(['secret'], { type: 'image/png' }), { status: 200 }));
      const outcome = await dlPromise;
      expect(outcome.ok).toBe(false);
      expect(putKeys).toEqual([]);
    } finally {
      clearAuthSession();
      globalThis.fetch = origFetch;
      (window as unknown as { caches?: unknown }).caches = origCaches;
    }
  });
});
