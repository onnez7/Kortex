import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultMobileSettings, createDefaultUserSettings } from '@kortex/shared';
import {
  buildShareDeckUrl,
  clearAuthSession,
  getApkgExportUrl,
  isNativeAppShell,
  setAuthSession,
} from '../lib/apiClient.js';
import { extractShareCodeFromUrlString, getAppPlatform } from '../lib/nativeBridge.js';
import {
  clearOfflineMediaCache,
  extractDeckMediaFilenames,
} from '../lib/offlineMediaCache.js';
import {
  clearLocalSessionData,
  deleteLocalDeck,
  ensureLocalInitialized,
  getDirtyCount,
  loadLocalSnapshot,
  localDb,
  recordLocalReview,
  saveLocalNote,
  saveLocalSettings,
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
});
