import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowUpZA,
  BarChart2,
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  CornerLeftUp,
  Download,
  Droplet,
  Edit3,
  FilePlus2,
  FileUp,
  Filter,
  Flame,
  FolderPlus,
  Gamepad2,
  Home,
  Inbox,
  LayoutGrid,
  List,
  MoreHorizontal,
  MoveHorizontal,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Sliders,
  Smile,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  buildDeckTree,
  colorWithAlpha,
  getLanguagePack,
  getSocialUiPack,
  type Card,
  type Deck,
  type DeckConfig,
  type DeckSortOrder,
  type DeckTreeNode,
  type FilteredDeckConfig,
  type Note,
  type ReviewLogEntry,
  type SidebarActionId,
  type StudyDashboardStats,
  type UserSettings,
} from '@kortex/shared';
import { downloadApkgExportApi, resolveMediaUrl } from '../lib/apiClient.js';
import {
  clampMenuPosition,
  computeDeckDropZone,
  TodoistDropLine,
  type DeckDropZone,
} from './DeckDragDropHelper.js';

export type ActiveTab = 'dashboard' | 'browser' | 'stats' | 'prep' | 'hashi' | 'games' | 'social';

interface SidebarProps {
  decks: Deck[];
  cards: Card[];
  notes: Note[];
  revlogs?: ReviewLogEntry[];
  deckConfigs?: DeckConfig[];
  settings: UserSettings;
  stats: StudyDashboardStats;
  activeTab: ActiveTab;
  selectedDeckId: string | null;
  onSelectTab: (tab: ActiveTab) => void;
  onSelectDeck: (deckId: string | null) => void;
  onFilterInBrowser: (query: string) => void;
  onStartStudy: (deckId?: string) => void;
  onQuickLaunchFiltered: (name: string, cfg: FilteredDeckConfig) => Promise<void>;
  onUpdateSettings: (next: UserSettings) => void;
  onToggleFavoriteDeck: (deck: Deck) => void;
  onCreateSubdeck: (parentName: string) => void;
  onRenameDeck: (deck: Deck) => void;
  onReparentDeck: (draggedDeckId: string, newParentDeckName: string | null) => void;
  onOpenDeckOptions: (deck: Deck) => void;
  onOpenIconPicker: (deck: Deck) => void;
  onOpenShareDeck: (deck: Deck) => void;
  onOpenCustomStudy: (deck: Deck | null) => void;
  onUnburyDeck: (deckId: string) => void;
  onDeleteDeck: (deck: Deck) => void;
  onOpenAddCard: (deckId?: string) => void;
  onOpenCreateDeck: () => void;
  onOpenApkgModal: () => void;
  onOpenSettings: () => void;
  onOpenAuthModal: () => void;
  onTriggerSync: () => void;
  isSyncing: boolean;
  isAuthenticated: boolean;
  username: string;
  dirtyCount: number;
  onToggleCollapse: () => void;
}

/** Monochrome stacked-cards outline icon matching Onigiri parent decks (Screenshots 1–4) */
const ParentDeckOutlineSvg: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    className="w-[15px] h-[15px] shrink-0"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ color: 'var(--icon-color)' }}
  >
    <rect x="7" y="5" width="12" height="15" rx="2.2" />
    <path d="M5 17V7a2 2 0 0 1 2-2" />
    <line x1="10.5" y1="9.5" x2="15.5" y2="9.5" />
    <line x1="10.5" y1="13" x2="14" y2="13" />
  </svg>
);

/** Monochrome single-card outline icon matching Onigiri leaf decks (Screenshots 1–4) */
const LeafDeckOutlineSvg: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    className="w-[15px] h-[15px] shrink-0"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ color: 'var(--icon-color)' }}
  >
    <rect x="5.5" y="3.5" width="13" height="17" rx="2.4" />
    <line x1="9" y1="8.5" x2="15" y2="8.5" />
    <line x1="9" y1="12" x2="13.5" y2="12" />
  </svg>
);

/** Chopsticks icon matching `Notas Hashi` in Screenshot 2 */
const HashiChopsticksSvg: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.85"
    strokeLinecap="round"
  >
    <line x1="6" y1="19" x2="15" y2="4" />
    <line x1="10" y1="20" x2="19" y2="5" />
  </svg>
);

const SORT_OPTIONS: Array<{
  id: DeckSortOrder;
  label: string;
  icon: React.ReactNode;
}> = [
  { id: 'default', label: 'Ordem padrão', icon: <List className="w-3.5 h-3.5 opacity-75" /> },
  { id: 'az', label: 'De A a Z', icon: <ArrowDownAZ className="w-3.5 h-3.5 opacity-75" /> },
  { id: 'za', label: 'De Z a A', icon: <ArrowUpZA className="w-3.5 h-3.5 opacity-75" /> },
  { id: 'most_due', label: 'Mais pendentes', icon: <Clock className="w-3.5 h-3.5 opacity-75" /> },
  { id: 'most_new', label: 'Mais novos', icon: <Sparkles className="w-3.5 h-3.5 opacity-75" /> },
  { id: 'most_review', label: 'Mais revisões', icon: <BarChart2 className="w-3.5 h-3.5 opacity-75" /> },
  { id: 'favorites', label: 'Favoritos primeiro', icon: <Star className="w-3.5 h-3.5 opacity-75" /> },
  { id: 'custom', label: 'Ordem personalizada', icon: <List className="w-3.5 h-3.5 opacity-75" /> },
];

function sortDeckTreeNodes(nodes: DeckTreeNode[], order: DeckSortOrder): DeckTreeNode[] {
  const sortedChildren = nodes.map((n) => ({
    ...n,
    children: sortDeckTreeNodes(n.children, order),
  }));

  if (order === 'default' || order === 'custom') {
    return sortedChildren;
  }

  return [...sortedChildren].sort((a, b) => {
    if (order === 'az') return a.shortName.localeCompare(b.shortName);
    if (order === 'za') return b.shortName.localeCompare(a.shortName);
    if (order === 'most_due') {
      const da = a.counts.newCount + a.counts.learningCount + a.counts.reviewCount;
      const db = b.counts.newCount + b.counts.learningCount + b.counts.reviewCount;
      return db - da || a.shortName.localeCompare(b.shortName);
    }
    if (order === 'most_new') {
      return b.counts.newCount - a.counts.newCount || a.shortName.localeCompare(b.shortName);
    }
    if (order === 'most_review') {
      return b.counts.reviewCount - a.counts.reviewCount || a.shortName.localeCompare(b.shortName);
    }
    if (order === 'favorites') {
      if (a.deck.favorite !== b.deck.favorite) return a.deck.favorite ? -1 : 1;
      return a.shortName.localeCompare(b.shortName);
    }
    return 0;
  });
}

export const Sidebar: React.FC<SidebarProps> = ({
  decks,
  cards,
  notes,
  revlogs,
  deckConfigs,
  settings,
  stats,
  activeTab,
  selectedDeckId,
  onSelectTab,
  onSelectDeck,
  onFilterInBrowser,
  onStartStudy,
  onQuickLaunchFiltered,
  onUpdateSettings,
  onToggleFavoriteDeck,
  onCreateSubdeck,
  onRenameDeck,
  onReparentDeck,
  onOpenDeckOptions,
  onOpenIconPicker,
  onOpenShareDeck,
  onOpenCustomStudy,
  onUnburyDeck,
  onDeleteDeck,
  onOpenAddCard,
  onOpenCreateDeck,
  onOpenApkgModal,
  onOpenSettings,
  onOpenAuthModal,
  onTriggerSync,
  isSyncing,
  isAuthenticated,
  username,
  dirtyCount,
  onToggleCollapse,
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [deckQuery, setDeckQuery] = useState('');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [homeMenuOpen, setHomeMenuOpen] = useState(false);
  const [listMode, setListMode] = useState<'decks' | 'tags'>(
    settings.sidebarStyle?.defaultTreeMode || 'decks'
  );
  const [collapsedDecks, setCollapsedDecks] = useState<Record<string, boolean>>({});
  const [deckMenu, setDeckMenu] = useState<{ node: DeckTreeNode; x: number; y: number } | null>(null);
  const [profileDrawerOpen, setProfileDrawerOpen] = useState(false);
  const [mobileDecksDrawer, setMobileDecksDrawer] = useState(false);
  const [draggingDeckId, setDraggingDeckId] = useState<string | null>(null);
  const [dropZone, setDropZone] = useState<DeckDropZone | null>(null);
  const [isResizing, setIsResizing] = useState(false);
  const [draftWidthPx, setDraftWidthPx] = useState<number | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const popoverHostRef = useRef<HTMLDivElement | null>(null);
  const deckMenuRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const onUpdateSettingsRef = useRef(onUpdateSettings);
  onUpdateSettingsRef.current = onUpdateSettings;

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (popoverHostRef.current && !popoverHostRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
        setHomeMenuOpen(false);
      }
      if (deckMenuRef.current && !deckMenuRef.current.contains(e.target as Node)) {
        setDeckMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDeckMenu(null);
        setSortMenuOpen(false);
        setHomeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (searchOpen) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [searchOpen]);

  const collapsed = settings.sidebarCollapsed;
  const gam = settings.gamification;
  const sb = settings.sidebarStyle;
  const indentStep = sb?.deckIndentPx || 20;
  const sidebarWidth = draftWidthPx ?? (sb?.widthPx || 340);
  const sidebarMargin = sb?.marginPx ?? 14;
  const isSidebarRight = sb?.position === 'right';

  const startSidebarResize = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const baseWidth = sb?.widthPx || 340;
    let latestWidth = baseWidth;
    setIsResizing(true);
    setDraftWidthPx(baseWidth);

    const onMove = (ev: PointerEvent) => {
      const dx = isSidebarRight ? startX - ev.clientX : ev.clientX - startX;
      latestWidth = Math.max(240, Math.min(520, Math.round(baseWidth + dx)));
      setDraftWidthPx(latestWidth);
    };

    const onEnd = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      setIsResizing(false);
      setDraftWidthPx(null);
      if (latestWidth !== baseWidth) {
        const cur = settingsRef.current;
        onUpdateSettingsRef.current({
          ...cur,
          sidebarStyle: {
            ...cur.sidebarStyle!,
            widthPx: latestWidth,
          },
        });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };
  const sortOrder: DeckSortOrder = sb?.deckSortOrder || 'custom';
  const actionBarMode = sb?.actionBarMode || 'archived';
  const readyEnabled =
    settings.studyTools?.readyToGoEnabled !== false && sb?.readyLayoutMode !== 'hidden';
  const showDeckIcons = sb?.showDeckIcons !== false;
  const showZeroCheck = Boolean(settings.menuStyle?.showZeroDeckCheckmark);
  const deckIconPx = sb?.deckIconSizePx ?? 15;
  const arrowIconPx = sb?.arrowIconSizePx ?? 12;
  const pillScaleCls =
    sb?.pillSize === 'sm'
      ? '!text-[10px] !h-[16px] !px-1.5'
      : sb?.pillSize === 'lg'
        ? '!text-[12px] !h-[22px] !px-2.5'
        : '';
  const markers = sb?.markers || [];

  const deckTree = useMemo(
    () =>
      buildDeckTree(decks, cards, Date.now(), {
        revlogs,
        deckConfigs,
        rolloverHour: settings.gamification.dayRolloverHour ?? 4,
      }),
    [decks, cards, revlogs, deckConfigs, settings.gamification.dayRolloverHour]
  );

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notes) {
      for (const t of n.tags) {
        map.set(t, (map.get(t) || 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [notes]);

  const filterTree = (nodes: DeckTreeNode[], q: string): DeckTreeNode[] => {
    if (!q) return nodes;
    const lower = q.toLowerCase();
    const out: DeckTreeNode[] = [];
    for (const n of nodes) {
      const filteredChildren = filterTree(n.children, q);
      if (n.deck.name.toLowerCase().includes(lower) || filteredChildren.length > 0) {
        out.push({ ...n, children: filteredChildren });
      }
    }
    return out;
  };

  const visibleTree = useMemo(() => {
    const filtered = filterTree(deckTree, deckQuery.trim());
    return sortDeckTreeNodes(filtered, sortOrder);
  }, [deckTree, deckQuery, sortOrder]);

  const draggedDeck = useMemo(
    () => (draggingDeckId ? decks.find((d) => d.id === draggingDeckId) || null : null),
    [draggingDeckId, decks]
  );

  if (settings.uiMode === 'shima' || settings.sidebarStyle?.position === 'hidden') {
    return null;
  }

  const displayName = settings.userName || username || 'Estudante';
  const avatarSrc = resolveMediaUrl(
    settings.profile?.avatarUrl || '/assets/kortex/avatar.svg'
  );
  const bannerSrc = resolveMediaUrl(
    settings.profile?.bannerUrl || '/assets/kortex/cover.svg'
  );
  const avatarMode = settings.profile?.avatarMode || 'image';
  const headerStyle = settings.profile?.headerStyle || 'minimal';
  const pSettings = settings.profile;
  const isDarkTheme =
    settings.themeMode === 'dark' ||
    (settings.themeMode === 'system' &&
      (typeof window === 'undefined' ||
        window.matchMedia?.('(prefers-color-scheme: dark)').matches));

  const progressBarColor =
    pSettings?.dynamicMode === false
      ? isDarkTheme
        ? pSettings.progressColorDark || 'var(--accent-color)'
        : pSettings.progressColorLight || 'var(--accent-color)'
      : 'var(--accent-color)';

  const profileFontStyle: React.CSSProperties = {
    fontFamily:
      pSettings?.profileFont && pSettings.profileFont !== 'sync'
        ? pSettings.profileFont
        : undefined,
    fontSize: pSettings?.profileFontSizePx ? `${pSettings.profileFontSizePx}px` : undefined,
  };

  const dailyGoal = Math.max(1, gam.dailyTarget || 50);
  const progressPct = (() => {
    if (pSettings?.levelSource === 'onigimon') {
      return Math.min(100, Math.round(((gam.companion.xp % 100) / 100) * 100));
    }
    if (pSettings?.levelSource === 'hexagon') {
      return Math.min(100, Math.round((((gam.hexTiles?.length || 0) % 10) / 10) * 100));
    }
    return Math.min(100, Math.round((stats.studiedToday / dailyGoal) * 100));
  })();

  const drawerBgStyle: React.CSSProperties | undefined =
    pSettings && pSettings.drawerBgDynamic === false
      ? (() => {
          const c1 = isDarkTheme
            ? pSettings.drawerBgColorDark || '#1E315A'
            : pSettings.drawerBgColorLight || '#D5DBE8';
          if (pSettings.drawerBgMode === 'gradient') {
            const c2 = isDarkTheme
              ? pSettings.drawerBgSecondColorDark || '#2A3C6A'
              : pSettings.drawerBgSecondColorLight || '#C8CDD8';
            return { background: `linear-gradient(180deg, ${c1} 0%, ${c2} 100%)` };
          }
          return { background: c1 };
        })()
      : undefined;

  const visibleDrawerSet = new Set(
    pSettings?.visibleDrawerSections || [
      'active_cards',
      'today_stats',
      'weekly_chart',
      'nook_level',
      'hexagon_land',
      'onigimon_hp',
    ]
  );

  const safeMusicEmbedUrl = (() => {
    const raw = (pSettings?.musicEmbedUrl || '').trim();
    if (!raw) return null;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'https:') return null;
      if (parsed.hostname === 'open.spotify.com') {
        const cleanPath = parsed.pathname.startsWith('/embed/')
          ? parsed.pathname
          : `/embed${parsed.pathname}`;
        return `https://open.spotify.com${cleanPath}`;
      }
      if (parsed.hostname === 'music.apple.com') {
        return `https://embed.music.apple.com${parsed.pathname}${parsed.search}`;
      }
      return null;
    } catch {
      return null;
    }
  })();

  const renderAvatarNode = (sizeClass = 'w-10 h-10') => {
    if (avatarMode === 'color' || avatarMode === 'accent') {
      const bg =
        avatarMode === 'accent'
          ? 'var(--accent-color)'
          : settings.profile?.avatarSolidColor || '#4c7bd9';
      return (
        <div
          className={`${sizeClass} rounded-full flex items-center justify-center font-bold text-sm text-white shrink-0`}
          style={{ background: bg }}
        >
          {displayName.slice(0, 1).toUpperCase()}
        </div>
      );
    }
    return (
      <img
        src={avatarSrc}
        alt={displayName}
        onError={(e) => {
          const img = e.currentTarget;
          if (!img.dataset.fallbackApplied) {
            img.dataset.fallbackApplied = '1';
            img.src = '/assets/kortex/avatar.svg';
          }
        }}
        className={`${sizeClass} rounded-full object-cover shrink-0`}
        style={{ background: 'var(--canvas-inset)' }}
      />
    );
  };

  const langSb = getLanguagePack(settings.language).ui.sidebar;
  const langProf = getSocialUiPack(settings.language).profile;

  const setDeckSortOrder = (nextOrder: DeckSortOrder) => {
    onUpdateSettings({
      ...settings,
      sidebarStyle: {
        ...settings.sidebarStyle!,
        deckSortOrder: nextOrder,
      },
    });
    setSortMenuOpen(false);
  };

  // Exact 4 Ready to Go actions from `Onigiri/study_tools/ready_to_go.py`
  const readyIconStyle = { width: `${sb?.readyIconSizePx ?? 15}px`, height: `${sb?.readyIconSizePx ?? 15}px` };
  const readyActions = [
    {
      id: 'inbox' as const,
      label: langSb.inbox,
      icon: <Inbox style={readyIconStyle} className="opacity-75 shrink-0" />,
      run: () =>
        void onQuickLaunchFiltered(langSb.inbox, {
          searchQuery: 'is:new -is:suspended',
          limit: 25,
          sortOrder: 'added_asc',
          reschedule: true,
        }),
    },
    {
      id: 'warm_up' as const,
      label: langSb.warmUp,
      icon: <Flame style={readyIconStyle} className="opacity-75 shrink-0" />,
      run: () =>
        void onQuickLaunchFiltered(langSb.warmUp, {
          searchQuery: 'is:learn is:due -is:suspended',
          limit: 100,
          sortOrder: 'due_asc',
          reschedule: true,
        }),
    },
    {
      id: 'today' as const,
      label: langSb.today,
      icon: <CalendarCheck style={readyIconStyle} className="opacity-75 shrink-0" />,
      run: () =>
        void onQuickLaunchFiltered(langSb.today, {
          searchQuery: 'is:due -is:suspended',
          limit: 200,
          sortOrder: 'due_asc',
          reschedule: true,
        }),
    },
    {
      id: 'cool_down' as const,
      label: langSb.forgotten,
      icon: <Droplet style={readyIconStyle} className="opacity-75 shrink-0" />,
      run: () =>
        void onQuickLaunchFiltered(langSb.forgotten, {
          searchQuery: 'is:review -is:suspended',
          limit: 50,
          sortOrder: 'ivl_desc',
          reschedule: true,
        }),
    },
  ].filter((a) => sb?.readyItems?.[a.id] !== false);

  const actionIconStyle = {
    width: `${sb?.actionIconSizePx ?? 15}px`,
    height: `${sb?.actionIconSizePx ?? 15}px`,
  };
  const actionDefs: Record<
    SidebarActionId,
    { id: SidebarActionId; label: string; icon: React.ReactNode; fn: () => void }
  > = {
    add: {
      id: 'add',
      label: langSb.add,
      icon: <FilePlus2 style={actionIconStyle} className="opacity-85" />,
      fn: () => onOpenAddCard(selectedDeckId || undefined),
    },
    browser: {
      id: 'browser',
      label: langSb.browse,
      icon: <Search style={actionIconStyle} className="opacity-85" />,
      fn: () => onSelectTab(activeTab === 'browser' ? 'dashboard' : 'browser'),
    },
    stats: {
      id: 'stats',
      label: langSb.stats,
      icon: <BarChart2 style={actionIconStyle} className="opacity-85" />,
      fn: () => onSelectTab(activeTab === 'stats' ? 'dashboard' : 'stats'),
    },
    sync: {
      id: 'sync',
      label: isSyncing ? langSb.syncing : isAuthenticated ? langSb.sync : langSb.syncConnect,
      icon: (
        <RefreshCw
          style={actionIconStyle}
          className={`opacity-85 ${isSyncing ? 'animate-spin' : ''}`}
        />
      ),
      fn: () => (isAuthenticated ? onTriggerSync() : onOpenAuthModal()),
    },
    settings: {
      id: 'settings',
      label: langSb.settings,
      icon: <Settings style={actionIconStyle} className="opacity-85" />,
      fn: onOpenSettings,
    },
    hashi: {
      id: 'hashi',
      label: langSb.hashi,
      icon: <HashiChopsticksSvg className="w-4 h-4 opacity-85" />,
      fn: () => onSelectTab(activeTab === 'hashi' ? 'dashboard' : 'hashi'),
    },
    games: {
      id: 'games',
      label: langSb.games,
      icon: <Gamepad2 style={actionIconStyle} className="opacity-85" />,
      fn: () => onSelectTab(activeTab === 'games' ? 'dashboard' : 'games'),
    },
    social: {
      id: 'social',
      label: langSb.social,
      icon: <Users style={actionIconStyle} className="opacity-85" />,
      fn: () => onSelectTab(activeTab === 'social' ? 'dashboard' : 'social'),
    },
    prep: {
      id: 'prep',
      label: langSb.prep,
      icon: <Share2 style={actionIconStyle} className="opacity-85" />,
      fn: () => onSelectTab(activeTab === 'prep' ? 'dashboard' : 'prep'),
    },
    create_deck: {
      id: 'create_deck',
      label: langSb.createDeck,
      icon: <FolderPlus style={actionIconStyle} className="opacity-85" />,
      fn: onOpenCreateDeck,
    },
    import: {
      id: 'import',
      label: langSb.importFile,
      icon: <FileUp style={actionIconStyle} className="opacity-85" />,
      fn: onOpenApkgModal,
    },
  };
  const prepHidden = settings.studyTools?.prepEnabled === false;
  const visibleActIds: SidebarActionId[] = (sb?.visibleActions || [
    'add',
    'browser',
    'stats',
    'sync',
    'settings',
  ]).filter((id) => !(prepHidden && id === 'prep'));
  const moreActIds: SidebarActionId[] = (sb?.moreActions || [
    'hashi',
    'games',
    'social',
    'prep',
    'create_deck',
    'import',
  ]).filter((id) => !(prepHidden && id === 'prep'));
  const toggleMarkerOnDeck = (markerId: string, deckId: string) => {
    const nextMarkers = markers.map((m) => {
      if (m.id !== markerId) return m;
      const has = m.deckIds.includes(deckId);
      return {
        ...m,
        deckIds: has ? m.deckIds.filter((x) => x !== deckId) : [...m.deckIds, deckId],
      };
    });
    onUpdateSettings({
      ...settings,
      sidebarStyle: { ...sb!, markers: nextMarkers },
    });
  };

  const renderDeckNodes = (nodes: DeckTreeNode[]): React.ReactNode =>
    nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const isExpanded = !collapsedDecks[node.deck.name] || Boolean(deckQuery.trim());
      const isSelected = selectedDeckId === node.deck.id && activeTab === 'dashboard';
      const menuOpen = deckMenu?.node.deck.id === node.deck.id;
      const hasCustomEmoji = Boolean(node.deck.icon && node.deck.icon.trim() !== '');
      const isDraggingThis = draggingDeckId === node.deck.id;
      const activeDrop = dropZone && dropZone.targetDeckId === node.deck.id ? dropZone : null;

      return (
        <React.Fragment key={node.deck.id}>
          <div
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', `deck:${node.deck.id}`);
              setDraggingDeckId(node.deck.id);
              setDeckMenu(null);
            }}
            onDragOver={(e) => {
              if (!draggedDeck) return;
              e.preventDefault();
              e.stopPropagation();
              const zone = computeDeckDropZone({
                draggedDeck,
                targetNode: node,
                clientX: e.clientX,
                clientY: e.clientY,
                rect: e.currentTarget.getBoundingClientRect(),
                indentStep,
                basePaddingPx: 10,
              });
              setDropZone(zone);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (draggingDeckId && draggedDeck) {
                const zone =
                  activeDrop ||
                  computeDeckDropZone({
                    draggedDeck,
                    targetNode: node,
                    clientX: e.clientX,
                    clientY: e.clientY,
                    rect: e.currentTarget.getBoundingClientRect(),
                    indentStep,
                    basePaddingPx: 10,
                  });
                if (zone) {
                  onReparentDeck(draggingDeckId, zone.targetParentName);
                }
              }
              setDraggingDeckId(null);
              setDropZone(null);
            }}
            onDragEnd={() => {
              setDraggingDeckId(null);
              setDropZone(null);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDeckMenu({ node, x: e.clientX, y: e.clientY });
            }}
            className={`group relative flex items-center justify-between gap-1.5 px-2 py-[5px] min-h-[30px] rounded-[8px] transition-colors cursor-pointer select-none ${
              isDraggingThis ? 'opacity-45' : ''
            }`}
            style={{
              paddingLeft: `${10 + node.depth * indentStep}px`,
              background: activeDrop?.isNesting
                ? 'color-mix(in srgb, var(--accent-color) 16%, transparent)'
                : isSelected || menuOpen
                ? 'var(--highlight-bg)'
                : undefined,
            }}
            onMouseEnter={(e) => {
              if (!isSelected && !menuOpen && !activeDrop?.isNesting) {
                e.currentTarget.style.background = 'var(--surface-subtle)';
              }
            }}
            onMouseLeave={(e) => {
              if (!isSelected && !menuOpen && !activeDrop?.isNesting) {
                e.currentTarget.style.background = 'transparent';
              }
            }}
          >
            {activeDrop && (
              <TodoistDropLine
                indentPx={10 + activeDrop.indentDepth * indentStep}
                position={activeDrop.position}
                label={activeDrop.label}
              />
            )}
            <div className="flex items-center min-w-0 flex-1 gap-1">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCollapsedDecks((p) => ({ ...p, [node.deck.name]: !p[node.deck.name] }));
                  }}
                  className="w-4 h-4 flex items-center justify-center rounded opacity-65 hover:opacity-100 shrink-0 cursor-pointer"
                >
                  {isExpanded ? (
                    <ChevronDown style={{ width: `${arrowIconPx}px`, height: `${arrowIconPx}px` }} />
                  ) : (
                    <ChevronRight style={{ width: `${arrowIconPx}px`, height: `${arrowIconPx}px` }} />
                  )}
                </button>
              ) : (
                <span className="w-4 shrink-0" />
              )}

              <button
                type="button"
                onClick={() => {
                  onSelectTab('dashboard');
                  if (settings.menuStyle?.komeSkipOverview) {
                    onStartStudy(node.deck.id);
                  } else {
                    onSelectDeck(node.deck.id);
                  }
                  setMobileDecksDrawer(false);
                }}
                onDoubleClick={() => onStartStudy(node.deck.id)}
                className="flex items-center gap-2 min-w-0 flex-1 text-left py-0.5 cursor-pointer"
                title={node.deck.name}
              >
                {showDeckIcons &&
                  (() => {
                    if (node.deck.isFiltered && sb?.hideFilteredIcon) return null;
                    if (hasChildren && node.depth === 0 && sb?.hideFolderIcon) return null;
                    if (hasChildren && node.depth > 0 && sb?.hideSubdeckIcon) return null;
                    if (!hasChildren && sb?.hideLeafIcon) return null;
                    if (
                      node.deck.icon &&
                      (node.deck.icon.startsWith('/') ||
                        node.deck.icon.startsWith('http') ||
                        node.deck.icon.startsWith('data:'))
                    ) {
                      return (
                        <img
                          src={resolveMediaUrl(node.deck.icon)}
                          alt=""
                          className="rounded object-cover shrink-0"
                          style={{ width: `${deckIconPx}px`, height: `${deckIconPx}px` }}
                        />
                      );
                    }
                    if (hasCustomEmoji) {
                      return (
                        <span className="shrink-0" style={{ fontSize: `${deckIconPx - 1}px` }}>
                          {node.deck.icon}
                        </span>
                      );
                    }
                    return hasChildren ? <ParentDeckOutlineSvg /> : <LeafDeckOutlineSvg />;
                  })()}

                <span
                  className={`oni-deck-name-fade text-[13.5px] font-normal truncate block flex-1 ${
                    node.deck.isFiltered && !sb?.hideFilteredIcon ? 'text-sky-400' : ''
                  }`}
                >
                  {node.shortName}
                </span>

                {markers
                  .filter((m) => m.deckIds.includes(node.deck.id))
                  .map((mk) => (
                    <span
                      key={mk.id}
                      className="px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold shrink-0"
                      style={{
                        background: colorWithAlpha(mk.color, 0.2),
                        color: mk.color,
                      }}
                      title={`Marcador: ${mk.name}`}
                    >
                      {mk.icon}
                    </span>
                  ))}

                {node.deck.accentColor && (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: node.deck.accentColor }}
                  />
                )}
                {node.deck.favorite && (
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ background: 'var(--star-color)' }}
                  />
                )}
              </button>
            </div>

            {/* Right Due Count Bubbles (no checkmark on 0-due decks by default, matching Screenshots 1–4) */}
            <div className="flex items-center gap-1 shrink-0">
              {settings.showRemainingCounts && (
                <div className="flex items-center gap-[4px]">
                  {node.counts.newCount > 0 && (
                    <span className={`oni-count-pill onigiri-pill-new ${pillScaleCls}`}>
                      {node.counts.newCount}
                    </span>
                  )}
                  {node.counts.learningCount > 0 && (
                    <span className={`oni-count-pill onigiri-pill-learn ${pillScaleCls}`}>
                      {node.counts.learningCount}
                    </span>
                  )}
                  {node.counts.reviewCount > 0 && (
                    <span className={`oni-count-pill onigiri-pill-review ${pillScaleCls}`}>
                      {node.counts.reviewCount}
                    </span>
                  )}
                  {showZeroCheck &&
                    node.counts.newCount === 0 &&
                    node.counts.learningCount === 0 &&
                    node.counts.reviewCount === 0 && (
                      <span className="text-[11px] opacity-40 px-1">✓</span>
                    )}
                </div>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (menuOpen) {
                    setDeckMenu(null);
                  } else {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setDeckMenu({ node, x: rect.right - 220, y: rect.bottom + 4 });
                  }
                }}
                aria-label={`Opções do baralho ${node.deck.name}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className="inline-flex opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto p-0.5 rounded transition-opacity cursor-pointer"
                title="Opções do baralho"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {hasChildren && isExpanded && renderDeckNodes(node.children)}
        </React.Fragment>
      );
    });

  const customShellStyle: React.CSSProperties | undefined =
    sb?.syncBackground === false
      ? {
          borderRadius: `${sb.customRadiusPx ?? 15}px`,
          borderWidth: `${sb.customBorderPx ?? 1}px`,
          backdropFilter: `blur(${sb.customBlurPx ?? 12}px)`,
          backgroundImage: sb.customBgImage ? `url("${resolveMediaUrl(sb.customBgImage)}")` : undefined,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }
      : undefined;

  const sidebarInner = (
    <div className="oni-sidebar-shell relative flex flex-col h-full" style={customShellStyle}>
      {profileDrawerOpen ? (
        <div className="flex flex-col h-full overflow-y-auto rounded-[inherit]" style={drawerBgStyle}>
          <div
            className="relative z-0 h-36 bg-cover bg-center shrink-0"
            style={{ backgroundImage: `url("${bannerSrc}")` }}
          >
            <button
              type="button"
              onClick={() => setProfileDrawerOpen(false)}
              className="absolute top-3 right-3 z-20 w-7 h-7 rounded-full bg-black/45 text-white flex items-center justify-center hover:bg-black/65 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="relative z-10 px-5 pb-5 flex-1 space-y-4">
            <div className="-mt-10 relative z-20 flex items-end justify-between">
              <div className="rounded-full p-1 shadow-lg" style={{ background: 'var(--bg)' }}>
                {renderAvatarNode('w-18 h-18')}
              </div>
              <span
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold"
                style={{ background: 'var(--highlight-bg)', color: progressBarColor }}
              >
                {pSettings?.levelSource === 'onigimon'
                  ? `Onigimon ${langProf.levelShort} ${gam.companion.level}`
                  : pSettings?.levelSource === 'hexagon'
                    ? `${gam.hexTiles?.length || 0} Hex`
                    : `${langProf.levelShort} ${gam.nookLevel}`}
              </span>
            </div>

            <div>
              <h2 className="text-base font-bold leading-tight" style={profileFontStyle}>
                {displayName}
              </h2>
              {pSettings?.bio && (
                <p className="text-xs opacity-80 mt-0.5 whitespace-pre-line">{pSettings.bio}</p>
              )}
              <p className="text-xs opacity-70 mt-1">
                {gam.coins} {langProf.coins} · 🔥 {stats.currentStreakDays} {langProf.streakDays}
                {pSettings?.birthday ? ` · 🎂 ${pSettings.birthday}` : ''}
              </p>
              <button
                type="button"
                onClick={() => {
                  setProfileDrawerOpen(false);
                  onSelectTab('social');
                }}
                className="mt-3 w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 onigiri-btn-primary cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                <span>{langProf.publicProfileBtn}</span>
              </button>
            </div>

            {safeMusicEmbedUrl && (
              <div className="rounded-xl overflow-hidden border" style={{ borderColor: 'var(--surface-divider)' }}>
                <iframe
                  title="Profile music player"
                  src={safeMusicEmbedUrl}
                  width="100%"
                  height="80"
                  allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                  loading="lazy"
                  className="block border-0"
                />
              </div>
            )}

            {visibleDrawerSet.has('active_cards') && (
              <div
                className="pt-3 border-t space-y-2.5 text-xs"
                style={{ borderColor: 'var(--surface-divider)' }}
              >
                <div className="oni-eyebrow">{langProf.collectionDist}</div>
                {[
                  { label: langProf.newCards, val: stats.maturityBreakdown.newCards, color: '#3b82f6' },
                  { label: langProf.learning, val: stats.maturityBreakdown.learningCards, color: '#ef6461' },
                  { label: langProf.young, val: stats.maturityBreakdown.youngCards, color: '#38a169' },
                  { label: langProf.mature, val: stats.maturityBreakdown.matureCards, color: '#2dd4bf' },
                ].map((row) => {
                  const tot = Math.max(1, cards.length);
                  const pct = Math.round((row.val / tot) * 100);
                  return (
                    <div key={row.label} className="flex items-center gap-2.5">
                      <span className="w-20 opacity-85 truncate">{row.label}</span>
                      <div
                        className="flex-1 h-2 rounded-full overflow-hidden"
                        style={{ background: 'var(--surface-input)' }}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, background: row.color }}
                        />
                      </div>
                      <span className="w-9 text-right opacity-70 tabular-nums">{row.val}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {visibleDrawerSet.has('today_stats') && (
              <div
                className="pt-3 border-t grid grid-cols-3 gap-2 text-center text-xs"
                style={{ borderColor: 'var(--surface-divider)' }}
              >
                <div className="p-2 rounded-xl" style={{ background: 'var(--surface-subtle)' }}>
                  <div className="font-bold tabular-nums">{stats.studiedToday}</div>
                  <div className="text-[10px] opacity-65">{langProf.today}</div>
                </div>
                <div className="p-2 rounded-xl" style={{ background: 'var(--surface-subtle)' }}>
                  <div className="font-bold tabular-nums">{stats.paceSecondsPerCard}s</div>
                  <div className="text-[10px] opacity-65">{langProf.pace}</div>
                </div>
                <div className="p-2 rounded-xl" style={{ background: 'var(--surface-subtle)' }}>
                  <div className="font-bold tabular-nums">{stats.trueRetentionPct}%</div>
                  <div className="text-[10px] opacity-65">{langProf.retention}</div>
                </div>
              </div>
            )}

            {visibleDrawerSet.has('weekly_chart') && (
              <div
                className="pt-3 border-t space-y-2 text-xs"
                style={{ borderColor: 'var(--surface-divider)' }}
              >
                <div className="oni-eyebrow">{langProf.weeklyStudy}</div>
                <div className="flex items-end gap-1.5 h-12 pt-1">
                  {Array.from({ length: 7 }).map((_, i) => {
                    const recent = stats.heatmap.slice(-7);
                    const cell = recent[i];
                    const maxC = Math.max(1, ...recent.map((r) => r.count), 10);
                    const hPct = cell ? Math.max(10, Math.round((cell.count / maxC) * 100)) : 8;
                    return (
                      <div key={i} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                        <div
                          className="w-full rounded-t"
                          style={{
                            height: `${hPct}%`,
                            background: cell && cell.count > 0 ? progressBarColor : 'var(--surface-input)',
                          }}
                          title={cell ? `${cell.date}: ${cell.count}` : '0'}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {visibleDrawerSet.has('nook_level') && (
              <div
                className="pt-3 border-t space-y-1.5 text-xs"
                style={{ borderColor: 'var(--surface-divider)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="oni-eyebrow">{langProf.nookProgress}</span>
                  <span className="font-semibold">{langProf.levelShort} {gam.nookLevel}</span>
                </div>
                <div
                  className="h-2 rounded-full overflow-hidden"
                  style={{ background: 'var(--surface-input)' }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, Math.round(((gam.nookXp % 100) / 100) * 100))}%`,
                      background: progressBarColor,
                    }}
                  />
                </div>
              </div>
            )}

            {visibleDrawerSet.has('hexagon_land') && (
              <div
                className="pt-3 border-t flex items-center justify-between text-xs"
                style={{ borderColor: 'var(--surface-divider)' }}
              >
                <span className="opacity-80">{langProf.hexLand}</span>
                <span className="font-bold tabular-nums">{gam.hexTiles?.length || 0} {langProf.blocks}</span>
              </div>
            )}

            {visibleDrawerSet.has('onigimon_hp') && (
              <div
                className="pt-3 border-t space-y-1.5 text-xs"
                style={{ borderColor: 'var(--surface-divider)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="opacity-80">{gam.companion.nickname} (HP)</span>
                  <span className="font-semibold tabular-nums">{gam.companion.mood}/100</span>
                </div>
                <div
                  className="h-2 rounded-full overflow-hidden"
                  style={{ background: 'var(--surface-input)' }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(0, Math.min(100, gam.companion.mood))}%`,
                      background: progressBarColor,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col h-full px-[18px] py-[20px] gap-4">
          {/* 1. Authentic Onigiri Profile Header (Minimal / Ring / Bar) */}
          {!sb?.hideProfileHeader && (
          <button
            type="button"
            onClick={() => setProfileDrawerOpen(true)}
            className="w-full flex items-center gap-3 text-left rounded-xl p-1 -m-1 hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
          >
            {headerStyle === 'ring' ? (
              <div className="relative w-11 h-11 flex items-center justify-center shrink-0">
                <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 44 44">
                  <circle
                    cx="22"
                    cy="22"
                    r="20"
                    fill="none"
                    stroke="var(--surface-input)"
                    strokeWidth="2.5"
                  />
                  <circle
                    cx="22"
                    cy="22"
                    r="20"
                    fill="none"
                    stroke={progressBarColor}
                    strokeWidth="2.5"
                    strokeDasharray={`${(progressPct / 100) * 125.6} 125.6`}
                    strokeLinecap="round"
                  />
                </svg>
                {renderAvatarNode('w-8 h-8')}
              </div>
            ) : (
              renderAvatarNode('w-10 h-10')
            )}

            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold leading-tight truncate" style={profileFontStyle}>
                  {displayName}
                </span>
                {headerStyle === 'bar' && (
                  <span className="text-[10.5px] opacity-65 shrink-0">
                    {pSettings?.levelSource === 'onigimon'
                      ? `${langProf.levelShort} ${gam.companion.level}`
                      : pSettings?.levelSource === 'hexagon'
                        ? `${gam.hexTiles?.length || 0}h`
                        : `${langProf.levelShort} ${gam.nookLevel}`}
                  </span>
                )}
              </div>
              {headerStyle !== 'ring' && (
                <div
                  className="w-full h-[6px] rounded-full overflow-hidden"
                  style={{ background: 'var(--surface-input)' }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${progressPct}%`,
                      background: progressBarColor,
                    }}
                  />
                </div>
              )}
            </div>
          </button>
          )}

          {/* Optional Inline / Compact / List Action Toolbar when configured in Settings -> Barra Lateral */}
          {actionBarMode !== 'archived' && visibleActIds.length > 0 && (
            <div
              className={
                actionBarMode === 'list' ? 'flex flex-col gap-1' : 'grid grid-cols-5 gap-1.5'
              }
            >
              {visibleActIds.map((actId) => {
                const item = actionDefs[actId];
                if (!item) return null;
                const isDashedAdd = actId === 'add' && Boolean(sb?.dashedAddButton);
                return (
                  <button
                    key={actId}
                    type="button"
                    onClick={item.fn}
                    className={`h-8 px-2.5 rounded-[9px] border ${
                      isDashedAdd ? 'border-dashed' : ''
                    } flex items-center gap-2 justify-center hover:bg-[var(--highlight-bg)] text-xs cursor-pointer`}
                    style={{
                      borderColor: isDashedAdd ? 'var(--accent-color)' : 'var(--border-glass)',
                    }}
                    title={item.label}
                  >
                    {item.icon}
                    {actionBarMode === 'list' && <span className="flex-1 text-left">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          )}

          {/* 2. PRONTO PARA ESTUDAR (Ready to Go — Exact 4 stacked bordered buttons from Screenshots 1–4) */}
          {readyEnabled && readyActions.length > 0 && (
            <div className="space-y-2 pt-0.5">
              {sb?.readyShowTitle !== false && (
                <div className="text-[10.5px] font-semibold tracking-[0.05em] uppercase opacity-70">
                  {sb?.readyTitleText &&
                  sb.readyTitleText !== 'Pronto para Estudar' &&
                  sb.readyTitleText !== 'PRONTO PARA ESTUDAR'
                    ? sb.readyTitleText
                    : langSb.readyToGo}
                </div>
              )}
              <div
                className={
                  sb?.readyLayoutMode === 'grid'
                    ? 'grid grid-cols-2'
                    : sb?.readyLayoutMode === 'header_badge'
                      ? 'flex flex-wrap'
                      : 'flex flex-col'
                }
                style={{ gap: `${sb?.readyGapPx ?? 7}px` }}
              >
                {readyActions.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={act.run}
                    className={`${
                      sb?.readyLayoutMode === 'header_badge'
                        ? 'px-2.5 h-[28px] text-[11.5px]'
                        : 'w-full h-[35px] px-3 text-[13px]'
                    } flex items-center gap-2.5 font-normal hover:bg-[var(--highlight-bg)] transition-colors cursor-pointer`}
                    style={{
                      borderRadius: `${sb?.readyRadiusPx ?? 9}px`,
                      border: `${sb?.readyBorderPx ?? 1}px solid ${
                        sb?.readyBorderColor || 'var(--border-glass)'
                      }`,
                      background: sb?.readyBgColor || undefined,
                    }}
                  >
                    {act.icon}
                    <span className="truncate">{act.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 3. BARALHOS Header + Inline Search Pill + Sort Popover + Home Action Popover */}
          <div ref={popoverHostRef} className="relative flex items-center justify-between gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setListMode((m) => (m === 'decks' ? 'tags' : 'decks'));
                onSelectTab('dashboard');
                onSelectDeck(null);
              }}
              className="text-[11px] font-medium tracking-[0.05em] uppercase opacity-75 hover:opacity-100 shrink-0 cursor-pointer"
              title="Clique para alternar entre Baralhos e Tags"
            >
              {listMode === 'decks' ? langSb.decks.toUpperCase() : langSb.tags.toUpperCase()}
            </button>

            {/* Inline expandable search pill right inside the BARALHOS row (Screenshot 4) */}
            {searchOpen && (
              <div
                className="flex-1 min-w-0 h-[26px] px-2.5 rounded-full border flex items-center gap-1.5"
                style={{ borderColor: 'var(--border)' }}
              >
                <Search className="w-3 h-3 opacity-60 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={deckQuery}
                  onChange={(e) => setDeckQuery(e.target.value)}
                  placeholder={langSb.searchDecks}
                  className="w-full bg-transparent border-0 outline-none text-[12px] placeholder:opacity-50"
                />
                <button
                  type="button"
                  onClick={() => {
                    setDeckQuery('');
                    setSearchOpen(false);
                  }}
                  className="opacity-65 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-1 shrink-0">
              {/* Search Toggle Icon */}
              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                className="w-6 h-6 rounded-md flex items-center justify-center hover:bg-[var(--highlight-bg)] transition-colors cursor-pointer"
                style={{ color: searchOpen ? 'var(--accent-color)' : 'var(--icon-color)' }}
                title="Buscar baralhos"
              >
                <Search className="w-[14px] h-[14px]" />
              </button>

              {/* Sort Decks Popover Button (Screenshot 3) */}
              <button
                type="button"
                onClick={() => {
                  setHomeMenuOpen(false);
                  setSortMenuOpen((v) => !v);
                }}
                className="w-6 h-6 rounded-md flex items-center justify-center hover:bg-[var(--highlight-bg)] transition-colors cursor-pointer"
                style={{ color: sortMenuOpen ? 'var(--accent-color)' : 'var(--icon-color)' }}
                title="Ordenar baralhos"
              >
                <List className="w-[14px] h-[14px]" />
              </button>

              {/* Home Action Menu Button (Screenshot 2) */}
              <button
                type="button"
                onClick={() => {
                  setSortMenuOpen(false);
                  setHomeMenuOpen((v) => !v);
                }}
                className="w-6 h-6 rounded-md flex items-center justify-center hover:bg-[var(--highlight-bg)] transition-colors cursor-pointer relative"
                style={{ color: homeMenuOpen ? 'var(--accent-color)' : 'var(--icon-color)' }}
                title="Menu Kortex"
              >
                <Home className="w-[14px] h-[14px]" />
                {dirtyCount > 0 && isAuthenticated && (
                  <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-amber-400" />
                )}
              </button>
            </div>

            {/* FLOATING SORT POPOVER (Screenshot 3) */}
            {sortMenuOpen && (
              <div
                className="oni-floating-popover absolute right-0 md:-right-40 top-8 z-50 w-[216px] py-2 px-1.5 space-y-0.5"
                onClick={(e) => e.stopPropagation()}
              >
                {SORT_OPTIONS.map((opt) => {
                  const active = sortOrder === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDeckSortOrder(opt.id)}
                      className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-[9px] hover:bg-[var(--highlight-bg)] text-[13px] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        {opt.icon}
                        <span>{opt.label}</span>
                      </span>
                      {active && (
                        <Check
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: 'var(--accent-color)' }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* FLOATING HOME ACTION POPOVER (Screenshot 2) */}
            {homeMenuOpen && (
              <div
                className="oni-floating-popover absolute right-0 md:-right-44 top-8 z-50 w-[224px] py-2 px-1.5 space-y-0.5"
                onClick={(e) => e.stopPropagation()}
              >
                {[
                  ...(activeTab !== 'dashboard'
                    ? [
                        {
                          label: langSb.homeDecks,
                          icon: <Home className="w-4 h-4 opacity-80" />,
                          fn: () => {
                            onSelectTab('dashboard');
                            onSelectDeck(null);
                          },
                        },
                      ]
                    : []),
                  ...(actionBarMode === 'archived'
                    ? [...visibleActIds, ...moreActIds]
                    : moreActIds
                  )
                    .map((id) => actionDefs[id])
                    .filter(Boolean),
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      setHomeMenuOpen(false);
                      item.fn();
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2 rounded-[9px] hover:bg-[var(--highlight-bg)] text-[13px] font-normal text-left transition-colors cursor-pointer"
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 4. Scrollable Deck Tree */}
          <div
            onDragOver={(e) => {
              if (!draggingDeckId) return;
              e.preventDefault();
              setDropZone({
                targetDeckId: '__root__',
                position: 'bottom',
                targetParentName: null,
                indentDepth: 0,
                isNesting: false,
                label: 'Mover para a raiz',
              });
            }}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) setDropZone(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (draggingDeckId) {
                onReparentDeck(draggingDeckId, null);
              }
              setDraggingDeckId(null);
              setDropZone(null);
            }}
            className="flex-1 overflow-y-auto space-y-[2px] pr-0.5 -mx-1 px-1"
          >
            {listMode === 'decks' ? (
              <>
                {renderDeckNodes(visibleTree)}
                {draggingDeckId && (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDropZone({
                        targetDeckId: '__root__',
                        position: 'bottom',
                        targetParentName: null,
                        indentDepth: 0,
                        isNesting: false,
                        label: 'Mover para a raiz',
                      });
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onReparentDeck(draggingDeckId, null);
                      setDraggingDeckId(null);
                      setDropZone(null);
                    }}
                    className="relative mt-2 py-3 px-2 rounded-lg text-[11px] text-center opacity-75"
                  >
                    {dropZone?.targetDeckId === '__root__' ? (
                      <TodoistDropLine indentPx={10} position="top" label={langSb.moveToRoot} />
                    ) : (
                      <span className="opacity-60">{langSb.dropRootHint}</span>
                    )}
                  </div>
                )}
              </>
            ) : tagCounts.length === 0 ? (
              <p className="text-xs opacity-60 text-center py-6">{langSb.noTags}</p>
            ) : (
              tagCounts.map(([t, cnt]) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onFilterInBrowser(`tag:${t}`)}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[var(--surface-subtle)] text-xs cursor-pointer"
                >
                  <span className="truncate">#{t}</span>
                  <span className="opacity-60 tabular-nums">{cnt}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Floating Island Sidebar (1:1 Onigiri Collapse & Resize Handle — Prints 7 & 8) */}
      <aside
        style={{
          width: collapsed ? '68px' : `${sidebarWidth}px`,
          padding: `${sidebarMargin}px`,
        }}
        className={`group/aside hidden md:flex flex-col h-screen sticky top-0 shrink-0 z-30 ${
          isResizing ? 'select-none' : 'transition-[width] duration-200'
        }`}
      >
        <div className="relative h-full">
          {collapsed ? (
            <div className="oni-sidebar-shell h-full flex flex-col items-center justify-between py-4">
              <button
                type="button"
                onClick={onToggleCollapse}
                className="p-2 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
                title="Expandir barra lateral"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onSelectTab('dashboard');
                    onSelectDeck(null);
                  }}
                  className="p-2 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
                >
                  <Home className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAddCard()}
                  className="p-2 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onSelectTab('stats')}
                  className="p-2 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
                >
                  <BarChart2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="p-2 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
              <div />
            </div>
          ) : (
            <div
              className={`h-full transition-opacity ${
                isResizing ? 'opacity-65 rounded-[16px]' : ''
              }`}
              style={
                isResizing
                  ? {
                      outline: '1.5px dashed rgba(255,255,255,0.45)',
                      outlineOffset: '2px',
                    }
                  : undefined
              }
            >
              {sidebarInner}
            </div>
          )}

          {/* Onigiri Floating Edge Control Pill (◧ Collapse + ↔ Drag-Resize) */}
          <div
            className={`absolute top-1/2 -translate-y-1/2 z-40 ${
              isSidebarRight ? '-left-11' : '-right-11'
            }`}
          >
            {isResizing ? (
              <div
                onPointerDown={startSidebarResize}
                className="w-9 h-9 rounded-full border backdrop-blur-md flex items-center justify-center shadow-lg cursor-ew-resize"
                style={{
                  background: 'var(--sidebar-glass)',
                  borderColor: 'var(--border-glass)',
                  color: 'var(--fg)',
                }}
                title={`${sidebarWidth} px`}
              >
                <MoveHorizontal className="w-4 h-4" />
              </div>
            ) : (
              <div
                className="rounded-full border backdrop-blur-md p-1 flex flex-col items-center gap-0.5 shadow-lg transition-opacity opacity-85 hover:opacity-100"
                style={{
                  background: 'var(--sidebar-glass)',
                  borderColor: 'var(--border-glass)',
                  color: 'var(--fg)',
                }}
              >
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[var(--highlight-bg)] cursor-pointer transition-colors"
                  title={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
                  aria-label={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
                >
                  <PanelLeft className="w-3.5 h-3.5" />
                </button>
                {!collapsed && (
                  <button
                    type="button"
                    onPointerDown={startSidebarResize}
                    className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[var(--highlight-bg)] cursor-ew-resize transition-colors"
                    title="Arrastar para ajustar a largura da barra lateral"
                    aria-label="Ajustar largura da barra lateral"
                  >
                    <MoveHorizontal className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 oni-sidebar-shell rounded-none border-x-0 border-b-0 px-2 py-1.5 flex items-center justify-around text-[10px] pb-safe">
        <button
          type="button"
          onClick={() => {
            onSelectTab('dashboard');
            onSelectDeck(null);
          }}
          className="flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl cursor-pointer"
          style={{ color: activeTab === 'dashboard' ? 'var(--accent-color)' : undefined }}
        >
          <Home className="w-4 h-4" />
          <span>{langSb.mobileHome}</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileDecksDrawer(true)}
          className="flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl cursor-pointer"
          style={{ color: mobileDecksDrawer ? 'var(--accent-color)' : undefined }}
        >
          <LayoutGrid className="w-4 h-4" />
          <span>{langSb.mobileDecks}</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenAddCard()}
          className="onigiri-btn-primary w-10 h-10 rounded-full flex items-center justify-center shadow cursor-pointer shrink-0"
          aria-label={langSb.addCard}
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onSelectTab('stats')}
          className="flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl cursor-pointer"
          style={{ color: activeTab === 'stats' ? 'var(--accent-color)' : undefined }}
        >
          <BarChart2 className="w-4 h-4" />
          <span>{langSb.mobileStats}</span>
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl cursor-pointer"
        >
          <Settings className="w-4 h-4" />
          <span>{langSb.mobileSettings}</span>
        </button>
      </nav>

      {mobileDecksDrawer && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-black/60 p-3 backdrop-blur-xs flex"
          onClick={() => setMobileDecksDrawer(false)}
        >
          <div className="h-full w-[88vw] max-w-[330px] relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setMobileDecksDrawer(false)}
              className="absolute top-3 right-3 z-40 w-7 h-7 rounded-full border flex items-center justify-center shadow cursor-pointer"
              style={{ background: 'var(--bg)', borderColor: 'var(--border-glass)' }}
              aria-label="Fechar barra lateral"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            {sidebarInner}
          </div>
        </div>
      )}

      {/* Fixed Viewport-Clamped Deck Context Menu */}
      {deckMenu &&
        (() => {
          const { node } = deckMenu;
          const pos = clampMenuPosition(deckMenu.x, deckMenu.y, 230, 420);
          return (
            <div
              ref={deckMenuRef}
              className="oni-modal-card fixed z-[80] w-[228px] p-1.5 text-xs space-y-0.5 shadow-2xl"
              style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="px-2.5 py-1 text-[10.5px] font-semibold truncate opacity-65 border-b mb-1"
                style={{ borderColor: 'var(--surface-divider)' }}
              >
                {node.deck.name}
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeckMenu(null);
                  onStartStudy(node.deck.id);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left font-semibold cursor-pointer"
              >
                <span>▶ {langSb.studyNow}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeckMenu(null);
                  onOpenDeckOptions(node.deck);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>{langSb.deckOptions}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeckMenu(null);
                  onOpenIconPicker(node.deck);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Smile className="w-3.5 h-3.5" />
                <span>{langSb.iconEmoji}</span>
              </button>
              {!node.deck.isFiltered && (
                <button
                  type="button"
                  onClick={() => {
                    setDeckMenu(null);
                    onOpenShareDeck(node.deck);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{langSb.shareLink}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setDeckMenu(null);
                  onOpenCustomStudy(node.deck);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Filter className="w-3.5 h-3.5" />
                <span>{langSb.customStudy}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeckMenu(null);
                  onOpenAddCard(node.deck.id);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{langSb.addCard}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeckMenu(null);
                  onRenameDeck(node.deck);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{langSb.renameDeck}</span>
              </button>
              {!node.deck.isFiltered && (
                <button
                  type="button"
                  onClick={() => {
                    setDeckMenu(null);
                    onCreateSubdeck(node.deck.name);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>{langSb.createSubdeck}</span>
                </button>
              )}
              {node.depth > 0 && !node.deck.isFiltered && (
                <button
                  type="button"
                  onClick={() => {
                    setDeckMenu(null);
                    onReparentDeck(node.deck.id, null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <CornerLeftUp className="w-3.5 h-3.5" />
                  <span>{langSb.moveToRoot}</span>
                </button>
              )}
              {(node.counts.buriedCount || 0) > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDeckMenu(null);
                    onUnburyDeck(node.deck.id);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <span>{langSb.unbury} ({node.counts.buriedCount})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setDeckMenu(null);
                  onToggleFavoriteDeck(node.deck);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Star className="w-3.5 h-3.5" />
                <span>{node.deck.favorite ? langSb.unfavorite : langSb.favorite}</span>
              </button>
              {markers.length > 0 && (
                <div className="px-2 py-1 space-y-1">
                  <div className="text-[10px] uppercase opacity-55">Marcadores</div>
                  <div className="flex flex-wrap gap-1">
                    {markers.map((mk) => {
                      const activeMk = mk.deckIds.includes(node.deck.id);
                      return (
                        <button
                          key={mk.id}
                          type="button"
                          onClick={() => toggleMarkerOnDeck(mk.id, node.deck.id)}
                          className="px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer"
                          style={{
                            background: activeMk ? colorWithAlpha(mk.color, 0.25) : 'var(--surface-input)',
                            color: activeMk ? mk.color : 'var(--fg-subtle)',
                          }}
                        >
                          {mk.icon} {mk.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {isAuthenticated && (
                <button
                  type="button"
                  onClick={() => {
                    setDeckMenu(null);
                    void downloadApkgExportApi(node.deck.id).catch((err) => {
                      console.error('[Sidebar] Export .apkg failed:', err);
                    });
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{langSb.exportApkg}</span>
                </button>
              )}
              <hr className="my-1 border-0 h-px" style={{ background: 'var(--surface-divider)' }} />
              <button
                type="button"
                onClick={() => {
                  setDeckMenu(null);
                  onDeleteDeck(node.deck);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-red-500/15 text-red-400 text-left cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{langSb.deleteDeck}</span>
              </button>
            </div>
          );
        })()}
    </>
  );
};
