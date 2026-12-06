import type React from 'react';
import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileUp,
  Flame,
  Folder,
  FolderPlus,
  Layers,
  Moon,
  MoreVertical,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Sun,
  X,
} from 'lucide-react';
import {
  buildDeckTree,
  createDefaultMobileSettings,
  type Card,
  type Deck,
  type DeckConfig,
  type DeckTreeNode,
  type ReviewLogEntry,
  type StudyDashboardStats,
  type UserSettings,
} from '@kortex/shared';
import { resolveMediaUrl } from '../lib/apiClient.js';
import { triggerHaptic } from '../lib/nativeBridge.js';

interface MobileHomeTabProps {
  decks: Deck[];
  cards: Card[];
  revlogs: ReviewLogEntry[];
  deckConfigs: DeckConfig[];
  settings: UserSettings;
  stats: StudyDashboardStats;
  isDark: boolean;
  isSyncing: boolean;
  isAuthenticated: boolean;
  dirtyCount: number;
  onToggleThemeMode: () => void;
  onTriggerSync: () => void;
  onOpenAuth: () => void;
  onStartStudy: (deckId?: string) => void;
  onOpenDeckSheet: (node: DeckTreeNode) => void;
  onOpenCustomStudy: (deck: Deck | null) => void;
  onOpenCreateDeck: () => void;
  onOpenApkgModal: () => void;
}

type DeckFilterChip = 'all' | 'due' | 'favorites' | 'filtered';

const EXPANDED_STORAGE_KEY = 'kortex_mobile_expanded_decks';

function loadExpandedIds(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(EXPANDED_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, boolean>;
  } catch {
    return {};
  }
}

export const MobileHomeTab: React.FC<MobileHomeTabProps> = ({
  decks,
  cards,
  revlogs,
  deckConfigs,
  settings,
  stats,
  isDark,
  isSyncing,
  isAuthenticated,
  dirtyCount,
  onToggleThemeMode,
  onTriggerSync,
  onOpenAuth,
  onStartStudy,
  onOpenDeckSheet,
  onOpenCustomStudy,
  onOpenCreateDeck,
  onOpenApkgModal,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterChip, setFilterChip] = useState<DeckFilterChip>('all');
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => loadExpandedIds());

  const hapticsIntensity =
    settings.mobileSettings?.hapticsIntensity ?? createDefaultMobileSettings().hapticsIntensity;

  const deckTree = useMemo(
    () =>
      buildDeckTree(decks, cards, Date.now(), {
        revlogs,
        deckConfigs,
        rolloverHour: settings.gamification.dayRolloverHour ?? 4,
      }),
    [decks, cards, revlogs, deckConfigs, settings.gamification.dayRolloverHour]
  );

  const summary = useMemo(() => {
    let totalNew = 0;
    let totalLearn = 0;
    let totalReview = 0;
    let favDueNode: DeckTreeNode | null = null;
    let firstDueNode: DeckTreeNode | null = null;

    const visitForRecommendation = (nodes: DeckTreeNode[]) => {
      for (const n of nodes) {
        const due = n.counts.newCount + n.counts.learningCount + n.counts.reviewCount;
        if (due > 0) {
          if (!firstDueNode) firstDueNode = n;
          if (n.deck.favorite && !favDueNode) favDueNode = n;
        }
        if (n.children.length > 0) visitForRecommendation(n.children);
      }
    };

    for (const root of deckTree) {
      totalNew += root.counts.newCount;
      totalLearn += root.counts.learningCount;
      totalReview += root.counts.reviewCount;
    }
    visitForRecommendation(deckTree);

    return {
      totalNew,
      totalLearn,
      totalReview,
      totalDue: totalNew + totalLearn + totalReview,
      recommendedNode: (favDueNode || firstDueNode) as DeckTreeNode | null,
    };
  }, [deckTree]);

  const toggleExpand = (deckId: string) => {
    setExpanded((prev) => {
      const current = prev[deckId] ?? true;
      const next = { ...prev, [deckId]: !current };
      try {
        localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const rows: Array<{ node: DeckTreeNode; forceFlat: boolean }> = [];

    const matchesNode = (node: DeckTreeNode): boolean => {
      const due = node.counts.newCount + node.counts.learningCount + node.counts.reviewCount;
      if (filterChip === 'due' && due <= 0) return false;
      if (filterChip === 'favorites' && !node.deck.favorite) return false;
      if (filterChip === 'filtered' && !node.deck.isFiltered) return false;
      if (q && !node.deck.name.toLowerCase().includes(q)) return false;
      return true;
    };

    const hasSearchOrNonDefaultFilter = Boolean(q) || filterChip !== 'all';

    const walk = (nodes: DeckTreeNode[]) => {
      for (const n of nodes) {
        if (hasSearchOrNonDefaultFilter) {
          if (matchesNode(n)) {
            rows.push({ node: n, forceFlat: true });
          }
          if (n.children.length > 0) walk(n.children);
        } else {
          rows.push({ node: n, forceFlat: false });
          const isOpen = expanded[n.deck.id] ?? true;
          if (n.children.length > 0 && isOpen) {
            walk(n.children);
          }
        }
      }
    };

    walk(deckTree);
    return rows;
  }, [deckTree, searchQuery, filterChip, expanded]);

  const dailyGoal = Math.max(1, settings.gamification.dailyTarget || 50);
  const dailyGoalPct = Math.min(100, Math.round((stats.studiedToday / dailyGoal) * 100));
  const greetingName = settings.userName || 'Estudante';

  return (
    <div className="px-4 pt-2 pb-6 space-y-4">
      {/* Compact Header */}
      <header className="kortex-mobile-safe-top flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/icon.svg"
            alt="Kortex"
            className="w-8 h-8 rounded-xl shrink-0"
          />
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60">
              {settings.appName || 'Kortex'}
            </div>
            <h1 className="text-base font-bold leading-tight truncate">
              Olá, {greetingName}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isAuthenticated) onTriggerSync();
              else onOpenAuth();
            }}
            aria-label={isAuthenticated ? 'Sincronizar agora' : 'Conectar conta'}
            className="relative h-9 px-3 rounded-full border text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            style={{
              background: 'var(--surface-glass)',
              borderColor: 'var(--border-glass)',
            }}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
              style={{ color: 'var(--accent-color)' }}
            />
            <span>{isAuthenticated ? (isSyncing ? 'Sync...' : 'Sync') : 'Offline'}</span>
            {isAuthenticated && dirtyCount > 0 && !isSyncing && (
              <span
                className="w-2 h-2 rounded-full"
                style={{ background: 'var(--accent-color)' }}
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              void triggerHaptic('light', hapticsIntensity);
              onToggleThemeMode();
            }}
            aria-label={isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
            className="w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer"
            style={{
              background: 'var(--surface-glass)',
              borderColor: 'var(--border-glass)',
            }}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Hero Study Today Card */}
      <section
        className="p-4 rounded-[24px] border shadow-lg space-y-3.5"
        style={{
          background: 'var(--surface-glass)',
          borderColor: 'var(--border-glass)',
          backdropFilter: 'blur(var(--surface-blur))',
          WebkitBackdropFilter: 'blur(var(--surface-blur))',
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider opacity-65">
              Meta de Hoje
            </div>
            <div className="text-2xl font-extrabold tracking-tight mt-0.5 tabular-nums">
              {summary.totalDue > 0 ? `${summary.totalDue} pendentes` : 'Tudo em dia! ✨'}
            </div>
          </div>

          <div
            className="px-2.5 py-1 rounded-full text-xs font-bold flex items-center gap-1 shrink-0"
            style={{
              background: 'color-mix(in srgb, var(--accent-color) 16%, transparent)',
              color: 'var(--accent-color)',
            }}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>{stats.currentStreakDays}d</span>
          </div>
        </div>

        {/* Due Breakdown Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="px-2.5 py-1 rounded-full text-[11px] font-bold tabular-nums"
            style={{ background: 'var(--new-bubble-bg)', color: 'var(--new-bubble-fg)' }}
          >
            {summary.totalNew} Novos
          </span>
          <span
            className="px-2.5 py-1 rounded-full text-[11px] font-bold tabular-nums"
            style={{ background: 'var(--learn-bubble-bg)', color: 'var(--learn-bubble-fg)' }}
          >
            {summary.totalLearn} Aprendendo
          </span>
          <span
            className="px-2.5 py-1 rounded-full text-[11px] font-bold tabular-nums"
            style={{ background: 'var(--review-bubble-bg)', color: 'var(--review-bubble-fg)' }}
          >
            {summary.totalReview} Revisar
          </span>
        </div>

        {/* Daily Progress Bar */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--fg-subtle)' }}>
            <span>Progresso diário</span>
            <span className="font-semibold tabular-nums">
              {stats.studiedToday} / {dailyGoal} ({dailyGoalPct}%)
            </span>
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--surface-input)' }}>
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${dailyGoalPct}%`, background: 'var(--accent-color)' }}
            />
          </div>
        </div>

        {/* Primary 1-Hand Study Button */}
        <button
          type="button"
          onClick={() => {
            void triggerHaptic('medium', hapticsIntensity);
            if (summary.totalDue > 0) {
              onStartStudy(summary.recommendedNode?.deck.id);
            } else {
              onOpenCustomStudy(deckTree[0]?.deck || null);
            }
          }}
          className="w-full min-h-[52px] px-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 shadow-md cursor-pointer active:scale-[0.99] transition-transform"
          style={{ background: 'var(--accent-color)', color: 'var(--accent-fg)' }}
        >
          {summary.totalDue > 0 ? (
            <>
              <Play className="w-4 h-4 fill-current" />
              <span className="truncate">
                {summary.recommendedNode
                  ? `Estudar · ${summary.recommendedNode.shortName}`
                  : (settings.studyNowLabel || 'Estudar Agora')}
              </span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>Estudo Personalizado</span>
            </>
          )}
        </button>
      </section>

      {/* Search & Filter Chips */}
      <section className="space-y-2.5">
        <div className="relative">
          <Search
            className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filtrar baralhos..."
            className="oni-input w-full pl-10 pr-9 py-2.5 text-sm rounded-2xl"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpar busca"
              className="w-7 h-7 rounded-full flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 opacity-70"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto kortex-no-scrollbar pb-0.5">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'due', label: 'Pendentes' },
              { id: 'favorites', label: 'Favoritos' },
              { id: 'filtered', label: 'Filtrados' },
            ] as Array<{ id: DeckFilterChip; label: string }>
          ).map((chip) => {
            const active = filterChip === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilterChip(chip.id)}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold border shrink-0 cursor-pointer transition-colors"
                style={
                  active
                    ? {
                        background: 'var(--accent-color)',
                        color: 'var(--accent-fg)',
                        borderColor: 'var(--accent-color)',
                      }
                    : {
                        background: 'var(--surface-glass)',
                        color: 'var(--fg-subtle)',
                        borderColor: 'var(--border-glass)',
                      }
                }
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Deck List */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-bold uppercase tracking-wider opacity-65">
            Seus Baralhos ({visibleRows.length})
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenApkgModal}
              className="text-[11px] font-semibold flex items-center gap-1 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>.apkg</span>
            </button>
            <button
              type="button"
              onClick={onOpenCreateDeck}
              className="text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              style={{ color: 'var(--accent-color)' }}
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Novo</span>
            </button>
          </div>
        </div>

        {visibleRows.length === 0 ? (
          <div
            className="p-6 rounded-[22px] border text-center space-y-3"
            style={{
              background: 'var(--surface-glass)',
              borderColor: 'var(--border-glass)',
            }}
          >
            <div className="text-sm font-bold">Nenhum baralho encontrado</div>
            <p className="text-xs opacity-70">
              {decks.length === 0
                ? 'Crie seu primeiro baralho ou importe um pacote .apkg do Anki.'
                : 'Tente outro termo ou troque o filtro acima.'}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={onOpenCreateDeck}
                className="px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                style={{ background: 'var(--accent-color)', color: 'var(--accent-fg)' }}
              >
                Criar Baralho
              </button>
              <button
                type="button"
                onClick={onOpenApkgModal}
                className="px-4 py-2.5 rounded-xl text-xs font-bold border cursor-pointer"
                style={{ borderColor: 'var(--border-glass)', background: 'var(--surface-subtle)' }}
              >
                Importar .apkg
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {visibleRows.map(({ node, forceFlat }) => {
              const { deck, counts, shortName, children, depth } = node;
              const due = counts.newCount + counts.learningCount + counts.reviewCount;
              const hasChildren = children.length > 0 && !forceFlat;
              const isExpanded = expanded[deck.id] ?? true;
              const indentPx = forceFlat ? 0 : Math.min(depth, 3) * 14;
              const hasImageIcon =
                Boolean(deck.icon) &&
                (deck.icon!.startsWith('/') ||
                  deck.icon!.startsWith('http') ||
                  deck.icon!.startsWith('data:'));

              return (
                <div
                  key={deck.id}
                  className="min-h-[60px] rounded-[20px] border flex items-center gap-1.5 pr-1.5 transition-transform active:scale-[0.995]"
                  style={{
                    marginLeft: `${indentPx}px`,
                    background: 'var(--surface-glass)',
                    borderColor: 'var(--border-glass)',
                  }}
                >
                  {hasChildren ? (
                    <button
                      type="button"
                      onClick={() => toggleExpand(deck.id)}
                      aria-label={isExpanded ? `Recolher ${shortName}` : `Expandir ${shortName}`}
                      className="w-9 h-12 flex items-center justify-center shrink-0 opacity-70 cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </button>
                  ) : (
                    <div className="w-3 shrink-0" />
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      void triggerHaptic('light', hapticsIntensity);
                      if (due > 0) onStartStudy(deck.id);
                      else onOpenDeckSheet(node);
                    }}
                    className="flex-1 min-w-0 py-3 flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {hasImageIcon ? (
                        <img
                          src={resolveMediaUrl(deck.icon!)}
                          alt=""
                          className="w-7 h-7 rounded-lg object-cover shrink-0"
                        />
                      ) : deck.icon ? (
                        <span className="text-lg leading-none shrink-0">{deck.icon}</span>
                      ) : deck.isFiltered ? (
                        <Layers
                          className="w-4 h-4 shrink-0"
                          style={{ color: 'var(--accent-color)' }}
                        />
                      ) : (
                        <Folder
                          className="w-4 h-4 shrink-0"
                          style={{ color: 'var(--icon-color)' }}
                        />
                      )}

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[14px] font-semibold truncate">{shortName}</span>
                          {deck.favorite && (
                            <Star
                              className="w-3 h-3 shrink-0 fill-current"
                              style={{ color: 'var(--star-color)' }}
                            />
                          )}
                        </div>
                        {(forceFlat && deck.name !== shortName) || counts.totalCards > 0 ? (
                          <div className="text-[11px] truncate" style={{ color: 'var(--fg-subtle)' }}>
                            {forceFlat && deck.name !== shortName
                              ? deck.name
                              : `${counts.totalCards} cartões`}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    {/* Due Pills */}
                    {settings.showRemainingCounts && (
                      <div className="flex items-center gap-1 shrink-0">
                        {counts.newCount > 0 && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums"
                            style={{
                              background: 'var(--new-bubble-bg)',
                              color: 'var(--new-bubble-fg)',
                            }}
                          >
                            {counts.newCount}
                          </span>
                        )}
                        {counts.learningCount > 0 && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums"
                            style={{
                              background: 'var(--learn-bubble-bg)',
                              color: 'var(--learn-bubble-fg)',
                            }}
                          >
                            {counts.learningCount}
                          </span>
                        )}
                        {counts.reviewCount > 0 && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums"
                            style={{
                              background: 'var(--review-bubble-bg)',
                              color: 'var(--review-bubble-fg)',
                            }}
                          >
                            {counts.reviewCount}
                          </span>
                        )}
                        {due === 0 && (
                          <CheckCircle2 className="w-4 h-4 opacity-40" />
                        )}
                      </div>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void triggerHaptic('light', hapticsIntensity);
                      onOpenDeckSheet(node);
                    }}
                    aria-label={`Ações para ${shortName}`}
                    className="w-10 h-11 rounded-2xl flex items-center justify-center shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
