import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildAnkiStudyQueue,
  createDefaultDeckConfig,
  createDefaultMobileSettings,
  createDefaultUserSettings,
  filterCardsByAnkiQuery,
  getStudyDayDateString,
  resolveDeckConfig,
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
import type { ActiveTab } from './components/Sidebar.js';
const Sidebar = lazy(() =>
  import('./components/Sidebar.js').then((m) => ({ default: m.Sidebar }))
);
const BentoDashboard = lazy(() =>
  import('./components/BentoDashboard.js').then((m) => ({ default: m.BentoDashboard }))
);
import {
  GlobalPomodoroIsland,
  PomodoroMobileTopBar,
  PomodoroProvider,
} from './components/GlobalPomodoroIsland.js';
import { AuthModal } from './components/AuthModal.js';
import {
  CreateDeckModal,
  DeleteDeckConfirmModal,
  RenameDeckModal,
} from './components/DeckModals.js';
import { WebAuthGate } from './components/WebAuthGate.js';

// Code-split study reviewers, secondary views, and heavy modals so initial mobile JS load stays fast
const ReviewerScreen = lazy(() =>
  import('./components/ReviewerScreen.js').then((m) => ({ default: m.ReviewerScreen }))
);
const MobileReviewer = lazy(() =>
  import('./components/MobileReviewer.js').then((m) => ({ default: m.MobileReviewer }))
);
const MobileAppShell = lazy(() =>
  import('./mobile/MobileAppShell.js').then((m) => ({ default: m.MobileAppShell }))
);
const CardEditorModal = lazy(() =>
  import('./components/CardEditorModal.js').then((m) => ({ default: m.CardEditorModal }))
);
const DeckOptionsModal = lazy(() =>
  import('./components/DeckOptionsModal.js').then((m) => ({ default: m.DeckOptionsModal }))
);
const CustomStudyModal = lazy(() =>
  import('./components/CustomStudyModal.js').then((m) => ({ default: m.CustomStudyModal }))
);
const NotetypeManagerModal = lazy(() =>
  import('./components/NotetypeManagerModal.js').then((m) => ({ default: m.NotetypeManagerModal }))
);
const CardInfoModal = lazy(() =>
  import('./components/CardInfoModal.js').then((m) => ({ default: m.CardInfoModal }))
);
const CommandPaletteModal = lazy(() =>
  import('./components/CommandPaletteModal.js').then((m) => ({ default: m.CommandPaletteModal }))
);
const ApkgModal = lazy(() =>
  import('./components/ApkgModal.js').then((m) => ({ default: m.ApkgModal }))
);
const DeckIconPickerModal = lazy(() =>
  import('./components/DeckIconPickerModal.js').then((m) => ({ default: m.DeckIconPickerModal }))
);
const ShareDeckModal = lazy(() =>
  import('./components/ShareDeckModal.js').then((m) => ({ default: m.ShareDeckModal }))
);
const SharedDeckImportModal = lazy(() =>
  import('./components/SharedDeckImportModal.js').then((m) => ({ default: m.SharedDeckImportModal }))
);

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
  ApiHttpError,
  getAuthToken,
  getSharedDeckPublicApi,
  getStoredUsername,
  isPublicWebDeployment,
  logoutAllDevicesApi,
  logoutApi,
  resolveMediaUrl,
} from './lib/apiClient.js';
import {
  confirmDesktopExit,
  consumeDesktopPendingOpenFiles,
  extractShareCodeFromUrlString,
  getAppPlatform,
  getNetworkStatus,
  hideNativeSplash,
  isTouchMobileViewport,
  listenDesktopEvent,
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
  const mobileBackHandlerRef = useRef<(() => boolean) | null>(null);
  const registerMobileBackHandler = useCallback((fn: (() => boolean) | null) => {
    mobileBackHandlerRef.current = fn;
  }, []);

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
        if (err instanceof ApiHttpError && err.status === 401) {
          await logoutApi().catch(() => undefined);
          await clearLocalSessionData().catch(() => undefined);
          setIsAuthenticated(false);
          setUsername('');
          setDecks([]);
          setCards([]);
          setNotes([]);
          setRevlogs([]);
          setHashiNotes([]);
          setDirtyCount(0);
          setUndoState(null);
          setSelectedDeckId(null);
          setStudyDeckId(undefined);
          setVirtualStudyCardIds(null);
          setForceClassicReviewer(false);
          setActiveTab('dashboard');
          setSettingsOpen(false);
          await refreshFromLocal().catch(() => undefined);
          if (!isPublicWebDeployment()) setAuthOpen(true);
          return;
        }
        console.warn('Sync offline ou temporariamente indisponível:', err);
      } finally {
        setIsSyncing(false);
      }
    },
    [refreshFromLocal]
  );

  const handleLogout = useCallback(
    async (opts?: { skipConfirm?: boolean; allDevices?: boolean }) => {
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
      if (opts?.allDevices) {
        await logoutAllDevicesApi().catch(() => undefined);
      } else {
        await logoutApi().catch(() => undefined);
      }
      await clearLocalSessionData();
      setIsAuthenticated(false);
      setUsername('');
      setDecks([]);
      setCards([]);
      setNotes([]);
      setRevlogs([]);
      setHashiNotes([]);
      setDirtyCount(0);
      setUndoState(null);
      setSelectedDeckId(null);
      setStudyDeckId(undefined);
      setVirtualStudyCardIds(null);
      setForceClassicReviewer(false);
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

  // Desktop (Electron) native settings sync, auto-sync on launch/close, tray & .apkg open args
  const desktopAutoSyncRanRef = useRef(false);
  const handleSyncRef = useRef(handleSync);
  handleSyncRef.current = handleSync;

  const openPendingDesktopApkgFiles = useCallback(async () => {
    const files = await consumeDesktopPendingOpenFiles();
    if (files.length === 0) return;
    const first = files[0];
    const copy = new Uint8Array(first.bytes.byteLength);
    copy.set(first.bytes);
    const fileObj = new File([copy.buffer], first.name, {
      type: 'application/octet-stream',
    });
    setPendingDesktopApkgFile(fileObj);
    setApkgOpen(true);
  }, []);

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
      void openPendingDesktopApkgFiles();
    }
  }, [loading, settings.desktopSettings?.autoSyncOnLaunch, handleSync, openPendingDesktopApkgFiles]);

  useEffect(() => {
    if (getAppPlatform() !== 'desktop') return;
    const unlistenBeforeClose = listenDesktopEvent('before-close', () => {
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
          await confirmDesktopExit();
        }
      })();
    });
    const unlistenQuickAdd = listenDesktopEvent('quick-add', () => {
      setEditingNote(null);
      setEditorOpen(true);
    });
    const unlistenSyncNow = listenDesktopEvent('sync-now', () => {
      void handleSyncRef.current(false);
    });
    const unlistenOpenFiles = listenDesktopEvent('open-files', () => {
      void openPendingDesktopApkgFiles();
    });
    return () => {
      unlistenBeforeClose();
      unlistenQuickAdd();
      unlistenSyncNow();
      unlistenOpenFiles();
    };
  }, [openPendingDesktopApkgFiles]);

  const isDark = useMemo(() => {
    if (settings.themeMode === 'dark') return true;
    if (settings.themeMode === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
  }, [settings.themeMode]);

  const isImmersiveStudying =
    (studyDeckId !== undefined || virtualStudyCardIds !== null) &&
    isMobileViewport &&
    !forceClassicReviewer &&
    Boolean(settings.mobileSettings?.immersiveStudyMode);

  const themeVarsKey = useMemo(
    () =>
      JSON.stringify({
        language: settings.language,
        themeName: settings.themeName,
        customThemes: settings.customThemes,
        surfaceBlur: settings.surfaceBlur,
        surfaceOpacity: settings.surfaceOpacity,
        borderRadius: settings.borderRadius,
        wallpaperLight: settings.wallpaperLight,
        wallpaperDark: settings.wallpaperDark,
        typography: settings.typography,
        menuStyle: settings.menuStyle,
        sidebarStyle: settings.sidebarStyle,
      }),
    [
      settings.language,
      settings.themeName,
      settings.customThemes,
      settings.surfaceBlur,
      settings.surfaceOpacity,
      settings.borderRadius,
      settings.wallpaperLight,
      settings.wallpaperDark,
      settings.typography,
      settings.menuStyle,
      settings.sidebarStyle,
    ]
  );

  useEffect(() => {
    const vars = resolveThemeCssVariables(settings, isDark);
    const root = document.documentElement;
    root.lang = settings.language || 'pt-BR';
    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value);
    }
    const bgHex = vars['--bg'] || (isDark ? '#171822' : '#f4f6fb');
    void syncNativeStatusBar(bgHex, isDark, isImmersiveStudying);
  }, [themeVarsKey, isDark, isImmersiveStudying]);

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
      if (isDownloadsPage) {
        setIsDownloadsPage(false);
        if (typeof window !== 'undefined' && /^\/downloads/i.test(window.location.pathname)) {
          window.history.replaceState({}, '', '/');
        }
        return true;
      }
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
        setUndoState(null);
        setForceClassicReviewer(false);
        void refreshFromLocal();
        if (getAuthToken()) void handleSync(false);
        return true;
      }
      if (isMobileViewport && !settings.mobileSettings?.preferDesktopLayout && mobileBackHandlerRef.current?.()) {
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
        revlogs,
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
          sorted.sort((a, b) => (a.createdAt ?? a.updatedAt) - (b.createdAt ?? b.updatedAt));
          break;
        case 'oldest':
        default:
          sorted.sort((a, b) => (a.lastReview || 0) - (b.lastReview || 0));
          break;
      }

      const pickedIds = sorted.slice(0, Math.max(1, config.limit || 100)).map((c) => c.id);
      setUndoState(null);
      setStudyDeckId(undefined);
      setVirtualStudyCardIds(pickedIds);
    },
    [cards, notes, decks, notetypes, revlogs]
  );

  // Official Anki v3 Study Queue (overdue learning -> due/new -> lookahead learning fallback!)
  const studyQueueState = useMemo(() => {
    if (virtualStudyCardIds !== null) {
      const cardById = new Map(cards.map((c) => [c.id, c]));
      // Preserve caller-picked sort order from launchVirtualStudySession
      const scopedCards = virtualStudyCardIds
        .map((id) => cardById.get(id))
        .filter((c): c is Card => Boolean(c));
      return buildAnkiStudyQueue({
        cards: scopedCards,
        notes,
        decks,
        deckConfigs,
        revlogs,
        targetDeckId: null,
        rolloverHour: settings.gamification.dayRolloverHour ?? 4,
        virtualSession: true,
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
  const useDedicatedMobileShell = isMobileViewport && !settings.mobileSettings?.preferDesktopLayout;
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
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center p-8 text-xs opacity-65">
                Carregando revisor...
              </div>
            }
          >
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
                  setUndoState(null);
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
                  setUndoState(null);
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
          </Suspense>
        </div>
      ) : useDedicatedMobileShell ? (
        <Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center p-8 text-xs opacity-65">
              Carregando modo mobile...
            </div>
          }
        >
          <MobileAppShell
            decks={decks}
            cards={cards}
            notes={notes}
            notetypes={notetypes}
            revlogs={revlogs}
            deckConfigs={deckConfigs}
            hashiNotes={hashiNotes}
            settings={settings}
            stats={stats}
            isDark={isDark}
            isSyncing={isSyncing}
            isAuthenticated={isAuthenticated}
            username={username}
            dirtyCount={dirtyCount}
            onStartStudy={(deckId) => {
              setVirtualStudyCardIds(null);
              setStudyDeckId(deckId ?? null);
            }}
            onLaunchVirtualStudy={(name, config) => launchVirtualStudySession(name, config)}
            onUpdateSettings={async (next) => {
              const saved = await saveLocalSettings(next);
              setSettings(saved);
            }}
            onTriggerSync={() => void handleSync(false)}
            onOpenAuth={() => setAuthOpen(true)}
            onLogout={() => void handleLogout()}
            onOpenFullSettings={() => setSettingsOpen(true)}
            onOpenDownloads={() => setIsDownloadsPage(true)}
            onOpenCreateDeck={() => {
              setDeckDialogParent('');
              setNewDeckName('');
              setNewDeckIcon('');
            }}
            onOpenCreateSubdeck={(parentName) => {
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
            onToggleFavoriteDeck={async (deck) => {
              await upsertLocalDeck({ ...deck, favorite: !deck.favorite });
              await refreshFromLocal();
            }}
            onOpenDeckOptions={(deck) => setDeckOptionsTarget(deck)}
            onOpenIconPicker={(deck) => setIconPickerDeck(deck)}
            onOpenShareDeck={(deck) => setShareDeckTarget(deck)}
            onOpenCustomStudy={(deck) => setCustomStudyTarget(deck)}
            onUnburyDeck={async (deckId) => {
              await unburyDeckCardsLocal(deckId);
              await refreshFromLocal();
            }}
            onDeleteDeck={(deck) => setPendingDeleteDeck(deck)}
            onOpenApkgModal={() => setApkgOpen(true)}
            onOpenFullEditor={(deckId, note) => {
              setEditingNote(note ?? null);
              setEditorInitialDeckId(deckId);
              setEditorOpen(true);
            }}
            onSaveQuickNote={async (payload) => {
              await saveLocalNote(payload);
              await refreshFromLocal();
              if (getAuthToken()) void handleSync(false);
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
            onDeleteHashiNote={async (item, permanent = false) => {
              if (permanent) {
                await upsertLocalHashiNote({ ...item, deleted: true });
              } else {
                await upsertLocalHashiNote({ ...item, trashedAt: Date.now() });
              }
              await refreshFromLocal();
            }}
            onRegisterBackHandler={registerMobileBackHandler}
          />
        </Suspense>
      ) : (
        <>
          <Suspense
            fallback={
              <div
                className="hidden md:block shrink-0 h-[100dvh] border-r"
                style={{
                  width: settings.sidebarCollapsed ? 68 : 260,
                  background: 'var(--sidebar-glass)',
                  borderColor: 'var(--border-glass)',
                }}
              />
            }
          >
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
          </Suspense>

          <main className="flex-1 min-w-0 h-[100dvh] overflow-y-auto pb-20 md:pb-0">
            {isMobileViewport && settings.mobileSettings?.preferDesktopLayout && (
              <div
                className="px-3 py-1.5 border-b flex items-center justify-between gap-2 text-xs"
                style={{
                  background: 'var(--sidebar-glass)',
                  borderColor: 'var(--border-glass)',
                }}
              >
                <span className="opacity-75 truncate">Visualização Desktop ativa</span>
                <button
                  type="button"
                  onClick={() => {
                    const baseMobile = {
                      ...createDefaultMobileSettings(),
                      ...(settings.mobileSettings || {}),
                    };
                    void saveLocalSettings({
                      ...settings,
                      mobileSettings: { ...baseMobile, preferDesktopLayout: false },
                    }).then(setSettings);
                  }}
                  className="px-2.5 py-1 rounded-full font-bold shrink-0 cursor-pointer"
                  style={{ background: 'var(--accent-color)', color: 'var(--accent-fg)' }}
                >
                  Voltar ao App Mobile
                </button>
              </div>
            )}
            {isMobileViewport && <PomodoroMobileTopBar />}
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
                onStartStudy={(deckId) => {
                  setUndoState(null);
                  setVirtualStudyCardIds(null);
                  setStudyDeckId(deckId ?? null);
                }}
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
                onDeleteDeck={(deck) => {
                  setPendingDeleteDeck(deck);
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

      <CreateDeckModal
        parentDeckName={deckDialogParent}
        newDeckName={newDeckName}
        newDeckIcon={newDeckIcon}
        onChangeName={setNewDeckName}
        onChangeIcon={setNewDeckIcon}
        onClose={() => setDeckDialogParent(null)}
        onSubmit={async () => {
          if (!newDeckName.trim()) return;
          const fullName = deckDialogParent
            ? `${deckDialogParent}::${newDeckName.trim()}`
            : newDeckName.trim();
          await upsertLocalDeck({ name: fullName, icon: newDeckIcon.trim() });
          setDeckDialogParent(null);
          await refreshFromLocal();
        }}
      />

      <RenameDeckModal
        target={renameDeckTarget}
        value={renameDeckInput}
        error={renameDeckError}
        busy={renamingDeck}
        onChangeValue={(next) => {
          setRenameDeckInput(next);
          if (renameDeckError) setRenameDeckError(null);
        }}
        onClose={() => setRenameDeckTarget(null)}
        onSubmit={async () => {
          if (!renameDeckTarget) return;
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
      />

      <Suspense fallback={null}>
        {editorOpen && (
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
        )}

        {deckOptionsTarget !== undefined && (
          <DeckOptionsModal
            isOpen={deckOptionsTarget !== undefined}
            onClose={() => setDeckOptionsTarget(undefined)}
            deck={deckOptionsTarget || null}
            decks={decks}
            cards={cards}
            revlogs={revlogs}
            deckConfigs={deckConfigs}
            rolloverHour={settings.gamification.dayRolloverHour ?? 4}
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
        )}

        {customStudyTarget !== undefined && (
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
              const resolved = resolveDeckConfig(deck, deckConfigs);
              const baseNew =
                deck.todayNewLimitOverride?.date === todayStr
                  ? deck.todayNewLimitOverride.limit
                  : resolved.newPerDay;
              const baseRev =
                deck.todayReviewLimitOverride?.date === todayStr
                  ? deck.todayReviewLimitOverride.limit
                  : resolved.reviewsPerDay;
              await upsertLocalDeck({
                ...deck,
                todayNewLimitOverride:
                  extraNew > 0
                    ? { date: todayStr, limit: baseNew + extraNew }
                    : deck.todayNewLimitOverride,
                todayReviewLimitOverride:
                  extraRev > 0
                    ? { date: todayStr, limit: baseRev + extraRev }
                    : deck.todayReviewLimitOverride,
              });
              await refreshFromLocal();
            }}
            onCreateOrRebuildFilteredDeck={async (params) => {
              const created = await createOrRebuildFilteredDeckLocal(params);
              await refreshFromLocal();
              return created;
            }}
            onStartStudy={(id) => {
              setUndoState(null);
              setVirtualStudyCardIds(null);
              setStudyDeckId(id);
            }}
          />
        )}

        {notetypeMgrOpen && (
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
        )}

        {cardInfoTarget !== null && (
          <CardInfoModal
            card={cardInfoTarget}
            onClose={() => setCardInfoTarget(null)}
            notes={notes}
            decks={decks}
            notetypes={notetypes}
            revlogs={revlogs}
          />
        )}

        {cmdPaletteOpen && (
          <CommandPaletteModal
            isOpen={cmdPaletteOpen}
            onClose={() => setCmdPaletteOpen(false)}
            decks={decks}
            onStartStudy={(id) => {
              setUndoState(null);
              setVirtualStudyCardIds(null);
              setStudyDeckId(id ?? null);
            }}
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
        )}

        {apkgOpen && (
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
        )}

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

        {iconPickerDeck !== null && (
          <DeckIconPickerModal
            deck={iconPickerDeck}
            onClose={() => setIconPickerDeck(null)}
            onSaveIcon={async (deck, icon) => {
              await upsertLocalDeck({ ...deck, icon });
              await refreshFromLocal();
            }}
          />
        )}

        {Boolean(shareDeckTarget) && (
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
        )}

        {Boolean(incomingShareCode) && (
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
        onLogoutAllDevices={() => handleLogout({ skipConfirm: true, allDevices: true })}
      />

      <DeleteDeckConfirmModal
        deck={pendingDeleteDeck}
        onClose={() => setPendingDeleteDeck(null)}
        onConfirmDelete={async (target) => {
          setPendingDeleteDeck(null);
          if (selectedDeckId === target.id) setSelectedDeckId(null);
          await deleteLocalDeck(target.id);
          await refreshFromLocal();
          if (getAuthToken()) void handleSync(false);
        }}
      />
      </div>
    </PomodoroProvider>
  );
};
