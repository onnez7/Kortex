import type React from 'react';
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BarChart2, Compass, Home, Plus, RefreshCw, User } from 'lucide-react';
import {
  buildDeckTree,
  createDefaultMobileSettings,
  type Card,
  type Deck,
  type DeckConfig,
  type DeckTreeNode,
  type FilteredDeckConfig,
  type HashiNote,
  type Note,
  type Notetype,
  type ReviewLogEntry,
  type StudyDashboardStats,
  type UserSettings,
} from '@kortex/shared';
import type { batchBrowserCardsActionLocal } from '../lib/offlineStore.js';
import { triggerHaptic } from '../lib/nativeBridge.js';
import { PomodoroMobileTopBar } from '../components/GlobalPomodoroIsland.js';
import { MobileDeckActionSheet } from './MobileDeckActionSheet.js';
import { MobileExploreTab, type MobileSubViewId } from './MobileExploreTab.js';
import { MobileHomeTab } from './MobileHomeTab.js';
import { MobileProfileTab } from './MobileProfileTab.js';
import { MobileQuickAddSheet } from './MobileQuickAddSheet.js';
import { MobileStatsTab } from './MobileStatsTab.js';

const CardBrowserView = lazy(() =>
  import('../components/CardBrowserView.js').then((m) => ({ default: m.CardBrowserView }))
);
const StatsPageView = lazy(() =>
  import('../components/StatsPageView.js').then((m) => ({ default: m.StatsPageView }))
);
const PrepStationView = lazy(() =>
  import('../components/PrepStationView.js').then((m) => ({ default: m.PrepStationView }))
);
const HashiNotesView = lazy(() =>
  import('../components/HashiNotesView.js').then((m) => ({ default: m.HashiNotesView }))
);
const GamesHubView = lazy(() =>
  import('../components/GamesHubView.js').then((m) => ({ default: m.GamesHubView }))
);
const SocialProfileView = lazy(() =>
  import('../components/SocialProfileView.js').then((m) => ({ default: m.SocialProfileView }))
);

type MobileTabId = 'home' | 'explore' | 'stats' | 'profile';

interface MobileAppShellProps {
  decks: Deck[];
  cards: Card[];
  notes: Note[];
  notetypes: Notetype[];
  revlogs: ReviewLogEntry[];
  deckConfigs: DeckConfig[];
  hashiNotes: HashiNote[];
  settings: UserSettings;
  stats: StudyDashboardStats;
  isDark: boolean;
  isSyncing: boolean;
  isAuthenticated: boolean;
  username: string;
  dirtyCount: number;
  onStartStudy: (deckId?: string) => void;
  onLaunchVirtualStudy: (name: string, config: FilteredDeckConfig) => void;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
  onTriggerSync: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
  onOpenFullSettings: () => void;
  onOpenDownloads: () => void;
  onOpenCreateDeck: () => void;
  onOpenCreateSubdeck: (parentName: string) => void;
  onRenameDeck: (deck: Deck) => void;
  onReparentDeck: (draggedId: string, newParentName: string | null) => Promise<void>;
  onToggleFavoriteDeck: (deck: Deck) => Promise<void>;
  onOpenDeckOptions: (deck: Deck) => void;
  onOpenIconPicker: (deck: Deck) => void;
  onOpenShareDeck: (deck: Deck) => void;
  onOpenCustomStudy: (deck: Deck | null) => void;
  onUnburyDeck: (deckId: string) => Promise<void>;
  onDeleteDeck: (deck: Deck) => void;
  onOpenApkgModal: () => void;
  onOpenFullEditor: (deckId?: string, note?: Note | null) => void;
  onSaveQuickNote: (payload: {
    deckId: string;
    notetypeId: string;
    fields: string[];
    tags: string[];
  }) => Promise<void>;
  onDeleteNote: (noteId: string) => Promise<void>;
  onDeleteNotes: (noteIds: string[]) => Promise<void>;
  onOpenCardInfo: (card: Card) => void;
  onToggleSuspendCard: (card: Card) => Promise<void>;
  onResetCard: (card: Card) => Promise<void>;
  onBatchAction: (
    cardIds: string[],
    op: Parameters<typeof batchBrowserCardsActionLocal>[1]
  ) => Promise<void>;
  onSaveHashiNote: (item: Partial<HashiNote> & { title: string; content: string }) => Promise<void>;
  onDeleteHashiNote: (item: HashiNote, permanent?: boolean) => Promise<void>;
  onRegisterBackHandler?: (fn: (() => boolean) | null) => void;
}

const SUBVIEW_TITLES: Record<MobileSubViewId, string> = {
  browser: 'Navegador de Cartões',
  hashi: 'Notas Hashi',
  prep: 'Central de Provas',
  games: 'Jogos & Mascote',
  fullStats: 'Estatísticas Completas',
  social: 'Perfil Social & Amigos',
};

function findTreeNodeByDeckId(nodes: DeckTreeNode[], deckId: string): DeckTreeNode | null {
  for (const node of nodes) {
    if (node.deck.id === deckId) return node;
    if (node.children.length > 0) {
      const hit = findTreeNodeByDeckId(node.children, deckId);
      if (hit) return hit;
    }
  }
  return null;
}

export const MobileAppShell: React.FC<MobileAppShellProps> = (props) => {
  const [tab, setTab] = useState<MobileTabId>('home');
  const [subView, setSubView] = useState<MobileSubViewId | null>(null);
  const [sheetDeckId, setSheetDeckId] = useState<string | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddDeckId, setQuickAddDeckId] = useState<string | undefined>(undefined);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Pull-to-refresh gesture tracking
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pullStartYRef = useRef<number | null>(null);
  const pullStartXRef = useRef<number | null>(null);
  const [pullOffset, setPullOffset] = useState(0);

  const deckTree = useMemo(
    () =>
      buildDeckTree(props.decks, props.cards, Date.now(), {
        revlogs: props.revlogs,
        deckConfigs: props.deckConfigs,
        rolloverHour: props.settings.gamification.dayRolloverHour ?? 4,
      }),
    [
      props.decks,
      props.cards,
      props.revlogs,
      props.deckConfigs,
      props.settings.gamification.dayRolloverHour,
    ]
  );

  const sheetNode = useMemo(
    () => (sheetDeckId ? findTreeNodeByDeckId(deckTree, sheetDeckId) : null),
    [deckTree, sheetDeckId]
  );

  const hapticsIntensity =
    props.settings.mobileSettings?.hapticsIntensity ??
    createDefaultMobileSettings().hapticsIntensity;

  const showToast = (msg: string) => {
    setToastMsg(msg);
  };

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 2600);
    return () => clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [tab]);

  useEffect(() => {
    props.onRegisterBackHandler?.(() => {
      if (quickAddOpen) {
        setQuickAddOpen(false);
        return true;
      }
      if (sheetDeckId) {
        setSheetDeckId(null);
        return true;
      }
      if (subView) {
        setSubView(null);
        return true;
      }
      if (tab !== 'home') {
        setTab('home');
        return true;
      }
      return false;
    });
    return () => {
      props.onRegisterBackHandler?.(null);
    };
  }, [props.onRegisterBackHandler, quickAddOpen, sheetDeckId, subView, tab]);

  const resetPullGesture = () => {
    pullStartYRef.current = null;
    pullStartXRef.current = null;
    setPullOffset(0);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (subView || props.isSyncing) return;
    const el = scrollRef.current;
    if (el && el.scrollTop <= 0 && e.touches.length === 1) {
      pullStartYRef.current = e.touches[0].clientY;
      pullStartXRef.current = e.touches[0].clientX;
    } else {
      pullStartYRef.current = null;
      pullStartXRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (
      pullStartYRef.current === null ||
      pullStartXRef.current === null ||
      e.touches.length !== 1
    ) {
      return;
    }
    const dy = e.touches[0].clientY - pullStartYRef.current;
    const dx = Math.abs(e.touches[0].clientX - pullStartXRef.current);
    if (dx > 24 && dy < dx * 1.5) {
      resetPullGesture();
      return;
    }
    if (dy > 12 && dy > dx * 1.5 && (scrollRef.current?.scrollTop ?? 0) <= 0) {
      setPullOffset(Math.min(84, dy * 0.55));
    } else if (dy <= 0) {
      setPullOffset(0);
    }
  };

  const handleTouchEnd = () => {
    if (pullOffset >= 62 && !props.isSyncing) {
      void triggerHaptic('medium', hapticsIntensity);
      if (props.isAuthenticated) {
        props.onTriggerSync();
        showToast('Sincronizando coleção...');
      } else {
        showToast('Modo offline ativo');
      }
    }
    resetPullGesture();
  };

  const toggleThemeMode = () => {
    const nextMode = props.isDark ? 'light' : 'dark';
    void props.onUpdateSettings({ ...props.settings, themeMode: nextMode });
  };

  const openQuickAdd = (deckId?: string) => {
    void triggerHaptic('light', hapticsIntensity);
    setQuickAddDeckId(deckId);
    setQuickAddOpen(true);
  };

  return (
    <div className="kortex-mobile-shell flex-1 min-w-0 h-[100dvh] flex flex-col relative overflow-hidden">
      <PomodoroMobileTopBar hasTopSafeArea />

      {/* Subview Mode OR Main Tab Scroll Container */}
      {subView ? (
        <div className="flex-1 min-h-0 flex flex-col">
          <div
            className="kortex-mobile-safe-top px-3 pb-2.5 border-b flex items-center gap-2.5 shrink-0"
            style={{
              background: 'var(--sidebar-glass)',
              borderColor: 'var(--border-glass)',
              backdropFilter: 'blur(var(--surface-blur))',
              WebkitBackdropFilter: 'blur(var(--surface-blur))',
            }}
          >
            <button
              type="button"
              onClick={() => setSubView(null)}
              className="px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              style={{
                background: 'var(--surface-glass)',
                borderColor: 'var(--border-glass)',
              }}
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar</span>
            </button>
            <h2 className="text-sm font-bold truncate">{SUBVIEW_TITLES[subView]}</h2>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto">
            <Suspense
              fallback={
                <div className="p-8 text-center text-xs opacity-65">Carregando módulo...</div>
              }
            >
              {subView === 'browser' && (
                <CardBrowserView
                  mode="browser"
                  language={props.settings.language}
                  initialQuery=""
                  iconStyle={props.settings.iconStyle || 'minimal'}
                  decks={props.decks}
                  notetypes={props.notetypes}
                  notes={props.notes}
                  cards={props.cards}
                  revlogs={props.revlogs}
                  hashiNotes={props.hashiNotes}
                  onCloseBrowser={() => setSubView(null)}
                  onOpenAddCard={(deckId) => openQuickAdd(deckId)}
                  onRenameDeck={props.onRenameDeck}
                  onCreateSubdeck={props.onOpenCreateSubdeck}
                  onReparentDeck={props.onReparentDeck}
                  onOpenDeckOptions={props.onOpenDeckOptions}
                  onOpenShareDeck={props.onOpenShareDeck}
                  onDeleteDeck={props.onDeleteDeck}
                  onEditNote={(note) => {
                    const card = props.cards.find((c) => !c.deleted && c.noteId === note.id);
                    props.onOpenFullEditor(card?.deckId, note);
                  }}
                  onDeleteNote={props.onDeleteNote}
                  onDeleteNotes={props.onDeleteNotes}
                  onOpenCardInfo={props.onOpenCardInfo}
                  onToggleSuspendCard={props.onToggleSuspendCard}
                  onResetCard={props.onResetCard}
                  onBatchAction={props.onBatchAction}
                  onSaveHashiNote={props.onSaveHashiNote}
                  onDeleteHashiNote={props.onDeleteHashiNote}
                />
              )}

              {subView === 'fullStats' && (
                <StatsPageView
                  cards={props.cards}
                  notes={props.notes}
                  decks={props.decks}
                  revlogs={props.revlogs}
                  heatmap={props.stats.heatmap}
                  currentStreak={props.stats.currentStreakDays}
                  longestStreak={props.stats.longestStreakDays}
                />
              )}

              {subView === 'prep' && (
                <PrepStationView
                  decks={props.decks}
                  cards={props.cards}
                  settings={props.settings}
                  onUpdateSettings={props.onUpdateSettings}
                  onLaunchPlanStudy={async (name, config) => {
                    props.onLaunchVirtualStudy(name, config);
                  }}
                />
              )}

              {subView === 'hashi' && (
                <HashiNotesView
                  decks={props.decks}
                  hashiNotes={props.hashiNotes}
                  settings={props.settings}
                  onSaveHashiNote={props.onSaveHashiNote}
                  onDeleteHashiNote={props.onDeleteHashiNote}
                  onUpdateSettings={props.onUpdateSettings}
                />
              )}

              {subView === 'games' && (
                <GamesHubView
                  settings={props.settings}
                  stats={props.stats}
                  onUpdateSettings={props.onUpdateSettings}
                />
              )}

              {subView === 'social' && (
                <SocialProfileView
                  settings={props.settings}
                  localStats={props.stats}
                  isAuthenticated={props.isAuthenticated}
                  onOpenAuthModal={props.onOpenAuth}
                  onUpdateSettings={props.onUpdateSettings}
                />
              )}
            </Suspense>
          </div>
        </div>
      ) : (
        <>
          <div
            ref={scrollRef}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={resetPullGesture}
            className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain pb-24"
          >
            {pullOffset > 10 && (
              <div
                className="flex items-center justify-center overflow-hidden transition-all"
                style={{ height: `${Math.round(pullOffset)}px` }}
              >
                <div
                  className="px-3 py-1 rounded-full border text-[11px] font-bold flex items-center gap-1.5"
                  style={{
                    background: 'var(--modal-glass)',
                    borderColor: 'var(--border-glass)',
                    color: 'var(--accent-color)',
                  }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${pullOffset >= 62 ? 'animate-spin' : ''}`} />
                  <span>
                    {pullOffset >= 62 ? 'Solte para sincronizar' : 'Puxe para sincronizar'}
                  </span>
                </div>
              </div>
            )}

            {tab === 'home' && (
              <MobileHomeTab
                decks={props.decks}
                cards={props.cards}
                revlogs={props.revlogs}
                deckConfigs={props.deckConfigs}
                settings={props.settings}
                stats={props.stats}
                isDark={props.isDark}
                isSyncing={props.isSyncing}
                isAuthenticated={props.isAuthenticated}
                dirtyCount={props.dirtyCount}
                onToggleThemeMode={toggleThemeMode}
                onTriggerSync={props.onTriggerSync}
                onOpenAuth={props.onOpenAuth}
                onStartStudy={props.onStartStudy}
                onOpenDeckSheet={(node) => setSheetDeckId(node.deck.id)}
                onOpenCustomStudy={props.onOpenCustomStudy}
                onOpenCreateDeck={props.onOpenCreateDeck}
                onOpenApkgModal={props.onOpenApkgModal}
              />
            )}

            {tab === 'explore' && (
              <MobileExploreTab
                decks={props.decks}
                cards={props.cards}
                notes={props.notes}
                hapticsIntensity={hapticsIntensity}
                onEditNote={(note, deckId) => props.onOpenFullEditor(deckId, note)}
                onOpenCardInfo={props.onOpenCardInfo}
                onOpenApkgModal={props.onOpenApkgModal}
                onOpenCreateDeck={props.onOpenCreateDeck}
                onOpenQuickAdd={() => openQuickAdd()}
                onOpenSubView={setSubView}
              />
            )}

            {tab === 'stats' && (
              <MobileStatsTab
                stats={props.stats}
                settings={props.settings}
                cards={props.cards}
                onOpenFullStats={() => setSubView('fullStats')}
                onOpenSocial={() => setSubView('social')}
              />
            )}

            {tab === 'profile' && (
              <MobileProfileTab
                settings={props.settings}
                notes={props.notes}
                isDark={props.isDark}
                isAuthenticated={props.isAuthenticated}
                username={props.username}
                isSyncing={props.isSyncing}
                dirtyCount={props.dirtyCount}
                onUpdateSettings={props.onUpdateSettings}
                onTriggerSync={props.onTriggerSync}
                onOpenAuth={props.onOpenAuth}
                onLogout={props.onLogout}
                onOpenFullSettings={props.onOpenFullSettings}
                onOpenSocial={() => setSubView('social')}
                onOpenDownloads={props.onOpenDownloads}
                onSwitchToDesktopLayout={async () => {
                  const baseMobile = {
                    ...createDefaultMobileSettings(),
                    ...(props.settings.mobileSettings || {}),
                  };
                  await props.onUpdateSettings({
                    ...props.settings,
                    mobileSettings: { ...baseMobile, preferDesktopLayout: true },
                  });
                }}
                onToast={showToast}
              />
            )}
          </div>

          {/* Fixed 1-Hand Bottom Tab Bar + Center Quick Add */}
          <nav
            aria-label="Navegação mobile"
            className="kortex-mobile-tabbar fixed bottom-0 inset-x-0 z-30 border-t px-2 pt-1.5 grid grid-cols-5 items-center"
            style={{
              background: 'var(--sidebar-glass)',
              borderColor: 'var(--border-glass)',
              backdropFilter: 'blur(var(--surface-blur))',
              WebkitBackdropFilter: 'blur(var(--surface-blur))',
            }}
          >
            <button
              type="button"
              aria-current={tab === 'home' ? 'page' : undefined}
              onClick={() => {
                void triggerHaptic('light', hapticsIntensity);
                setTab('home');
              }}
              className="py-1.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer"
              style={{ color: tab === 'home' ? 'var(--accent-color)' : 'var(--fg-subtle)' }}
            >
              <Home className="w-5 h-5" />
              <span className="text-[10.5px] font-bold">Hoje</span>
            </button>

            <button
              type="button"
              aria-current={tab === 'explore' ? 'page' : undefined}
              onClick={() => {
                void triggerHaptic('light', hapticsIntensity);
                setTab('explore');
              }}
              className="py-1.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer"
              style={{ color: tab === 'explore' ? 'var(--accent-color)' : 'var(--fg-subtle)' }}
            >
              <Compass className="w-5 h-5" />
              <span className="text-[10.5px] font-bold">Explorar</span>
            </button>

            <div className="flex justify-center">
              <button
                type="button"
                aria-label="Adicionar cartão rápido"
                onClick={() => openQuickAdd()}
                className="w-12 h-12 -mt-4 rounded-2xl shadow-xl flex items-center justify-center cursor-pointer active:scale-95 transition-transform border"
                style={{
                  background: 'var(--accent-color)',
                  color: 'var(--accent-fg)',
                  borderColor: 'var(--border-glass)',
                }}
              >
                <Plus className="w-6 h-6" />
              </button>
            </div>

            <button
              type="button"
              aria-current={tab === 'stats' ? 'page' : undefined}
              onClick={() => {
                void triggerHaptic('light', hapticsIntensity);
                setTab('stats');
              }}
              className="py-1.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer"
              style={{ color: tab === 'stats' ? 'var(--accent-color)' : 'var(--fg-subtle)' }}
            >
              <BarChart2 className="w-5 h-5" />
              <span className="text-[10.5px] font-bold">Progresso</span>
            </button>

            <button
              type="button"
              aria-current={tab === 'profile' ? 'page' : undefined}
              onClick={() => {
                void triggerHaptic('light', hapticsIntensity);
                setTab('profile');
              }}
              className="py-1.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer"
              style={{ color: tab === 'profile' ? 'var(--accent-color)' : 'var(--fg-subtle)' }}
            >
              <User className="w-5 h-5" />
              <span className="text-[10.5px] font-bold">Perfil</span>
            </button>
          </nav>
        </>
      )}

      {/* Deck Bottom Sheet */}
      <MobileDeckActionSheet
        key={sheetNode?.deck.id || 'none'}
        node={sheetNode}
        allDecks={props.decks}
        cards={props.cards}
        notes={props.notes}
        settings={props.settings}
        isAuthenticated={props.isAuthenticated}
        onClose={() => setSheetDeckId(null)}
        onStartStudy={(deckId) => props.onStartStudy(deckId)}
        onOpenQuickAdd={(deckId) => openQuickAdd(deckId)}
        onOpenCustomStudy={props.onOpenCustomStudy}
        onOpenDeckOptions={props.onOpenDeckOptions}
        onOpenShareDeck={props.onOpenShareDeck}
        onToggleFavorite={props.onToggleFavoriteDeck}
        onRenameDeck={props.onRenameDeck}
        onCreateSubdeck={props.onOpenCreateSubdeck}
        onOpenIconPicker={props.onOpenIconPicker}
        onUnburyDeck={props.onUnburyDeck}
        onDeleteDeck={props.onDeleteDeck}
        onToast={showToast}
      />

      {/* Quick Add Sheet */}
      <MobileQuickAddSheet
        isOpen={quickAddOpen}
        decks={props.decks}
        notetypes={props.notetypes}
        initialDeckId={quickAddDeckId}
        hapticsIntensity={hapticsIntensity}
        onClose={() => setQuickAddOpen(false)}
        onSaveNote={props.onSaveQuickNote}
        onOpenFullEditor={(deckId) => props.onOpenFullEditor(deckId, null)}
        onToast={showToast}
      />

      {/* Floating Toast */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(88px+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-2rem)] px-4 py-2 rounded-full border text-xs font-bold shadow-xl text-center"
          style={{
            background: 'var(--modal-glass)',
            borderColor: 'var(--border-glass)',
            color: 'var(--fg)',
          }}
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
};
