import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, X } from 'lucide-react';
import {
  buildAnkiStudyQueue,
  createDefaultDeckConfig,
  createDefaultUserSettings,
  filterCardsByAnkiQuery,
  getStudyDayDateString,
  resolveThemeCssVariables,
  type Card,
  type Deck,
  type DeckConfig,
  type FilteredDeckConfig,
  type HashiNote,
  type Note,
  type Notetype,
  type ReviewLogEntry,
  type ReviewRating,
  type SharedDeckSummary,
  type StudyDashboardStats,
  type UserSettings,
} from '@kortex/shared';
import { Sidebar, type ActiveTab } from './components/Sidebar.js';
import { BentoDashboard } from './components/BentoDashboard.js';
import { ReviewerScreen } from './components/ReviewerScreen.js';
import { MobileReviewer } from './components/MobileReviewer.js';
import { CardEditorModal } from './components/CardEditorModal.js';
import {
  GlobalPomodoroIsland,
  PomodoroMobileTopBar,
  PomodoroProvider,
} from './components/GlobalPomodoroIsland.js';
import { DeckOptionsModal } from './components/DeckOptionsModal.js';
import { CustomStudyModal } from './components/CustomStudyModal.js';
import { NotetypeManagerModal } from './components/NotetypeManagerModal.js';
import { CardInfoModal } from './components/CardInfoModal.js';
import { CommandPaletteModal } from './components/CommandPaletteModal.js';
import { ApkgModal } from './components/ApkgModal.js';
import { DeckIconPickerModal } from './components/DeckIconPickerModal.js';
import { ShareDeckModal } from './components/ShareDeckModal.js';
import { SharedDeckImportModal } from './components/SharedDeckImportModal.js';
import { AuthModal } from './components/AuthModal.js';
import { WebAuthGate } from './components/WebAuthGate.js';

// Code-split heavy secondary views so initial mobile JS load stays fast
const DownloadsPage = lazy(() =>
  import('./components/DownloadsPage.js').then((m) => ({ default: m.DownloadsPage }))
);
const CardBrowserView = lazy(() =>
  import('./components/CardBrowserView.js').then((m) => ({ default: m.CardBrowserView }))
);
const StatsPageView = lazy(() =>
  import('./components/StatsPageView.js').then((m) => ({ default: m.StatsPageView }))
);
const PrepStationView = lazy(() =>
  import('./components/PrepStationView.js').then((m) => ({ default: m.PrepStationView }))
);
const HashiNotesView = lazy(() =>
  import('./components/HashiNotesView.js').then((m) => ({ default: m.HashiNotesView }))
);
const GamesHubView = lazy(() =>
  import('./components/GamesHubView.js').then((m) => ({ default: m.GamesHubView }))
);
const SocialProfileView = lazy(() =>
  import('./components/SocialProfileView.js').then((m) => ({ default: m.SocialProfileView }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal.js').then((m) => ({ default: m.SettingsModal }))
);
import {
  applyNoteSiblingsActionLocal,
  applyPresetToSubdecksLocal,
  batchBrowserCardsActionLocal,
  cleanupEmptyCardsLocal,
  clearLocalSessionData,
  createLocalPreSyncBackup,
  createOrRebuildFilteredDeckLocal,
  deleteLocalDeck,
  deleteLocalDeckConfig,
  deleteLocalNote,
  deleteLocalNotetype,
  emptyFilteredDeckLocal,
  getDirtyCount,
  loadLocalSnapshot,
  performDeltaSync,
  recordLocalReview,
  renameDeckCascadeLocal,
  saveLocalNote,
  saveLocalSettings,
  unburyDeckCardsLocal,
  undoLocalReview,
  updateLocalCardAction,
  upsertLocalDeck,
  upsertLocalDeckConfig,
  upsertLocalHashiNote,
  upsertLocalNotetype,
} from './lib/offlineStore.js';
import {
  getAuthToken,
  getSharedDeckPublicApi,
  getStoredUsername,
  isPublicWebDeployment,
  logoutApi,
  resolveMediaUrl,
} from './lib/apiClient.js';
import {
  consumeDesktopPendingOpenFiles,
  extractShareCodeFromUrlString,
  getAppPlatform,
  getNetworkStatus,
  hideNativeSplash,
  invokeTauriCommand,
  isTouchMobileViewport,
  listenTauriEvent,
  registerNativeLifecycle,
  syncDesktopSettingsToNative,
  syncNativeStatusBar,
} from './lib/nativeBridge.js';

function matchesKeyShortcut(e: KeyboardEvent, shortcutStr?: string): boolean {
  const raw = (shortcutStr || '').trim();
  if (!raw) return false;
  const parts = raw
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) return false;
  const keyToken = parts[parts.length - 1];
  const wantCtrl = parts.includes('ctrl') || parts.includes('control') || parts.includes('cmdorctrl');
  const wantShift = parts.includes('shift');
  const wantAlt = parts.includes('alt');
  const wantMeta = parts.includes('meta') || parts.includes('cmd') || parts.includes('super');
  if (e.ctrlKey !== wantCtrl || e.shiftKey !== wantShift || e.altKey !== wantAlt || e.metaKey !== wantMeta) {
    return false;
  }
  return e.key.toLowerCase() === keyToken;
}

function extractShareCodeFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const pathMatch = /^\/share\/([^/?#]+)/i.exec(window.location.pathname);
  if (pathMatch?.[1]) {
    try {
      return decodeURIComponent(pathMatch[1]);
    } catch {
      return pathMatch[1];
    }
  }
  const params = new URLSearchParams(window.location.search);
  const q = params.get('share');
  return q ? q.trim() : null;
}

export const App: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [deckConfigs, setDeckConfigs] = useState<DeckConfig[]>([createDefaultDeckConfig()]);
  const [notetypes, setNotetypes] = useState<Notetype[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [revlogs, setRevlogs] = useState<ReviewLogEntry[]>([]);
  const [hashiNotes, setHashiNotes] = useState<HashiNote[]>([]);
  const [settings, setSettings] = useState<UserSettings>(createDefaultUserSettings());
  const [stats, setStats] = useState<StudyDashboardStats>({
    studiedToday: 0,
    timeTodayMs: 0,
    paceSecondsPerCard: 0,
    trueRetentionPct: 100,
    currentStreakDays: 0,
    longestStreakDays: 0,
    studiedThisWeek: 0,
    heatmap: [],
    maturityBreakdown: { newCards: 0, learningCards: 0, youngCards: 0, matureCards: 0 },
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [browserInitialQuery, setBrowserInitialQuery] = useState<string>('');
  const [menuSlideIdx, setMenuSlideIdx] = useState(0);
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [studyDeckId, setStudyDeckId] = useState<string | null | undefined>(undefined);
  const [virtualStudyCardIds, setVirtualStudyCardIds] = useState<string[] | null>(null);
  const [undoState, setUndoState] = useState<{ card: Card; reviewLogId: string } | null>(null);

  // Modals
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorInitialDeckId, setEditorInitialDeckId] = useState<string | undefined>(undefined);
  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const [deckOptionsTarget, setDeckOptionsTarget] = useState<Deck | null | undefined>(undefined);
  const [customStudyTarget, setCustomStudyTarget] = useState<Deck | null | undefined>(undefined);
  const [notetypeMgrOpen, setNotetypeMgrOpen] = useState(false);
  const [cardInfoTarget, setCardInfoTarget] = useState<Card | null>(null);
  const [cmdPaletteOpen, setCmdPaletteOpen] = useState(false);
  const [apkgOpen, setApkgOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [pomoShowTrigger, setPomoShowTrigger] = useState(0);
  const [deckDialogParent, setDeckDialogParent] = useState<string | null>(null);
  const [newDeckName, setNewDeckName] = useState('');
  const [newDeckIcon, setNewDeckIcon] = useState('');
  const [renameDeckTarget, setRenameDeckTarget] = useState<Deck | null>(null);
  const [renameDeckInput, setRenameDeckInput] = useState('');
  const [renameDeckError, setRenameDeckError] = useState<string | null>(null);
  const [renamingDeck, setRenamingDeck] = useState(false);
  const [iconPickerDeck, setIconPickerDeck] = useState<Deck | null>(null);
  const [shareDeckTarget, setShareDeckTarget] = useState<Deck | null>(null);
  const [pendingDeleteDeck, setPendingDeleteDeck] = useState<Deck | null>(null);
  const [pendingDesktopApkgFile, setPendingDesktopApkgFile] = useState<File | null>(null);
  const [incomingShareCode, setIncomingShareCode] = useState<string | null>(() =>
    extractShareCodeFromLocation()
  );
  const [incomingSharePreview, setIncomingSharePreview] = useState<SharedDeckSummary | null>(null);
  const [incomingShareLoading, setIncomingShareLoading] = useState(false);
  const [incomingShareError, setIncomingShareError] = useState<string | null>(null);
  const [isDownloadsPage, setIsDownloadsPage] = useState<boolean>(() =>
    typeof window !== 'undefined' && /^\/downloads\/?$/i.test(window.location.pathname)
  );
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() => isTouchMobileViewport());
  const [forceClassicReviewer, setForceClassicReviewer] = useState(false);

  // Sync state
  const [isSyncing, setIsSyncing] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(Boolean(getAuthToken()));
  const [username, setUsername] = useState(getStoredUsername());
  const [dirtyCount, setDirtyCount] = useState(0);

  const refreshFromLocal = useCallback(async () => {
    const snap = await loadLocalSnapshot();
    setDecks(snap.decks);
    setDeckConfigs(snap.deckConfigs);
    setNotetypes(snap.notetypes);
    setNotes(snap.notes);
    setCards(snap.cards);
    setRevlogs(snap.revlogs);
    setHashiNotes(snap.hashiNotes);
    setSettings(snap.settings);
    setStats(snap.stats);
    setDirtyCount(await getDirtyCount());
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshFromLocal();
  }, [refreshFromLocal]);

  useEffect(() => {
    if (!incomingShareCode) {
      setIncomingSharePreview(null);
      setIncomingShareError(null);
      setIncomingShareLoading(false);
      return;
    }
    let cancelled = false;
    setIncomingShareLoading(true);
    setIncomingShareError(null);
    getSharedDeckPublicApi(incomingShareCode)
      .then((res) => {
        if (!cancelled) setIncomingSharePreview(res.share);
      })
      .catch((err) => {
        if (!cancelled) {
          setIncomingSharePreview(null);
          setIncomingShareError(
            err instanceof Error ? err.message : 'Não foi possível carregar este baralho compartilhado.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setIncomingShareLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [incomingShareCode]);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const handleSync = useCallback(
    async (forceFull = false) => {
      if (!getAuthToken()) {
        setAuthOpen(true);
        return;
      }
      setIsSyncing(true);
      try {
        if (forceFull && settingsRef.current.desktopSettings?.localBackupBeforeSync) {
          await createLocalPreSyncBackup().catch(() => undefined);
        }
        await performDeltaSync(forceFull);
        await refreshFromLocal();
      } catch (err) {
        console.warn('Sync offline ou temporariamente indisponível:', err);
      } finally {
        setIsSyncing(false);
      }
    },
    [refreshFromLocal]
  );

  const handleLogout = useCallback(
    async (opts?: { skipConfirm?: boolean }) => {
      if (
        !opts?.skipConfirm &&
        !window.confirm(
          'Deseja sair da sua conta? Alterações pendentes serão sincronizadas antes de sair.'
        )
      ) {
        return;
      }
      if (getAuthToken()) {
        try {
          if ((await getDirtyCount()) > 0) {
            await performDeltaSync(false);
          }
        } catch {
          // Allow offline logout even if sync is temporarily unreachable
        }
      }
      await logoutApi();
      await clearLocalSessionData();
      setIsAuthenticated(false);
      setUsername('');
      setSelectedDeckId(null);
      setStudyDeckId(undefined);
      setVirtualStudyCardIds(null);
      setActiveTab('dashboard');
      setSettingsOpen(false);
      setAuthOpen(false);
      await refreshFromLocal();
    },
    [refreshFromLocal]
  );

  useEffect(() => {
    const onOnline = () => {
      if (getAuthToken()) void handleSync(false);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [handleSync]);

  // Global Command Palette shortcut (Ctrl+K / Cmd+K) & Desktop Quick Add shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdPaletteOpen((v) => !v);
        return;
      }
      const quickShortcut =
        settings.desktopSettings?.globalQuickAddShortcut || 'Ctrl+Shift+A';
      if (matchesKeyShortcut(e, quickShortcut)) {
        e.preventDefault();
        setEditingNote(null);
        setEditorOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settings.desktopSettings?.globalQuickAddShortcut]);

  // Desktop (Tauri v2) native settings sync, auto-sync on launch/close & .apkg open args
  const desktopAutoSyncRanRef = useRef(false);
  useEffect(() => {
    void syncDesktopSettingsToNative(settings.desktopSettings);
  }, [settings.desktopSettings]);

  useEffect(() => {
    if (loading || getAppPlatform() !== 'desktop') return;
    if (!desktopAutoSyncRanRef.current) {
      desktopAutoSyncRanRef.current = true;
      if (settings.desktopSettings?.autoSyncOnLaunch && getAuthToken()) {
        void handleSync(false);
      }
      void consumeDesktopPendingOpenFiles().then((files) => {
        if (files.length > 0) {
          const first = files[0];
          const copy = new Uint8Array(first.bytes.byteLength);
          copy.set(first.bytes);
          const fileObj = new File([copy.buffer], first.name, {
            type: 'application/octet-stream',
          });
          setPendingDesktopApkgFile(fileObj);
          setApkgOpen(true);
        }
      });
    }
  }, [loading, settings.desktopSettings?.autoSyncOnLaunch, handleSync]);

  useEffect(() => {
    if (getAppPlatform() !== 'desktop') return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void listenTauriEvent('kortex://before-close', () => {
      void (async () => {
        try {
          if (getAuthToken() && (await getDirtyCount()) > 0) {
            await Promise.race([
              performDeltaSync(false),
              new Promise((r) => setTimeout(r, 4000)),
            ]);
          }
        } catch {
          // Always allow exit even if sync fails
        } finally {
          await invokeTauriCommand('confirm_app_exit');
        }
      })();
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const isDark = useMemo(() => {
    if (settings.themeMode === 'dark') return true;
    if (settings.themeMode === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
  }, [settings.themeMode]);

  useEffect(() => {
    const vars = resolveThemeCssVariables(settings, isDark);
    const root = document.documentElement;
    root.lang = settings.language || 'pt-BR';
    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value);
    }
    const bgHex = vars['--bg'] || (isDark ? '#171822' : '#f4f6fb');
    void syncNativeStatusBar(bgHex, isDark, false);
  }, [settings, isDark]);

  // Track viewport changes for automatic Mobile-First Reviewer on phones/tablets
  useEffect(() => {
    const updateViewport = () => setIsMobileViewport(isTouchMobileViewport());
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  // Hide native Capacitor splash screen once data snapshot is ready
  useEffect(() => {
    if (!loading) void hideNativeSplash();
  }, [loading]);

  // Native Mobile/Desktop lifecycle: Deep links (/share/... or kortex://share/...), Android Back button & Auto-Sync
  const nativeHandlersRef = useRef<{
    onDeepLink: (rawUrl: string) => void;
    onBackButton: () => boolean;
    onResume: () => void;
    onPause: () => void;
  } | null>(null);

  nativeHandlersRef.current = {
    onDeepLink: (rawUrl) => {
      const code = extractShareCodeFromUrlString(rawUrl);
      if (code) {
        setIsDownloadsPage(false);
        setIncomingShareCode(code);
      }
    },
    onBackButton: () => {
      if (pendingDeleteDeck) {
        setPendingDeleteDeck(null);
        return true;
      }
      if (cmdPaletteOpen) {
        setCmdPaletteOpen(false);
        return true;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return true;
      }
      if (editorOpen) {
        setEditorOpen(false);
        return true;
      }
      if (notetypeMgrOpen) {
        setNotetypeMgrOpen(false);
        return true;
      }
      if (deckOptionsTarget !== undefined) {
        setDeckOptionsTarget(undefined);
        return true;
      }
      if (customStudyTarget !== undefined) {
        setCustomStudyTarget(undefined);
        return true;
      }
      if (shareDeckTarget) {
        setShareDeckTarget(null);
        return true;
      }
      if (incomingShareCode) {
        setIncomingShareCode(null);
        return true;
      }
      if (apkgOpen) {
        setApkgOpen(false);
        return true;
      }
      if (authOpen) {
        setAuthOpen(false);
        return true;
      }
      if (cardInfoTarget) {
        setCardInfoTarget(null);
        return true;
      }
      if (iconPickerDeck) {
        setIconPickerDeck(null);
        return true;
      }
      if (renameDeckTarget) {
        setRenameDeckTarget(null);
        return true;
      }
      if (deckDialogParent !== null) {
        setDeckDialogParent(null);
        return true;
      }
      if (studyDeckId !== undefined || virtualStudyCardIds !== null) {
        setStudyDeckId(undefined);
        setVirtualStudyCardIds(null);
        setForceClassicReviewer(false);
        void refreshFromLocal();
        return true;
      }
      if (activeTab !== 'dashboard') {
        setActiveTab('dashboard');
        return true;
      }
      if (selectedDeckId) {
        setSelectedDeckId(null);
        return true;
      }
      return false;
    },
    onResume: () => {
      const mob = settings.mobileSettings;
      if (!getAuthToken() || mob?.autoSyncOnOpen === false) return;
      void getNetworkStatus().then((net) => {
        if (!net.connected) return;
        if (mob?.syncWifiOnly && !net.isWifi) return;
        void handleSync(false);
      });
    },
    onPause: () => {
      const mob = settings.mobileSettings;
      if (!getAuthToken() || mob?.autoSyncOnBackground === false) return;
      void getNetworkStatus().then((net) => {
        if (!net.connected) return;
        if (mob?.syncWifiOnly && !net.isWifi) return;
        void handleSync(false);
      });
    },
  };

  useEffect(() => {
    return registerNativeLifecycle({
      onDeepLink: (rawUrl) => nativeHandlersRef.current?.onDeepLink(rawUrl),
      onBackButton: () => nativeHandlersRef.current?.onBackButton() ?? false,
      onResume: () => nativeHandlersRef.current?.onResume(),
      onPause: () => nativeHandlersRef.current?.onPause(),
    });
  }, []);

  // Register custom uploaded Gallery Fonts (@font-face) globally
  useEffect(() => {
    const fontAssets = (settings.galleryAssets || []).filter((a) => a.folder === 'fonts');
    for (const fa of fontAssets) {
      if (typeof FontFace !== 'undefined') {
        const face = new FontFace(
          `OnigiriCustom_${fa.id}`,
          `url("${resolveMediaUrl(fa.url)}")`
        );
        void face
          .load()
          .then((loaded) => document.fonts.add(loaded))
          .catch(() => {});
      }
    }
  }, [settings.galleryAssets]);

  // Main Menu Slideshow rotation
  useEffect(() => {
    const urls = settings.menuStyle?.slideshowUrls || [];
    if (settings.menuStyle?.backgroundMode !== 'slideshow' || urls.length < 2) return;
    const intervalMs = Math.max(10, settings.menuStyle?.slideshowIntervalSec || 60) * 1000;
    const t = window.setInterval(() => {
      setMenuSlideIdx((idx) => (idx + 1) % urls.length);
    }, intervalMs);
    return () => window.clearInterval(t);
  }, [settings.menuStyle?.backgroundMode, settings.menuStyle?.slideshowUrls, settings.menuStyle?.slideshowIntervalSec]);

  const launchVirtualStudySession = useCallback(
    (_name: string, config: FilteredDeckConfig) => {
      const matched = filterCardsByAnkiQuery(config.searchQuery, {
        cards,
        notes,
        decks,
        notetypes,
      }).filter((c) => !c.deleted && !c.suspended && !c.buried);

      const sorted = [...matched];
      switch (config.sortOrder) {
        case 'random':
          sorted.sort(() => Math.random() - 0.5);
          break;
        case 'ivl_asc':
          sorted.sort((a, b) => a.scheduledDays - b.scheduledDays);
          break;
        case 'ivl_desc':
          sorted.sort((a, b) => b.scheduledDays - a.scheduledDays);
          break;
        case 'lapses_desc':
          sorted.sort((a, b) => b.lapses - a.lapses);
          break;
        case 'due_asc':
          sorted.sort((a, b) => a.due - b.due);
          break;
        case 'added_asc':
          sorted.sort((a, b) => a.id.localeCompare(b.id));
          break;
        case 'oldest':
        default:
          sorted.sort((a, b) => (a.lastReview || 0) - (b.lastReview || 0));
          break;
      }

      const pickedIds = sorted.slice(0, Math.max(1, config.limit || 100)).map((c) => c.id);
      setStudyDeckId(undefined);
      setVirtualStudyCardIds(pickedIds);
    },
    [cards, notes, decks, notetypes]
  );

  // Official Anki v3 Study Queue (overdue learning -> due/new -> lookahead learning fallback!)
  const studyQueueState = useMemo(() => {
    if (virtualStudyCardIds !== null) {
      const idSet = new Set(virtualStudyCardIds);
      const scopedCards = cards.filter((c) => idSet.has(c.id));
      // Override per-deck daily caps to allow the full virtual session pool
      const virtualDecks = decks.map((d) => ({
        ...d,
        newLimitPerDay: Math.max(d.newLimitPerDay || 25, virtualStudyCardIds.length),
        reviewLimitPerDay: Math.max(d.reviewLimitPerDay || 200, virtualStudyCardIds.length),
      }));
      return buildAnkiStudyQueue({
        cards: scopedCards,
        notes,
        decks: virtualDecks,
        deckConfigs,
        revlogs,
        targetDeckId: null,
        rolloverHour: settings.gamification.dayRolloverHour ?? 4,
      });
    }

    if (studyDeckId === undefined) {
      return {
        queue: [],
        counts: {
          newCount: 0,
          learnCount: 0,
          reviewCount: 0,
          buriedCount: 0,
          nextLearningDueMs: null,
        },
        activeConfig: deckConfigs[0] || createDefaultDeckConfig(),
      };
    }
    return buildAnkiStudyQueue({
      cards,
      notes,
      decks,
      deckConfigs,
      revlogs,
      targetDeckId: studyDeckId,
      rolloverHour: settings.gamification.dayRolloverHour ?? 4,
    });
  }, [
    virtualStudyCardIds,
    studyDeckId,
    cards,
    notes,
    decks,
    deckConfigs,
    revlogs,
    settings.gamification.dayRolloverHour,
  ]);

  const activeWallpaper = (() => {
    const bgMode = settings.menuStyle?.backgroundMode || 'color';
    if (bgMode === 'slideshow') {
      const urls = settings.menuStyle?.slideshowUrls || [];
      return urls.length > 0 ? urls[menuSlideIdx % urls.length] : '';
    }
    if (bgMode === 'image') {
      return isDark ? settings.wallpaperDark : settings.wallpaperLight;
    }
    return '';
  })();
  const sidebarRight = settings.sidebarStyle?.position === 'right';
  const openBrowserWithQuery = useCallback((q: string) => {
    setBrowserInitialQuery(q);
    setActiveTab('browser');
  }, []);

  const handleStudyAnswer = useCallback(
    async (card: Card, rating: ReviewRating, durationMs: number, comboMult = 1) => {
      const res = await recordLocalReview(card, rating, durationMs, comboMult);
      setUndoState({
        card: res.previousCardSnapshot,
        reviewLogId: res.reviewLog.id,
      });
      // O(1) in-memory state update during active study so 10,000+ card collections never lag!
      setCards((prev) => prev.map((c) => (c.id === res.updatedCard.id ? res.updatedCard : c)));
      setRevlogs((prev) => [...prev, res.reviewLog]);
      if (res.updatedSettings) {
        setSettings(res.updatedSettings);
      }
      setStats((prev) => ({
        ...prev,
        studiedToday: prev.studiedToday + 1,
        timeTodayMs: prev.timeTodayMs + res.reviewLog.durationMs,
      }));
      setDirtyCount((d) => d + 1);
      return {
        becameLeech: res.becameLeech,
        leechSuspended: res.leechSuspended,
      };
    },
    []
  );

  if (isDownloadsPage) {
    return (
      <Suspense fallback={<div className="h-screen flex items-center justify-center text-sm">Carregando downloads...</div>}>
        <DownloadsPage
          onBackToApp={() => {
            setIsDownloadsPage(false);
            if (typeof window !== 'undefined' && /^\/downloads/i.test(window.location.pathname)) {
              window.history.replaceState({}, '', '/');
            }
          }}
        />
      </Suspense>
    );
  }

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center text-sm font-semibold">
        Preparando seu espaço Kortex + FSRS...
      </div>
    );
  }

  if (isPublicWebDeployment() && !isAuthenticated) {
    return (
      <WebAuthGate
        pendingShare={incomingSharePreview}
        onAuthenticated={async (loggedInUser) => {
          setIsAuthenticated(true);
          setUsername(loggedInUser);
          await handleSync(true);
        }}
      />
    );
  }

  return (
    <PomodoroProvider
      settings={settings}
      onUpdateSettings={async (next) => {
        const saved = await saveLocalSettings(next);
        setSettings(saved);
      }}
    >
      <div
        className={`oni-app-backdrop min-h-[100dvh] flex ${
          sidebarRight ? 'flex-row-reverse' : 'flex-row'
        } relative overflow-x-hidden`}
      style={{
        gap:
          studyDeckId === undefined && virtualStudyCardIds === null && settings.sidebarStyle?.position !== 'hidden'
            ? `${settings.menuStyle?.sidebarGapPx ?? 0}px`
            : undefined,
        ...(activeWallpaper
          ? {
              backgroundImage: `url("${resolveMediaUrl(activeWallpaper)}")`,
            }
          : {}),
      }}
    >
      {studyDeckId !== undefined || virtualStudyCardIds !== null ? (
        <div className="flex-1">
          {(settings.mobileSettings?.useMobileReviewer ?? true) &&
          isMobileViewport &&
          !forceClassicReviewer ? (
            <MobileReviewer
              queue={studyQueueState.queue}
              queueCounts={studyQueueState.counts}
              activeDeckConfig={studyQueueState.activeConfig}
              decks={decks}
              notes={notes}
              notetypes={notetypes}
              settings={settings}
              isDark={isDark}
              onExit={() => {
                setStudyDeckId(undefined);
                setVirtualStudyCardIds(null);
                setForceClassicReviewer(false);
                void refreshFromLocal();
                if (getAuthToken()) void handleSync(false);
              }}
              onAnswer={handleStudyAnswer}
              canUndo={Boolean(undoState)}
              onUndoLast={async () => {
                if (!undoState) return;
                await undoLocalReview(undoState.card, undoState.reviewLogId);
                setUndoState(null);
                await refreshFromLocal();
              }}
              onCardAction={async (card, action) => {
                await updateLocalCardAction(card.id, action);
                await refreshFromLocal();
              }}
              onOpenCardInfo={(card) => setCardInfoTarget(card)}
              onEditNote={(note) => {
                const noteCard = cards.find((c) => !c.deleted && c.noteId === note.id);
                setEditorInitialDeckId(noteCard?.deckId);
                setEditingNote(note);
                setEditorOpen(true);
              }}
              onUpdateSettings={async (next) => {
                const saved = await saveLocalSettings(next);
                setSettings(saved);
              }}
              onSwitchToClassicReviewer={() => setForceClassicReviewer(true)}
            />
          ) : (
            <ReviewerScreen
              queue={studyQueueState.queue}
              queueCounts={studyQueueState.counts}
              activeDeckConfig={studyQueueState.activeConfig}
              decks={decks}
              notes={notes}
              notetypes={notetypes}
              settings={settings}
              studiedTodayTotal={stats.studiedToday}
              onExit={() => {
                setStudyDeckId(undefined);
                setVirtualStudyCardIds(null);
                setForceClassicReviewer(false);
                void refreshFromLocal();
                if (getAuthToken()) void handleSync(false);
              }}
              onAnswer={handleStudyAnswer}
              onUnlockAchievement={async (achId) => {
                if (settings.gamification.achievementsEarned.includes(achId)) return;
                const saved = await saveLocalSettings({
                  ...settings,
                  gamification: {
                    ...settings.gamification,
                    achievementsEarned: [...settings.gamification.achievementsEarned, achId],
                  },
                });
                setSettings(saved);
              }}
              onToggleGlobalPomodoro={() => setPomoShowTrigger((n) => n + 1)}
              canUndo={Boolean(undoState)}
              onUndoLast={async () => {
                if (!undoState) return;
                await undoLocalReview(undoState.card, undoState.reviewLogId);
                setUndoState(null);
                await refreshFromLocal();
              }}
              onCardAction={async (card, action) => {
                await updateLocalCardAction(card.id, action);
                await refreshFromLocal();
              }}
              onNoteAction={async (noteId, action) => {
                await applyNoteSiblingsActionLocal(noteId, action);
                await refreshFromLocal();
              }}
              onOpenCardInfo={(card) => setCardInfoTarget(card)}
              onEditNote={(note) => {
                const noteCard = cards.find((c) => !c.deleted && c.noteId === note.id);
                setEditorInitialDeckId(noteCard?.deckId);
                setEditingNote(note);
                setEditorOpen(true);
              }}
              onDeleteNote={async (noteId) => {
                await deleteLocalNote(noteId);
                await refreshFromLocal();
              }}
              onQuickHashiNote={async (title, content, cardId, deckId) => {
                await upsertLocalHashiNote({ title, content, cardId, deckId });
                await refreshFromLocal();
              }}
            />
          )}
        </div>
      ) : (
        <>
          <Sidebar
            decks={decks}
            cards={cards}
            notes={notes}
            revlogs={revlogs}
            deckConfigs={deckConfigs}
            settings={settings}
            stats={stats}
            activeTab={activeTab}
            selectedDeckId={selectedDeckId}
            onSelectTab={setActiveTab}
            onSelectDeck={setSelectedDeckId}
            onFilterInBrowser={openBrowserWithQuery}
            onStartStudy={(deckId) => {
              setVirtualStudyCardIds(null);
              setStudyDeckId(deckId ?? null);
            }}
            onQuickLaunchFiltered={async (name, config) => {
              launchVirtualStudySession(name, config);
            }}
            onUpdateSettings={async (next) => {
              const saved = await saveLocalSettings(next);
              setSettings(saved);
            }}
            onToggleFavoriteDeck={async (deck) => {
              await upsertLocalDeck({ ...deck, favorite: !deck.favorite });
              await refreshFromLocal();
            }}
            onCreateSubdeck={(parentName) => {
              setDeckDialogParent(parentName);
              setNewDeckName('');
              setNewDeckIcon('');
            }}
            onRenameDeck={(deck) => {
              setRenameDeckTarget(deck);
              setRenameDeckInput(deck.name);
              setRenameDeckError(null);
            }}
            onReparentDeck={async (draggedId, newParentName) => {
              const d = decks.find((x) => x.id === draggedId);
              if (!d) return;
              const short = d.name.split('::').pop() || d.name;
              const nextFull = newParentName ? `${newParentName}::${short}` : short;
              if (nextFull === d.name || nextFull.startsWith(`${d.name}::`)) return;
              await renameDeckCascadeLocal(d.id, nextFull);
              await refreshFromLocal();
              if (getAuthToken()) void handleSync(false);
            }}
            onOpenDeckOptions={(deck) => setDeckOptionsTarget(deck)}
            onOpenIconPicker={(deck) => setIconPickerDeck(deck)}
            onOpenShareDeck={(deck) => setShareDeckTarget(deck)}
            onOpenCustomStudy={(deck) => setCustomStudyTarget(deck)}
            onUnburyDeck={async (deckId) => {
              await unburyDeckCardsLocal(deckId);
              await refreshFromLocal();
            }}
            onDeleteDeck={(deck) => {
              setPendingDeleteDeck(deck);
            }}
            onOpenAddCard={(deckId) => {
              setEditingNote(null);
              setEditorInitialDeckId(deckId);
              setEditorOpen(true);
            }}
            onOpenCreateDeck={() => {
              setDeckDialogParent('');
              setNewDeckName('');
              setNewDeckIcon('');
            }}
            onOpenApkgModal={() => setApkgOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenAuthModal={() => setAuthOpen(true)}
            onTriggerSync={() => void handleSync(false)}
            isSyncing={isSyncing}
            isAuthenticated={isAuthenticated}
            username={username}
            dirtyCount={dirtyCount}
            onToggleCollapse={async () => {
              const saved = await saveLocalSettings({
                ...settings,
                sidebarCollapsed: !settings.sidebarCollapsed,
              });
              setSettings(saved);
            }}
          />

          <main className="flex-1 min-w-0 h-[100dvh] overflow-y-auto pb-20 md:pb-0">
            <PomodoroMobileTopBar />
            <Suspense
              fallback={
                <div className="p-8 text-center text-xs opacity-65">Carregando módulo...</div>
              }
            >
            {activeTab === 'dashboard' && (
              <BentoDashboard
                decks={decks}
                cards={cards}
                revlogs={revlogs}
                deckConfigs={deckConfigs}
                hashiNotes={hashiNotes}
                stats={stats}
                settings={settings}
                selectedDeckId={selectedDeckId}
                onSelectDeck={setSelectedDeckId}
                onStartStudy={(deckId) => setStudyDeckId(deckId ?? null)}
                onOpenDeckOptions={(deck) => setDeckOptionsTarget(deck)}
                onOpenShareDeck={(deck) => setShareDeckTarget(deck)}
                onOpenCustomStudy={(deck) => setCustomStudyTarget(deck)}
                onUpdateDeckDescription={async (deck, description) => {
                  await upsertLocalDeck({ ...deck, description });
                  await refreshFromLocal();
                }}
                onRebuildFilteredDeck={async (deck) => {
                  if (!deck.filteredConfig) return;
                  await createOrRebuildFilteredDeckLocal({
                    deckId: deck.id,
                    name: deck.name,
                    config: deck.filteredConfig,
                  });
                  await refreshFromLocal();
                }}
                onEmptyFilteredDeck={async (deckId) => {
                  await emptyFilteredDeckLocal(deckId);
                  await refreshFromLocal();
                }}
                onUnburyDeck={async (deckId) => {
                  await unburyDeckCardsLocal(deckId);
                  await refreshFromLocal();
                }}
                onOpenAddCard={(deckId) => {
                  setEditingNote(null);
                  setEditorInitialDeckId(deckId);
                  setEditorOpen(true);
                }}
                onOpenHashiNotes={() => setActiveTab('hashi')}
                onOpenPrepStation={() => setActiveTab('prep')}
                onOpenGamesHub={() => setActiveTab('games')}
                onOpenCommandPalette={() => setCmdPaletteOpen(true)}
                onQuickLaunchFiltered={async (name, config) => {
                  launchVirtualStudySession(name, config);
                }}
                onSavePinnedHashi={async (content) => {
                  const existing = hashiNotes.find((h) => h.pinned && !h.trashedAt);
                  await upsertLocalHashiNote({
                    id: existing?.id,
                    title: existing?.title || 'Nota Fixada',
                    content,
                    pinned: true,
                  });
                  await refreshFromLocal();
                }}
                onOpenApkgModal={() => setApkgOpen(true)}
                onOpenSettings={() => setSettingsOpen(true)}
                onCreateDeck={() => {
                  setDeckDialogParent('');
                  setNewDeckName('');
                  setNewDeckIcon('');
                }}
                onFilterInBrowser={openBrowserWithQuery}
                onUpdateSettings={async (next) => {
                  const saved = await saveLocalSettings(next);
                  setSettings(saved);
                }}
                onOpenAuthOrSync={() => {
                  if (isAuthenticated) void handleSync(false);
                  else setAuthOpen(true);
                }}
                isAuthenticated={isAuthenticated}
              />
            )}

            {activeTab === 'stats' && (
              <StatsPageView
                cards={cards}
                notes={notes}
                decks={decks}
                revlogs={revlogs}
                heatmap={stats.heatmap}
                currentStreak={stats.currentStreakDays}
                longestStreak={stats.longestStreakDays}
              />
            )}

            {activeTab === 'prep' && (
              <PrepStationView
                decks={decks}
                cards={cards}
                settings={settings}
                onUpdateSettings={async (next) => {
                  const saved = await saveLocalSettings(next);
                  setSettings(saved);
                }}
                onLaunchPlanStudy={async (name, config) => {
                  launchVirtualStudySession(name, config);
                }}
              />
            )}

            {activeTab === 'hashi' && (
              <HashiNotesView
                decks={decks}
                hashiNotes={hashiNotes}
                settings={settings}
                onSaveHashiNote={async (item) => {
                  await upsertLocalHashiNote(item);
                  await refreshFromLocal();
                }}
                onDeleteHashiNote={async (item, permanent) => {
                  if (permanent) {
                    await upsertLocalHashiNote({ ...item, deleted: true });
                  } else {
                    await upsertLocalHashiNote({ ...item, trashedAt: Date.now() });
                  }
                  await refreshFromLocal();
                }}
                onUpdateSettings={async (next) => {
                  const saved = await saveLocalSettings(next);
                  setSettings(saved);
                }}
              />
            )}

            {activeTab === 'games' && (
              <GamesHubView
                settings={settings}
                stats={stats}
                onUpdateSettings={async (next) => {
                  const saved = await saveLocalSettings(next);
                  setSettings(saved);
                }}
              />
            )}

            {activeTab === 'social' && (
              <SocialProfileView
                settings={settings}
                localStats={stats}
                isAuthenticated={isAuthenticated}
                onOpenAuthModal={() => setAuthOpen(true)}
                onUpdateSettings={async (next) => {
                  const saved = await saveLocalSettings(next);
                  setSettings(saved);
                }}
              />
            )}

            {activeTab === 'browser' && (
              <CardBrowserView
                mode="browser"
                language={settings.language}
                initialQuery={browserInitialQuery}
                iconStyle={settings.iconStyle || 'minimal'}
                decks={decks}
                notetypes={notetypes}
                notes={notes}
                cards={cards}
                revlogs={revlogs}
                hashiNotes={hashiNotes}
                onCloseBrowser={() => setActiveTab('dashboard')}
                onOpenAddCard={(deckId) => {
                  setEditingNote(null);
                  setEditorInitialDeckId(deckId);
                  setEditorOpen(true);
                }}
                onRenameDeck={(deck) => {
                  setRenameDeckTarget(deck);
                  setRenameDeckInput(deck.name);
                  setRenameDeckError(null);
                }}
                onCreateSubdeck={(parentName) => {
                  setDeckDialogParent(parentName);
                  setNewDeckName('');
                  setNewDeckIcon('');
                }}
                onReparentDeck={async (draggedId, newParentName) => {
                  const d = decks.find((x) => x.id === draggedId);
                  if (!d) return;
                  const short = d.name.split('::').pop() || d.name;
                  const nextFull = newParentName ? `${newParentName}::${short}` : short;
                  if (nextFull === d.name || nextFull.startsWith(`${d.name}::`)) return;
                  await renameDeckCascadeLocal(d.id, nextFull);
                  await refreshFromLocal();
                  if (getAuthToken()) void handleSync(false);
                }}
                onOpenDeckOptions={(deck) => setDeckOptionsTarget(deck)}
                onOpenShareDeck={(deck) => setShareDeckTarget(deck)}
                onDeleteDeck={async (deck) => {
                  if (selectedDeckId === deck.id) setSelectedDeckId(null);
                  await deleteLocalDeck(deck.id);
                  await refreshFromLocal();
                  if (getAuthToken()) void handleSync(false);
                }}
                onEditNote={(note) => {
                  const noteCard = cards.find((c) => !c.deleted && c.noteId === note.id);
                  setEditorInitialDeckId(noteCard?.deckId);
                  setEditingNote(note);
                  setEditorOpen(true);
                }}
                onDeleteNote={async (noteId) => {
                  await deleteLocalNote(noteId);
                  await refreshFromLocal();
                  if (getAuthToken()) void handleSync(false);
                }}
                onDeleteNotes={async (noteIds) => {
                  for (const nid of noteIds) {
                    await deleteLocalNote(nid);
                  }
                  await refreshFromLocal();
                  if (getAuthToken()) void handleSync(false);
                }}
                onOpenCardInfo={(card) => setCardInfoTarget(card)}
                onToggleSuspendCard={async (card) => {
                  await updateLocalCardAction(card.id, { suspended: !card.suspended });
                  await refreshFromLocal();
                  if (getAuthToken()) void handleSync(false);
                }}
                onResetCard={async (card) => {
                  await updateLocalCardAction(card.id, { reset: true });
                  await refreshFromLocal();
                  if (getAuthToken()) void handleSync(false);
                }}
                onBatchAction={async (cardIds, op) => {
                  await batchBrowserCardsActionLocal(cardIds, op);
                  await refreshFromLocal();
                  if (getAuthToken()) void handleSync(false);
                }}
                onSaveHashiNote={async (item) => {
                  await upsertLocalHashiNote(item);
                  await refreshFromLocal();
                }}
                onDeleteHashiNote={async (item, permanent) => {
                  if (permanent) {
                    await upsertLocalHashiNote({ ...item, deleted: true });
                  } else {
                    await upsertLocalHashiNote({ ...item, trashedAt: Date.now() });
                  }
                  await refreshFromLocal();
                }}
              />
            )}
            </Suspense>
          </main>
        </>
      )}

      {/* Persistent Global Pomodoro (Desktop island + Mobile bottom-sheet only when enabled) */}
      <GlobalPomodoroIsland
        forceShowTrigger={pomoShowTrigger}
        isMobileViewport={isMobileViewport}
      />

      {/* Create Deck / Subdeck Dialog */}
      {deckDialogParent !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <div className="oni-modal-card w-full max-w-sm p-5 space-y-4">
            <h3 className="font-bold text-base">
              {deckDialogParent ? `Novo Sub-baralho em "${deckDialogParent}"` : 'Novo Baralho'}
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={newDeckIcon}
                onChange={(e) => setNewDeckIcon(e.target.value)}
                placeholder="Sem"
                title="Emoji opcional do baralho"
                className="oni-input w-16 text-center text-sm py-2"
                maxLength={8}
              />
              <input
                type="text"
                value={newDeckName}
                onChange={(e) => setNewDeckName(e.target.value)}
                placeholder="Nome (use :: para sub-baralho)"
                autoFocus
                className="oni-input flex-1 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setNewDeckIcon('')}
                className={`px-2 py-1 rounded-lg text-[11px] border cursor-pointer ${
                  newDeckIcon === '' ? 'ring-1 ring-[var(--accent-color)]' : ''
                }`}
                style={{ borderColor: 'var(--border)' }}
              >
                Sem ícone
              </button>
              {['📘', '🇬🇧', '🇯🇵', '🧬', '💻', '📐', '🎯'].map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setNewDeckIcon(em)}
                  className={`w-7 h-7 rounded-lg text-sm border flex items-center justify-center cursor-pointer ${
                    newDeckIcon === em ? 'ring-2 ring-[var(--accent-color)]' : ''
                  }`}
                  style={{ borderColor: 'var(--border)' }}
                >
                  {em}
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeckDialogParent(null)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer"
                style={{ borderColor: 'var(--border)' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!newDeckName.trim()) return;
                  const fullName = deckDialogParent
                    ? `${deckDialogParent}::${newDeckName.trim()}`
                    : newDeckName.trim();
                  await upsertLocalDeck({ name: fullName, icon: newDeckIcon.trim() });
                  setDeckDialogParent(null);
                  await refreshFromLocal();
                }}
                className="onigiri-btn-primary px-4 py-1.5 rounded-xl text-xs cursor-pointer"
              >
                Criar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Deck Modal */}
      {renameDeckTarget !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!renamingDeck) setRenameDeckTarget(null);
          }}
        >
          <div
            className="oni-modal-card w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="px-5 py-4 border-b flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={{ background: 'var(--accent)', color: '#fff' }}
                >
                  <Pencil className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-base truncate">Renomear Baralho</h3>
                  <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                    {renameDeckTarget.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={renamingDeck}
                onClick={() => setRenameDeckTarget(null)}
                className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer disabled:opacity-50"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const clean = renameDeckInput.trim().replace(/^:+|:+$/g, '');
                if (!clean) {
                  setRenameDeckError('Digite um nome válido para o baralho.');
                  return;
                }
                if (clean.startsWith(`${renameDeckTarget.name}::`)) {
                  setRenameDeckError('Não é possível mover um baralho para dentro dele mesmo.');
                  return;
                }
                if (clean === renameDeckTarget.name) {
                  setRenameDeckTarget(null);
                  return;
                }
                setRenamingDeck(true);
                setRenameDeckError(null);
                try {
                  await renameDeckCascadeLocal(renameDeckTarget.id, clean);
                  setRenameDeckTarget(null);
                  await refreshFromLocal();
                  if (getAuthToken()) void handleSync(false);
                } catch (err) {
                  setRenameDeckError(
                    err instanceof Error ? err.message : 'Erro ao renomear o baralho.'
                  );
                } finally {
                  setRenamingDeck(false);
                }
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider mb-1.5 opacity-70">
                  Novo caminho / nome do baralho
                </label>
                <input
                  type="text"
                  autoFocus
                  value={renameDeckInput}
                  onChange={(e) => {
                    setRenameDeckInput(e.target.value);
                    if (renameDeckError) setRenameDeckError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && !renamingDeck) {
                      setRenameDeckTarget(null);
                    }
                  }}
                  placeholder="Ex: Curso::Módulo 01::Aula 01"
                  className="oni-input w-full px-3 py-2.5 text-sm"
                />
                <p className="text-[11px] mt-1.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Use <code>::</code> para organizar em sub-baralhos. Todos os sub-baralhos filhos são atualizados juntos.
                </p>
              </div>

              {renameDeckError && (
                <div className="px-3.5 py-2.5 rounded-xl text-xs bg-red-500/10 text-red-400 border border-red-500/20">
                  {renameDeckError}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={renamingDeck}
                  onClick={() => setRenameDeckTarget(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] cursor-pointer disabled:opacity-50"
                  style={{ borderColor: 'var(--border)' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={renamingDeck || !renameDeckInput.trim()}
                  className="onigiri-btn-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {renamingDeck ? 'Salvando...' : 'Salvar Nome'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <CardEditorModal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        decks={decks}
        notetypes={notetypes}
        notes={notes}
        initialDeckId={editorInitialDeckId}
        editingNote={editingNote}
        onOpenManageNotetypes={() => setNotetypeMgrOpen(true)}
        onSave={async (payload) => {
          await saveLocalNote(payload);
          await refreshFromLocal();
          if (getAuthToken()) void handleSync(false);
        }}
      />

      <DeckOptionsModal
        isOpen={deckOptionsTarget !== undefined}
        onClose={() => setDeckOptionsTarget(undefined)}
        deck={deckOptionsTarget || null}
        decks={decks}
        cards={cards}
        revlogs={revlogs}
        deckConfigs={deckConfigs}
        onSavePreset={async (preset, assignDeckId) => {
          await upsertLocalDeckConfig(preset);
          if (assignDeckId) {
            const d = decks.find((x) => x.id === assignDeckId);
            if (d) await upsertLocalDeck({ ...d, presetId: preset.id });
          }
          await refreshFromLocal();
        }}
        onDeletePreset={async (presetId) => {
          await deleteLocalDeckConfig(presetId);
          await refreshFromLocal();
        }}
        onApplyToSubdecks={async (rootDeckName, presetId) => {
          await applyPresetToSubdecksLocal(rootDeckName, presetId);
          await refreshFromLocal();
        }}
        onSaveDeckOverrides={async (updatedDeck) => {
          await upsertLocalDeck(updatedDeck);
          await refreshFromLocal();
        }}
      />

      <CustomStudyModal
        isOpen={customStudyTarget !== undefined}
        onClose={() => setCustomStudyTarget(undefined)}
        sourceDeck={customStudyTarget || null}
        notes={notes}
        onIncreaseTodayLimits={async (deck, extraNew, extraRev) => {
          const todayStr = getStudyDayDateString(
            Date.now(),
            settings.gamification.dayRolloverHour ?? 4
          );
          await upsertLocalDeck({
            ...deck,
            todayNewLimitOverride:
              extraNew > 0
                ? { date: todayStr, limit: (deck.newLimitPerDay || 25) + extraNew }
                : deck.todayNewLimitOverride,
            todayReviewLimitOverride:
              extraRev > 0
                ? { date: todayStr, limit: (deck.reviewLimitPerDay || 200) + extraRev }
                : deck.todayReviewLimitOverride,
          });
          await refreshFromLocal();
        }}
        onCreateOrRebuildFilteredDeck={async (params) => {
          const created = await createOrRebuildFilteredDeckLocal(params);
          await refreshFromLocal();
          return created;
        }}
        onStartStudy={(id) => setStudyDeckId(id)}
      />

      <NotetypeManagerModal
        isOpen={notetypeMgrOpen}
        onClose={() => setNotetypeMgrOpen(false)}
        notetypes={notetypes}
        onSaveNotetype={async (nt) => {
          await upsertLocalNotetype(nt);
          await refreshFromLocal();
        }}
        onDeleteNotetype={async (id) => {
          await deleteLocalNotetype(id);
          await refreshFromLocal();
        }}
        onCleanupEmptyCards={async () => {
          const cnt = await cleanupEmptyCardsLocal();
          await refreshFromLocal();
          return cnt;
        }}
      />

      <CardInfoModal
        card={cardInfoTarget}
        onClose={() => setCardInfoTarget(null)}
        notes={notes}
        decks={decks}
        notetypes={notetypes}
        revlogs={revlogs}
      />

      <CommandPaletteModal
        isOpen={cmdPaletteOpen}
        onClose={() => setCmdPaletteOpen(false)}
        decks={decks}
        onStartStudy={(id) => setStudyDeckId(id ?? null)}
        onSelectDeckOverview={(id) => {
          setActiveTab('dashboard');
          setSelectedDeckId(id);
        }}
        onOpenDeckOptions={(d) => setDeckOptionsTarget(d)}
        onOpenAddCard={() => {
          setEditingNote(null);
          setEditorOpen(true);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenStats={() => setActiveTab('stats')}
        onOpenBrowser={() => setActiveTab('browser')}
        onOpenPrepStation={() => setActiveTab('prep')}
        onOpenGames={() => setActiveTab('games')}
      />

      <ApkgModal
        isOpen={apkgOpen}
        onClose={() => setApkgOpen(false)}
        decks={decks}
        notetypes={notetypes}
        pendingDesktopFile={pendingDesktopApkgFile}
        onClearPendingDesktopFile={() => setPendingDesktopApkgFile(null)}
        onBeforeImport={async () => {
          if (getAuthToken()) await handleSync(false);
        }}
        onImportComplete={async () => {
          await handleSync(true);
        }}
        onRequireAuth={() => {
          setApkgOpen(false);
          setAuthOpen(true);
        }}
      />

      <Suspense fallback={null}>
        {settingsOpen && (
          <SettingsModal
            isOpen={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            settings={settings}
            decks={decks}
            notes={notes}
            isAuthenticated={isAuthenticated}
            username={username}
            onLogout={() => void handleLogout()}
            onSave={async (next) => {
              const saved = await saveLocalSettings(next);
              setSettings(saved);
            }}
            onUpdateDeckIcon={async (deck, icon) => {
              await upsertLocalDeck({ ...deck, icon });
              await refreshFromLocal();
            }}
            onTriggerFullSync={() => void handleSync(true)}
            onBeforeAnkiWebPull={async () => {
              if (getAuthToken()) await handleSync(false);
            }}
          />
        )}
      </Suspense>

      <AuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        onConnected={async (loggedInUser) => {
          setIsAuthenticated(true);
          setUsername(loggedInUser);
          await handleSync(true);
        }}
        onDisconnected={() => void handleLogout({ skipConfirm: true })}
      />

      <DeckIconPickerModal
        deck={iconPickerDeck}
        onClose={() => setIconPickerDeck(null)}
        onSaveIcon={async (deck, icon) => {
          await upsertLocalDeck({ ...deck, icon });
          await refreshFromLocal();
        }}
      />

      <ShareDeckModal
        open={Boolean(shareDeckTarget)}
        deck={shareDeckTarget}
        allDecks={decks}
        isAuthenticated={isAuthenticated}
        onSyncBeforeShare={async () => {
          if (getAuthToken()) await handleSync(false);
        }}
        onOpenAuth={() => {
          setShareDeckTarget(null);
          setAuthOpen(true);
        }}
        onClose={() => setShareDeckTarget(null)}
      />

      {pendingDeleteDeck && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setPendingDeleteDeck(null)}
        >
          <div
            className="oni-modal-card w-full max-w-md p-5 sm:p-6 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-rose-400">Excluir baralho?</h3>
              <button
                type="button"
                onClick={() => setPendingDeleteDeck(null)}
                className="p-1.5 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="opacity-85 leading-relaxed">
              Tem certeza que deseja excluir o baralho <b>{pendingDeleteDeck.name}</b> e todos os
              seus subbaralhos e cartões? Esta ação será sincronizada com o servidor.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingDeleteDeck(null)}
                className="px-4 py-2 rounded-xl border cursor-pointer"
                style={{ borderColor: 'var(--border)' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = pendingDeleteDeck;
                  setPendingDeleteDeck(null);
                  if (selectedDeckId === target.id) setSelectedDeckId(null);
                  await deleteLocalDeck(target.id);
                  await refreshFromLocal();
                  if (getAuthToken()) void handleSync(false);
                }}
                className="px-4 py-2 rounded-xl bg-rose-500 text-white font-semibold hover:bg-rose-600 cursor-pointer"
              >
                Excluir baralho
              </button>
            </div>
          </div>
        </div>
      )}

      <SharedDeckImportModal
        open={Boolean(incomingShareCode)}
        share={incomingSharePreview}
        loadingPreview={incomingShareLoading}
        previewError={incomingShareError}
        onSyncAfterImport={async () => {
          await handleSync(true);
        }}
        onOpenDeck={(deckId) => {
          setActiveTab('dashboard');
          setSelectedDeckId(deckId);
        }}
        onStartStudy={(deckId) => {
          setVirtualStudyCardIds(null);
          setStudyDeckId(deckId);
        }}
        onClose={() => {
          setIncomingShareCode(null);
          setIncomingSharePreview(null);
          setIncomingShareError(null);
          if (
            typeof window !== 'undefined' &&
            (window.location.pathname.startsWith('/share/') ||
              new URLSearchParams(window.location.search).has('share'))
          ) {
            window.history.replaceState({}, '', '/');
          }
        }}
      />
      </div>
    </PomodoroProvider>
  );
};
