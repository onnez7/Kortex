import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Award,
  CalendarClock,
  Clock,
  Command,
  Eye,
  EyeOff,
  FolderPlus,
  Gauge,
  Play,
  Settings,
  Sparkles,
  Star,
  TrendingUp,
  Upload,
  Zap,
} from 'lucide-react';
import {
  buildDeckTree,
  calculatePrepPlanPace,
  getLanguagePack,
  type BentoWidgetPlacement,
  type Card,
  type CompanionSpeciesId,
  type Deck,
  type DeckConfig,
  type DeckTreeNode,
  type FilteredDeckConfig,
  type HashiNote,
  type ReviewLogEntry,
  type StudyDashboardStats,
  type UIMode,
  type UserSettings,
} from '@kortex/shared';
import { resolveMediaUrl } from '../lib/apiClient.js';
import { DeckOverviewCard } from './DeckOverviewCard.js';
import { HeatmapWidget } from './HeatmapWidget.js';
import { KomeDashboard } from './KomeDashboard.js';

interface BentoDashboardProps {
  decks: Deck[];
  cards: Card[];
  revlogs?: ReviewLogEntry[];
  deckConfigs?: DeckConfig[];
  hashiNotes: HashiNote[];
  stats: StudyDashboardStats;
  settings: UserSettings;
  selectedDeckId: string | null;
  onSelectDeck: (deckId: string | null) => void;
  onStartStudy: (deckId?: string) => void;
  onOpenDeckOptions: (deck: Deck) => void;
  onOpenShareDeck: (deck: Deck) => void;
  onOpenCustomStudy: (deck: Deck | null) => void;
  onUpdateDeckDescription: (deck: Deck, description: string) => Promise<void>;
  onRebuildFilteredDeck: (deck: Deck) => Promise<void>;
  onEmptyFilteredDeck: (deckId: string) => Promise<void>;
  onUnburyDeck: (deckId: string) => Promise<void>;
  onOpenAddCard: (deckId?: string) => void;
  onOpenHashiNotes: () => void;
  onOpenPrepStation: () => void;
  onOpenGamesHub: () => void;
  onOpenCommandPalette: () => void;
  onQuickLaunchFiltered: (name: string, cfg: FilteredDeckConfig) => Promise<void>;
  onSavePinnedHashi: (content: string) => Promise<void>;
  onOpenApkgModal: () => void;
  onOpenSettings: () => void;
  onCreateDeck: () => void;
  onFilterInBrowser: (query: string) => void;
  onUpdateSettings: (next: UserSettings) => void;
  onOpenAuthOrSync: () => void;
  isAuthenticated: boolean;
}

function getNookRestaurantAsset(level: number, equippedSkin?: string): { src: string; label: string } {
  if (equippedSkin) {
    return { src: equippedSkin, label: 'Restaurante Personalizado' };
  }
  if (level >= 12) {
    return {
      src: '/assets/onigiri/nook/legendary_restaurant.webp',
      label: 'Santuário Lendário de Sushi',
    };
  }
  if (level >= 8) {
    return {
      src: '/assets/onigiri/nook/garden_palace_restaurant.webp',
      label: 'Palácio Jardim Kortex',
    };
  }
  if (level >= 5) {
    return {
      src: '/assets/onigiri/nook/matcha_delights.webp',
      label: 'Casa de Chá Matcha Delights',
    };
  }
  if (level >= 3) {
    return {
      src: '/assets/onigiri/nook/restaurant_i.webp',
      label: 'Restaurante Tradicional Nook',
    };
  }
  return {
    src: '/assets/onigiri/nook/onigiri_stand.webp',
    label: 'Barraca de Onigiri Artesanal',
  };
}

const COMPANION_SPECIES: Record<
  CompanionSpeciesId,
  { emoji: string; title: string; scene: string }
> = {
  'onigimon-kitsune': {
    emoji: '🦊',
    title: 'Kitsune Guardiã',
    scene: '/assets/wallpapers/mountain-dusk.svg',
  },
  'onigimon-tanuki': {
    emoji: '🦝',
    title: 'Tanuki Mestre',
    scene: '/assets/wallpapers/forest-sanctuary.svg',
  },
  'onigimon-neko': {
    emoji: '🐱',
    title: 'Maneki Neko',
    scene: '/assets/wallpapers/tokyo-twilight.svg',
  },
  'onigimon-shiba': {
    emoji: '🐕',
    title: 'Shiba Explorador',
    scene: '/assets/wallpapers/sakura-valley.svg',
  },
  'onigimon-ryu': {
    emoji: '🐉',
    title: 'Ryu Celeste',
    scene: '/assets/wallpapers/dreamy-clouds.svg',
  },
  'onigimon-panda': {
    emoji: '🐼',
    title: 'Panda Bambu Sábio',
    scene: '/assets/wallpapers/forest-sanctuary.svg',
  },
};

const MiniSparkline: React.FC<{
  values: number[];
  color: string;
  shape?: 'line' | 'area' | 'bars';
}> = ({ values, color, shape = 'line' }) => {
  if (!values || values.length < 2) return null;
  const max = Math.max(1, ...values);

  if (shape === 'bars') {
    const bw = 90 / values.length;
    return (
      <svg viewBox="0 0 100 28" className="w-20 h-6 overflow-visible opacity-90 shrink-0">
        {values.map((v, idx) => {
          const h = Math.max(2.5, (v / max) * 24);
          return (
            <rect
              key={idx}
              x={idx * (100 / values.length) + 1}
              y={26 - h}
              width={Math.max(4, bw - 2)}
              height={h}
              rx="2"
              fill={color}
            />
          );
        })}
      </svg>
    );
  }

  const ptsList = values.map((v, idx) => {
    const x = (idx / (values.length - 1)) * 100;
    const y = 26 - (v / max) * 22;
    return { x, y };
  });
  const pts = ptsList.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath =
    ptsList
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ') + ' L 100 28 L 0 28 Z';

  return (
    <svg viewBox="0 0 100 28" className="w-20 h-6 overflow-visible opacity-90 shrink-0">
      {shape === 'area' && <path d={areaPath} fill={color} fillOpacity="0.22" />}
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
};

export const BentoDashboard: React.FC<BentoDashboardProps> = ({
  decks,
  cards,
  revlogs,
  deckConfigs,
  hashiNotes,
  stats,
  settings,
  selectedDeckId,
  onSelectDeck,
  onStartStudy,
  onOpenDeckOptions,
  onOpenShareDeck,
  onOpenCustomStudy,
  onUpdateDeckDescription,
  onRebuildFilteredDeck,
  onEmptyFilteredDeck,
  onUnburyDeck,
  onOpenAddCard,
  onOpenHashiNotes,
  onOpenPrepStation,
  onOpenGamesHub,
  onOpenCommandPalette,
  onQuickLaunchFiltered,
  onSavePinnedHashi,
  onOpenApkgModal,
  onOpenSettings,
  onCreateDeck,
  onFilterInBrowser,
  onUpdateSettings,
}) => {
  const [organizingBento, setOrganizingBento] = useState(false);

  const lang = getLanguagePack(settings.language);
  const deckTree = useMemo(
    () =>
      buildDeckTree(decks, cards, Date.now(), {
        revlogs,
        deckConfigs,
        rolloverHour: settings.gamification.dayRolloverHour ?? 4,
      }),
    [decks, cards, revlogs, deckConfigs, settings.gamification.dayRolloverHour]
  );

  const findDeckNode = (nodes: DeckTreeNode[], targetId: string): DeckTreeNode | null => {
    for (const n of nodes) {
      if (n.deck.id === targetId) return n;
      const found = findDeckNode(n.children, targetId);
      if (found) return found;
    }
    return null;
  };

  const selectedDeckNode = useMemo(
    () => (selectedDeckId ? findDeckNode(deckTree, selectedDeckId) : null),
    [deckTree, selectedDeckId]
  );

  const setUiMode = (uiMode: UIMode) => {
    onUpdateSettings({ ...settings, uiMode });
  };

  // --- 1. DECK OVERVIEWER CARD (Authentic 1:1 Onigiri Overview) ---
  if (selectedDeckNode) {
    return (
      <DeckOverviewCard
        node={selectedDeckNode}
        cards={cards}
        settings={settings}
        onBack={() => onSelectDeck(null)}
        onSelectDeck={(deckId) => onSelectDeck(deckId)}
        onStartStudy={(deckId) => onStartStudy(deckId)}
        onOpenDeckOptions={onOpenDeckOptions}
        onOpenShareDeck={onOpenShareDeck}
        onOpenCustomStudy={(deck) => onOpenCustomStudy(deck)}
        onUpdateDeckDescription={onUpdateDeckDescription}
        onRebuildFilteredDeck={onRebuildFilteredDeck}
        onEmptyFilteredDeck={onEmptyFilteredDeck}
        onUnburyDeck={onUnburyDeck}
        onOpenAddCard={(deckId) => onOpenAddCard(deckId)}
        onFilterInBrowser={onFilterInBrowser}
      />
    );
  }

  // --- 2. SHIMA MODE (Centered Floating Deck Island) ---
  if (settings.uiMode === 'shima') {
    const renderShimaNodes = (nodes: DeckTreeNode[]): React.ReactNode =>
      nodes.map((node) => (
        <React.Fragment key={node.deck.id}>
          <div
            onClick={() =>
              settings.menuStyle?.komeSkipOverview
                ? onStartStudy(node.deck.id)
                : onSelectDeck(node.deck.id)
            }
            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-[var(--highlight-bg)] transition-colors cursor-pointer"
            style={{ paddingLeft: `${12 + node.depth * 18}px` }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {node.deck.icon && <span className="text-sm">{node.deck.icon}</span>}
              <span className="text-sm font-medium truncate">{node.shortName}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {node.counts.newCount > 0 && (
                <span className="oni-count-pill onigiri-pill-new">{node.counts.newCount}</span>
              )}
              {node.counts.learningCount > 0 && (
                <span className="oni-count-pill onigiri-pill-learn">{node.counts.learningCount}</span>
              )}
              {node.counts.reviewCount > 0 && (
                <span className="oni-count-pill onigiri-pill-review">{node.counts.reviewCount}</span>
              )}
            </div>
          </div>
          {node.children.length > 0 && renderShimaNodes(node.children)}
        </React.Fragment>
      ));

    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center p-4 sm:p-8 pb-24 md:pb-8">
        <div className="oni-sidebar-shell w-full max-w-[510px] max-h-[78vh] flex flex-col p-6 gap-4">
          <div className="flex items-center justify-between">
            <span className="oni-eyebrow !text-[12px]">SHIMA (島)</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setUiMode('classic')}
                className="px-2.5 py-1 rounded-lg text-[11px] hover:bg-[var(--highlight-bg)] cursor-pointer"
              >
                Kortex
              </button>
              <button
                type="button"
                onClick={onOpenCommandPalette}
                className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] opacity-75 hover:opacity-100 cursor-pointer"
                title="Paleta de Comandos (Ctrl+K)"
              >
                <Command className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onCreateDeck}
                className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] opacity-75 hover:opacity-100 cursor-pointer"
                title="Novo Baralho"
              >
                <FolderPlus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenApkgModal}
                className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] opacity-75 hover:opacity-100 cursor-pointer"
                title="Importar .apkg / CSV"
              >
                <Upload className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] opacity-75 hover:opacity-100 cursor-pointer"
                title="Configurações do Kortex"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto space-y-0.5 pr-1">
            {deckTree.length === 0 ? (
              <p className="text-xs opacity-65 text-center py-10">
                Importe um pacote .apkg ou crie seu primeiro baralho.
              </p>
            ) : (
              renderShimaNodes(deckTree)
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- 3. KOME (米) MODE (`things_theme` 2-Column Editorial Layout) ---
  if (settings.uiMode === 'kome') {
    return (
      <KomeDashboard
        decks={decks}
        cards={cards}
        deckTree={deckTree}
        stats={stats}
        settings={settings}
        onSelectDeck={onSelectDeck}
        onStartStudy={onStartStudy}
        onOpenSettings={onOpenSettings}
        onOpenCommandPalette={onOpenCommandPalette}
        onFilterInBrowser={onFilterInBrowser}
        onUpdateSettings={onUpdateSettings}
      />
    );
  }

  // --- 4. AUTHENTIC ONIGIRI MAIN DASHBOARD (Screenshot 1) ---
  const orderedWidgets = [...settings.bentoWidgets].sort((a, b) => a.order - b.order);
  const gam = settings.gamification;
  const ms = settings.menuStyle;
  const expressive = ms?.statsWidgetStyle === 'expressive';
  const statsShape = ms?.statsChartShape || 'line';
  const showStatIcons = Boolean(ms?.statsShowIcons) && expressive;
  const showStatUnits = ms?.statsShowUnits !== false;
  const showTrend7d = ms?.statsShowTrend7d !== false;
  const statWash = Boolean(ms?.statsAccentWash);
  const statFont = ms?.statsCustomFont || undefined;
  const statColorOverride = ms?.statsAccentColor || '';
  const greetingShowCard = Boolean(ms?.greetingShowCard);
  const greetingAlign = ms?.greetingAlign || 'left';
  const dailyGoal = Math.max(1, gam.dailyTarget || 50);
  const dailyPct = Math.min(100, Math.round((stats.studiedToday / dailyGoal) * 100));

  const calcTrendPct = (arr?: number[]): string | null => {
    if (!arr || arr.length < 2) return null;
    const prev = arr.slice(0, -1).reduce((a, b) => a + b, 0) / Math.max(1, arr.length - 1);
    const curr = arr[arr.length - 1];
    if (prev <= 0) return curr > 0 ? '+100%' : null;
    const diff = Math.round(((curr - prev) / prev) * 100);
    return `${diff >= 0 ? '+' : ''}${diff}%`;
  };

  const hasAnyReview =
    stats.studiedToday > 0 || stats.heatmap.some((d) => d.count > 0);
  const shownRetentionPct = hasAnyReview ? stats.trueRetentionPct : 0;
  const retentionStarsFilled = Math.max(
    0,
    Math.min(5, Math.round((shownRetentionPct / 100) * 5))
  );

  const currentFloorXp = 120 * Math.pow(Math.max(0, gam.nookLevel - 1), 2);
  const nextLevelXp = 120 * Math.pow(gam.nookLevel, 2);
  const xpPct = Math.min(
    100,
    Math.max(
      4,
      Math.round(((gam.nookXp - currentFloorXp) / Math.max(1, nextLevelXp - currentFloorXp)) * 100)
    )
  );

  const nookArt = getNookRestaurantAsset(gam.nookLevel, gam.equippedRestaurant);
  const compMeta = COMPANION_SPECIES[gam.companion.speciesId] || COMPANION_SPECIES['onigimon-kitsune'];
  const pinnedHashi = hashiNotes.find((h) => h.pinned && !h.trashedAt) || hashiNotes[0];

  const moveWidget = (id: BentoWidgetPlacement['id'], dir: -1 | 1) => {
    const copy = [...orderedWidgets];
    const idx = copy.findIndex((w) => w.id === id);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= copy.length) return;
    [copy[idx], copy[swapIdx]] = [copy[swapIdx], copy[idx]];
    onUpdateSettings({
      ...settings,
      bentoWidgets: copy.map((w, i) => ({ ...w, order: i })),
    });
  };

  const toggleWidgetVisibility = (id: BentoWidgetPlacement['id']) => {
    onUpdateSettings({
      ...settings,
      bentoWidgets: settings.bentoWidgets.map((w) =>
        w.id === id ? { ...w, visible: !w.visible } : w
      ),
    });
  };

  const cycleWidgetSpan = (id: BentoWidgetPlacement['id']) => {
    onUpdateSettings({
      ...settings,
      bentoWidgets: settings.bentoWidgets.map((w) =>
        w.id === id ? { ...w, colSpan: (((w.colSpan % 4) + 1) as 1 | 2 | 3 | 4) } : w
      ),
    });
  };

  const colSpanClass = (span: 1 | 2 | 3 | 4): string => {
    if (span === 4) return 'col-span-2 lg:col-span-4';
    if (span === 3) return 'col-span-2 lg:col-span-3';
    if (span === 2) return 'col-span-2 lg:col-span-2';
    return 'col-span-1 lg:col-span-1';
  };

  const renderTile = (w: BentoWidgetPlacement): React.ReactNode => {
    const statCardStyle: React.CSSProperties = {
      fontFamily: statFont,
      background: statWash
        ? `linear-gradient(135deg, var(--surface-glass), ${
            statColorOverride || 'var(--accent-color)'
          }1e)`
        : undefined,
    };

    switch (w.id) {
      case 'greeting': {
        if (settings.immersion?.focusMode) return null;
        const alignCls =
          greetingAlign === 'center'
            ? 'justify-center text-center'
            : greetingAlign === 'right'
              ? 'justify-end text-right'
              : 'justify-between text-left';
        const titleTxt = w.customTitle || settings.greetingTitle || lang.greetingDefault || 'Bem-vindo ao Kortex!';
        if (!greetingShowCard) {
          return (
            <div className={`pt-1 pb-1 flex items-center gap-3 ${alignCls}`}>
              <h1 className="text-[18px] font-semibold tracking-[-0.01em] truncate">{titleTxt}</h1>
            </div>
          );
        }
        return (
          <div className={`onigiri-card px-5 py-3.5 flex items-center gap-3 ${alignCls}`}>
            <span className="text-[16px] font-semibold tracking-tight truncate">{titleTxt}</span>
          </div>
        );
      }

      case 'studied_today': {
        const trend = expressive && showTrend7d ? calcTrendPct(stats.sparklines7d?.studied) : null;
        return (
          <div
            className="onigiri-card px-[20px] py-[19px] min-h-[144px] flex flex-col justify-between h-full"
            style={statCardStyle}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11.5px] font-medium tracking-[0.04em] uppercase opacity-90 flex items-center gap-1.5">
                {showStatIcons && <Activity className="w-3.5 h-3.5 opacity-75" />}
                <span>{w.customTitle || lang.stats.studied}</span>
              </div>
              {trend && (
                <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold opacity-80 inline-flex items-center gap-0.5" style={{ background: 'var(--highlight-bg)' }}>
                  <TrendingUp className="w-2.5 h-2.5" /> {trend}
                </span>
              )}
            </div>
            <div className="flex items-end justify-between gap-2 pt-4">
              <div className="flex items-baseline gap-1.5 text-[14.5px]">
                <span className="font-bold tabular-nums">{stats.studiedToday}</span>
                {showStatUnits && <span className="opacity-70 font-normal">cartões</span>}
              </div>
              {expressive && stats.sparklines7d && (
                <MiniSparkline
                  values={stats.sparklines7d.studied}
                  color={statColorOverride || 'var(--accent-color)'}
                  shape={statsShape}
                />
              )}
            </div>
          </div>
        );
      }

      case 'study_time': {
        const trend =
          expressive && showTrend7d ? calcTrendPct(stats.sparklines7d?.timeMinutes) : null;
        return (
          <div
            className="onigiri-card px-[20px] py-[19px] min-h-[144px] flex flex-col justify-between h-full"
            style={statCardStyle}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11.5px] font-medium tracking-[0.04em] uppercase opacity-90 flex items-center gap-1.5">
                {showStatIcons && <Clock className="w-3.5 h-3.5 opacity-75" />}
                <span>{w.customTitle || lang.stats.time}</span>
              </div>
              {trend && (
                <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold opacity-80" style={{ background: 'var(--highlight-bg)' }}>
                  {trend}
                </span>
              )}
            </div>
            <div className="flex items-end justify-between gap-2 pt-4">
              <div className="flex items-baseline gap-1.5 text-[14.5px]">
                <span className="font-bold tabular-nums">
                  {(stats.timeTodayMs / 60000).toFixed(1)}
                </span>
                {showStatUnits && <span className="opacity-70 font-normal">min</span>}
              </div>
              {expressive && stats.sparklines7d && (
                <MiniSparkline
                  values={stats.sparklines7d.timeMinutes}
                  color={statColorOverride || '#38bdf8'}
                  shape={statsShape}
                />
              )}
            </div>
          </div>
        );
      }

      case 'pace': {
        return (
          <div
            className="onigiri-card px-[20px] py-[19px] min-h-[144px] flex flex-col justify-between h-full"
            style={statCardStyle}
          >
            <div className="text-[11.5px] font-medium tracking-[0.04em] uppercase opacity-90 flex items-center gap-1.5">
              {showStatIcons && <Gauge className="w-3.5 h-3.5 opacity-75" />}
              <span>{w.customTitle || lang.stats.pace}</span>
            </div>
            <div className="flex items-end justify-between gap-2 pt-4">
              <div className="flex items-baseline gap-1.5 text-[14.5px]">
                <span className="font-bold tabular-nums">
                  {stats.paceSecondsPerCard > 0 ? stats.paceSecondsPerCard.toFixed(1) : '0.0'}
                </span>
                {showStatUnits && <span className="opacity-70 font-normal">s/cartão</span>}
              </div>
              {expressive && stats.sparklines7d && (
                <MiniSparkline
                  values={stats.sparklines7d.paceSeconds}
                  color={statColorOverride || '#f59e0b'}
                  shape={statsShape}
                />
              )}
            </div>
          </div>
        );
      }

      case 'retention':
        return (
          <div
            className="onigiri-card px-[20px] py-[19px] min-h-[144px] flex flex-col justify-between h-full"
            style={statCardStyle}
          >
            <div className="text-[11.5px] font-medium tracking-[0.04em] uppercase opacity-90 flex items-center gap-1.5">
              {showStatIcons && <Award className="w-3.5 h-3.5 opacity-75" />}
              <span>{w.customTitle || lang.stats.retention}</span>
            </div>
            <div className="pt-2 space-y-0.5">
              <div className="flex items-end justify-between gap-2">
                <span className="text-[14.5px] font-bold tabular-nums leading-tight">
                  {shownRetentionPct}
                  {showStatUnits ? '%' : ''}
                </span>
                {expressive && stats.sparklines7d && (
                  <MiniSparkline
                    values={stats.sparklines7d.retentionPct}
                    color={statColorOverride || '#4ade80'}
                    shape={statsShape}
                  />
                )}
              </div>
              {settings.menuStyle?.showRetentionStars !== false && (
                <div className="flex gap-0.5 text-[11px] leading-none">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <span
                      key={i}
                      style={{
                        color:
                          i <= retentionStarsFilled
                            ? 'var(--star-color)'
                            : 'var(--empty-star-color)',
                      }}
                    >
                      ★
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        );

      case 'heatmap':
        return (
          <HeatmapWidget
            heatmap={stats.heatmap}
            currentStreak={stats.currentStreakDays}
            longestStreak={stats.longestStreakDays}
            menuStyle={settings.menuStyle}
            onChangeRange={(r) =>
              onUpdateSettings({
                ...settings,
                menuStyle: { ...settings.menuStyle!, heatmapRange: r },
              })
            }
          />
        );

      case 'daily_special':
        return (
          <div className="onigiri-card p-[19px] flex flex-col justify-between h-full gap-3">
            <div className="flex items-center justify-between">
              <span className="oni-eyebrow">PRATO DO DIA</span>
              <span className="text-xs font-bold tabular-nums">{dailyPct}%</span>
            </div>
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 py-1">
              <img
                src="/assets/onigiri/nook/motivated_mochi.webp"
                alt="Mochi"
                className="w-16 h-16 object-contain drop-shadow"
              />
              <div className="text-xs opacity-80">
                <b>{stats.studiedToday}</b> / {dailyGoal} cartões
              </div>
            </div>
            <button
              type="button"
              onClick={() => onStartStudy(undefined)}
              className="onigiri-btn-primary w-full py-2.5 rounded-xl text-xs cursor-pointer"
            >
              {settings.studyNowLabel}
            </button>
          </div>
        );

      case 'nook_level':
        return (
          <div
            onClick={onOpenGamesHub}
            className="onigiri-card p-[19px] flex items-center justify-between gap-4 h-full cursor-pointer hover:border-[var(--accent-color)] transition-colors"
          >
            <div className="space-y-2 flex-1 min-w-0">
              <div className="oni-eyebrow">NOOK LEVEL · LOJA TAIYAKI</div>
              <div className="text-base font-bold truncate">
                Nv. {gam.nookLevel} · {nookArt.label}
              </div>
              <div
                className="h-2 rounded-full overflow-hidden"
                style={{ background: 'var(--surface-input)' }}
              >
                <div
                  className="h-full rounded-full"
                  style={{ width: `${xpPct}%`, background: 'var(--accent-color)' }}
                />
              </div>
              <div className="text-[11px] opacity-70">
                🪙 {gam.coins} moedas · Clique para abrir Jogos Kortex
              </div>
            </div>
            <img
              src={resolveMediaUrl(nookArt.src)}
              alt={nookArt.label}
              className="w-20 h-20 object-contain shrink-0 drop-shadow-md"
            />
          </div>
        );

      case 'companion':
        return (
          <div
            onClick={onOpenGamesHub}
            className="onigiri-card p-[19px] flex items-center justify-between gap-4 h-full cursor-pointer hover:border-[var(--accent-color)] transition-colors"
          >
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="oni-eyebrow">ONIGIMON COMPANION</div>
              <div className="text-base font-bold truncate">
                {compMeta.emoji} {gam.companion.nickname} · Nv. {gam.companion.level}
              </div>
              <div className="text-xs opacity-75">
                Humor {gam.companion.mood}% · HUD: {gam.reviewerHudMode || 'minimal'}
              </div>
            </div>
            <div
              className="w-24 h-16 rounded-xl bg-cover bg-center border flex items-center justify-center text-3xl shrink-0"
              style={{
                backgroundImage: `url("${compMeta.scene}")`,
                borderColor: 'var(--border)',
              }}
            >
              <span className="drop-shadow-md">{compMeta.emoji}</span>
            </div>
          </div>
        );

      case 'learner_breakdown': {
        const tot = Math.max(1, cards.length);
        const m = stats.maturityBreakdown;
        const colType = ms?.collectionChartType || 'bar';
        const mCols = {
          new: ms?.maturityColors?.new || '#60a5fa',
          learning: ms?.maturityColors?.learning || '#f87171',
          young: ms?.maturityColors?.young || '#4ade80',
          mature: ms?.maturityColors?.mature || '#2dd4bf',
        };
        const titleTxt = w.customTitle || 'PROGRESSO DA COLEÇÃO';

        if (colType === 'donut') {
          const r = 16;
          const circ = 2 * Math.PI * r;
          const segs = [
            { val: m.matureCards, col: mCols.mature, label: 'Maduros' },
            { val: m.youngCards, col: mCols.young, label: 'Jovens' },
            { val: m.learningCards, col: mCols.learning, label: 'Aprend.' },
            { val: m.newCards, col: mCols.new, label: 'Novos' },
          ];
          let acc = 0;
          return (
            <div className="onigiri-card p-[19px] flex flex-col justify-between gap-3 h-full">
              <div className="flex justify-between items-center">
                <span className="oni-eyebrow">{titleTxt}</span>
                <span className="text-xs opacity-70 tabular-nums">{cards.length} cartões</span>
              </div>
              <div className="flex items-center gap-4">
                <svg viewBox="0 0 42 42" className="w-16 h-16 -rotate-90 shrink-0">
                  <circle cx="21" cy="21" r={r} fill="none" stroke="var(--surface-input)" strokeWidth="6" />
                  {cards.length > 0 &&
                    segs.map((sg) => {
                      if (sg.val <= 0) return null;
                      const arc = (sg.val / tot) * circ;
                      const off = -acc;
                      acc += arc;
                      return (
                        <circle
                          key={sg.label}
                          cx="21"
                          cy="21"
                          r={r}
                          fill="none"
                          stroke={sg.col}
                          strokeWidth="6"
                          strokeDasharray={`${arc} ${circ}`}
                          strokeDashoffset={off}
                        />
                      );
                    })}
                </svg>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] flex-1">
                  {segs.map((sg) => (
                    <span key={sg.label} className="truncate">
                      <span style={{ color: sg.col }}>●</span> {sg.label}: <b>{sg.val}</b>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          );
        }

        if (colType === 'minimal') {
          return (
            <div className="onigiri-card p-[19px] flex flex-col justify-between gap-3 h-full">
              <div className="flex justify-between items-center">
                <span className="oni-eyebrow">{titleTxt}</span>
                <span className="text-xs opacity-70 tabular-nums">{cards.length}</span>
              </div>
              <div className="grid grid-cols-4 gap-2 text-center">
                <div>
                  <div className="font-bold text-base tabular-nums" style={{ color: mCols.new }}>{m.newCards}</div>
                  <div className="text-[10px] opacity-65">Novos</div>
                </div>
                <div>
                  <div className="font-bold text-base tabular-nums" style={{ color: mCols.learning }}>{m.learningCards}</div>
                  <div className="text-[10px] opacity-65">Aprend.</div>
                </div>
                <div>
                  <div className="font-bold text-base tabular-nums" style={{ color: mCols.young }}>{m.youngCards}</div>
                  <div className="text-[10px] opacity-65">Jovens</div>
                </div>
                <div>
                  <div className="font-bold text-base tabular-nums" style={{ color: mCols.mature }}>{m.matureCards}</div>
                  <div className="text-[10px] opacity-65">Maduros</div>
                </div>
              </div>
            </div>
          );
        }

        return (
          <div className="onigiri-card p-[19px] flex flex-col justify-between gap-3 h-full">
            <div className="flex justify-between items-center">
              <span className="oni-eyebrow">{titleTxt}</span>
              <span className="text-xs opacity-70 tabular-nums">{cards.length} cartões</span>
            </div>
            <div
              className="h-3 rounded-full overflow-hidden flex gap-0.5"
              style={{ background: 'var(--surface-input)' }}
            >
              <div style={{ width: `${(m.matureCards / tot) * 100}%`, background: mCols.mature }} title="Maduros" />
              <div style={{ width: `${(m.youngCards / tot) * 100}%`, background: mCols.young }} title="Jovens" />
              <div style={{ width: `${(m.learningCards / tot) * 100}%`, background: mCols.learning }} title="Aprendendo" />
              <div style={{ width: `${(m.newCards / tot) * 100}%`, background: mCols.new }} title="Novos" />
            </div>
            <div className="flex flex-wrap justify-between text-[11px] opacity-80">
              <span>Novos: {m.newCards}</span>
              <span>Aprend: {m.learningCards}</span>
              <span>Jovens: {m.youngCards}</span>
              <span>Maduros: {m.matureCards}</span>
            </div>
          </div>
        );
      }

      case 'ready_to_go':
        return (
          <div className="onigiri-card p-[19px] flex flex-col justify-between gap-3 h-full">
            <div className="oni-eyebrow flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              <span>PRONTO PARA ESTUDAR</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  void onQuickLaunchFiltered('Erros de Hoje', {
                    searchQuery: 'rated:1:1',
                    limit: 50,
                    sortOrder: 'random',
                    reschedule: false,
                  })
                }
                className="p-2.5 rounded-xl border hover:bg-[var(--highlight-bg)] text-left font-medium cursor-pointer"
                style={{ borderColor: 'var(--border)' }}
              >
                Revisar Erros Hoje
              </button>
              <button
                type="button"
                onClick={() =>
                  void onQuickLaunchFiltered('Sanguessugas', {
                    searchQuery: 'tag:leech',
                    limit: 50,
                    sortOrder: 'lapses_desc',
                    reschedule: false,
                  })
                }
                className="p-2.5 rounded-xl border hover:bg-[var(--highlight-bg)] text-left font-medium cursor-pointer"
                style={{ borderColor: 'var(--border)' }}
              >
                Sanguessugas
              </button>
            </div>
          </div>
        );

      case 'prep_station': {
        const firstPlan = settings.studyTools?.prepPlans?.[0];
        const pace = firstPlan ? calculatePrepPlanPace(firstPlan, cards, decks) : null;
        return (
          <div className="onigiri-card p-[19px] flex flex-col justify-between gap-2 h-full">
            <div className="flex justify-between items-center">
              <span className="oni-eyebrow flex items-center gap-1">
                <CalendarClock className="w-3.5 h-3.5" /> CENTRAL DE ESTUDOS
              </span>
              <button
                type="button"
                onClick={onOpenPrepStation}
                className="text-[11px] underline opacity-80 cursor-pointer"
              >
                Abrir Planos
              </button>
            </div>
            {firstPlan && pace ? (
              <div className="text-xs space-y-1">
                <div className="font-bold text-sm">{firstPlan.title}</div>
                <div className="opacity-80">
                  Faltam <b>{Math.max(0, pace.daysRemaining)}d</b> · Meta:{' '}
                  <b>{pace.requiredNewPerDay} novos/dia</b> ({pace.masteryPct}% dominado)
                </div>
              </div>
            ) : (
              <p className="text-xs opacity-65">
                Crie um plano de prova para calcular sua meta diária automática.
              </p>
            )}
          </div>
        );
      }

      case 'favorites': {
        const favs = decks.filter((d) => d.favorite);
        return (
          <div className="onigiri-card p-[19px] space-y-2.5 h-full">
            <div className="oni-eyebrow flex items-center gap-1">
              <Star className="w-3.5 h-3.5 text-amber-400" /> BARALHOS FAVORITOS
            </div>
            {favs.length === 0 ? (
              <p className="text-xs opacity-65">Marque baralhos como Favorito na barra lateral.</p>
            ) : (
              <div className="space-y-1">
                {favs.slice(0, 4).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onStartStudy(f.id)}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-xs font-medium cursor-pointer"
                  >
                    <span className="truncate">{f.name}</span>
                    <Play className="w-3 h-3 opacity-70" />
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      }

      case 'hashi_notes':
        return (
          <div className="onigiri-card p-[19px] flex flex-col justify-between gap-2 h-full">
            <div className="flex justify-between items-center">
              <span className="oni-eyebrow">NOTAS HASHI</span>
              <button
                type="button"
                onClick={onOpenHashiNotes}
                className="text-[11px] underline opacity-75 cursor-pointer"
              >
                Abrir Notas
              </button>
            </div>
            <textarea
              rows={2}
              defaultValue={pinnedHashi?.content || ''}
              onBlur={(e) => void onSavePinnedHashi(e.target.value)}
              placeholder="Digite um lembrete rápido aqui..."
              className="oni-input w-full p-2 text-xs"
            />
          </div>
        );

      case 'hexagon_land':
        return (
          <div
            onClick={onOpenGamesHub}
            className="onigiri-card p-[19px] flex items-center justify-between cursor-pointer"
          >
            <div>
              <div className="oni-eyebrow">HEXAGON LAND</div>
              <div className="font-bold text-sm mt-1">
                {(gam.hexTiles || []).length} territórios construídos na sua ilha
              </div>
            </div>
            <Sparkles className="w-6 h-6" style={{ color: 'var(--accent-color)' }} />
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div
      className="mx-auto pt-4 sm:pt-5 space-y-3.5 pb-24 md:pb-10 px-3 sm:px-6"
      style={{
        maxWidth: `${settings.menuStyle?.gridMaxWidthPx || 1080}px`,
      }}
    >
      {organizingBento && (
        <div
          className="onigiri-card p-4 space-y-2.5 text-xs border-2"
          style={{ borderColor: 'var(--accent-color)' }}
        >
          <div className="font-bold flex items-center justify-between">
            <span>Organizar Widgets do Menu Principal</span>
            <button
              type="button"
              onClick={() => setOrganizingBento(false)}
              className="onigiri-btn-primary px-3 py-1 rounded-lg cursor-pointer"
            >
              Concluir
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {orderedWidgets.map((w) => (
              <div
                key={w.id}
                className="px-2.5 py-1.5 rounded-xl border flex items-center gap-1.5"
                style={{ background: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  onClick={() => toggleWidgetVisibility(w.id)}
                  className="cursor-pointer"
                >
                  {w.visible ? (
                    <Eye className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5 opacity-45" />
                  )}
                </button>
                <span className="font-semibold">{w.id}</span>
                <button
                  type="button"
                  onClick={() => cycleWidgetSpan(w.id)}
                  className="px-1.5 py-0.5 rounded bg-black/20 text-[10px] cursor-pointer"
                >
                  {w.colSpan}x
                </button>
                <button
                  type="button"
                  onClick={() => moveWidget(w.id, -1)}
                  className="opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => moveWidget(w.id, 1)}
                  className="opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {orderedWidgets
          .filter((w) => w.visible)
          .map((w) => {
            const content = renderTile(w);
            if (!content) return null;
            return (
              <div
                key={w.id}
                className={`${colSpanClass(w.colSpan)} ${
                  w.rowSpan === 2 ? 'row-span-2' : ''
                }`}
              >
                {content}
              </div>
            );
          })}
      </div>
    </div>
  );
};
