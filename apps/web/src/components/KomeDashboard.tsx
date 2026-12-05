import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Command,
  Play,
  Plus,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  colorWithAlpha,
  type Card,
  type Deck,
  type DeckTreeNode,
  type KomeTaskItem,
  type StudyDashboardStats,
  type UserSettings,
} from '@kortex/shared';
import { HeatmapWidget } from './HeatmapWidget.js';

interface KomeDashboardProps {
  decks: Deck[];
  cards: Card[];
  deckTree: DeckTreeNode[];
  stats: StudyDashboardStats;
  settings: UserSettings;
  onSelectDeck: (deckId: string | null) => void;
  onStartStudy: (deckId?: string) => void;
  onOpenSettings: () => void;
  onOpenCommandPalette: () => void;
  onFilterInBrowser: (ankiQuery: string) => void;
  onUpdateSettings: (next: UserSettings) => void;
}

const PT_WEEK_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export const KomeDashboard: React.FC<KomeDashboardProps> = ({
  cards,
  deckTree,
  stats,
  settings,
  onSelectDeck,
  onStartStudy,
  onOpenSettings,
  onOpenCommandPalette,
  onFilterInBrowser,
  onUpdateSettings,
}) => {
  const [collapsedDecks, setCollapsedDecks] = useState<Record<string, boolean>>({});
  const [newTaskText, setNewTaskText] = useState('');

  const kome = settings.komeSettings || {
    heroMetric: 'due' as const,
    showActiveDonut: true,
    showTasks: true,
    showRecentProgress: true,
    showWeeklyAreaChart: true,
    showHeatmap: true,
    singleDeckHero: false,
    tasks: [],
    activeCardColors: {
      new: '#60a5fa',
      learning: '#fb923c',
      relearning: '#f87171',
      young: '#4ade80',
      mature: '#2dd4bf',
    },
    sidebarOpacityPct: 96,
    sidebarBlurPx: 12,
    decksOpacityPct: 96,
    decksBlurPx: 12,
    widgetsOpacityPct: 96,
    widgetsBlurPx: 12,
  };

  const updateKome = (patch: Partial<typeof kome>) => {
    onUpdateSettings({
      ...settings,
      komeSettings: {
        ...kome,
        ...patch,
      },
    });
  };

  // Aggregate due, new, learning across root deck tree nodes
  const heroTotals = useMemo(() => {
    let newCount = 0;
    let learningCount = 0;
    let reviewCount = 0;
    for (const root of deckTree) {
      newCount += root.counts.newCount;
      learningCount += root.counts.learningCount;
      reviewCount += root.counts.reviewCount;
    }
    return {
      due: newCount + learningCount + reviewCount,
      new: newCount,
      learning: learningCount,
    };
  }, [deckTree]);

  // 5-state Active Cards breakdown for interactive Kome Donut (`things_theme`)
  const activeBreakdown = useMemo(() => {
    const active = cards.filter((c) => !c.deleted && !c.suspended);
    let newCnt = 0;
    let learnCnt = 0;
    let relearnCnt = 0;
    let youngCnt = 0;
    let matureCnt = 0;
    for (const c of active) {
      if (c.state === 0) newCnt++;
      else if (c.state === 1) learnCnt++;
      else if (c.state === 3) relearnCnt++;
      else if (c.state === 2) {
        if (c.scheduledDays >= 21) matureCnt++;
        else youngCnt++;
      }
    }
    const colors = kome.activeCardColors;
    return [
      { key: 'new', label: 'Novos', count: newCnt, color: colors.new, query: 'is:new -is:suspended' },
      {
        key: 'learning',
        label: 'Aprendendo',
        count: learnCnt,
        color: colors.learning,
        query: 'is:learn -is:review -is:suspended',
      },
      {
        key: 'relearning',
        label: 'Reaprendendo',
        count: relearnCnt,
        color: colors.relearning,
        query: 'is:learn is:review -is:suspended',
      },
      {
        key: 'young',
        label: 'Jovens',
        count: youngCnt,
        color: colors.young,
        query: 'is:review prop:ivl<21 -is:suspended',
      },
      {
        key: 'mature',
        label: 'Maduros',
        count: matureCnt,
        color: colors.mature,
        query: 'is:review prop:ivl>=21 -is:suspended',
      },
    ];
  }, [cards, kome.activeCardColors]);

  const totalActiveCards = useMemo(
    () => activeBreakdown.reduce((acc, s) => acc + s.count, 0),
    [activeBreakdown]
  );

  // Last 7 days area chart points from `stats.heatmap`
  const weeklySeries = useMemo(() => {
    const map = new Map(stats.heatmap.map((d) => [d.date, d.count]));
    const out: Array<{ label: string; date: string; count: number }> = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      out.push({
        label: PT_WEEK_SHORT[d.getDay()],
        date: iso,
        count: map.get(iso) || 0,
      });
    }
    return out;
  }, [stats.heatmap]);

  const dailyGoal = Math.max(1, settings.gamification.dailyTarget || 50);
  const weeklyGoal = Math.max(1, settings.gamification.weeklyTarget || dailyGoal * 7);
  const dailyPct = Math.min(100, Math.round((stats.studiedToday / dailyGoal) * 100));
  const weeklyPct = Math.min(100, Math.round((stats.studiedThisWeek / weeklyGoal) * 100));

  const widgetSurfaceStyle: React.CSSProperties = {
    background: `color-mix(in srgb, var(--surface-glass) ${kome.widgetsOpacityPct}%, transparent)`,
    backdropFilter: `blur(${kome.widgetsBlurPx}px)`,
    WebkitBackdropFilter: `blur(${kome.widgetsBlurPx}px)`,
  };

  const deckSurfaceStyle: React.CSSProperties = {
    background: `color-mix(in srgb, var(--surface-glass) ${kome.decksOpacityPct}%, transparent)`,
    backdropFilter: `blur(${kome.decksBlurPx}px)`,
    WebkitBackdropFilter: `blur(${kome.decksBlurPx}px)`,
  };

  const heroValue =
    kome.heroMetric === 'new'
      ? heroTotals.new
      : kome.heroMetric === 'learning'
        ? heroTotals.learning
        : heroTotals.due;

  const heroSubtitle =
    kome.heroMetric === 'new'
      ? 'cartões novos disponíveis'
      : kome.heroMetric === 'learning'
        ? 'cartões em aprendizagem'
        : 'cartões pendentes para hoje';

  // Top priority deck for `Single Deck Hero`
  const primaryHeroDeck = useMemo(() => {
    if (deckTree.length === 0) return null;
    const sorted = [...deckTree].sort((a, b) => {
      const da = a.counts.newCount + a.counts.learningCount + a.counts.reviewCount;
      const db = b.counts.newCount + b.counts.learningCount + b.counts.reviewCount;
      return db - da;
    });
    return sorted[0];
  }, [deckTree]);

  const addTask = () => {
    const trimmed = newTaskText.trim();
    if (!trimmed) return;
    const nextItem: KomeTaskItem = {
      id: `kt_${Date.now().toString(36)}`,
      text: trimmed,
      done: false,
      createdAt: Date.now(),
    };
    updateKome({ tasks: [...(kome.tasks || []), nextItem] });
    setNewTaskText('');
  };

  const toggleTask = (id: string) => {
    updateKome({
      tasks: (kome.tasks || []).map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
    });
  };

  const removeTask = (id: string) => {
    updateKome({
      tasks: (kome.tasks || []).filter((t) => t.id !== id),
    });
  };

  const dense = settings.menuStyle?.komeDensity === 'compact';

  const renderEditorialDeckRows = (nodes: DeckTreeNode[]): React.ReactNode =>
    nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const isCollapsed = Boolean(collapsedDecks[node.deck.name]);
      const masteredRatio =
        node.counts.totalCards > 0
          ? Math.min(
              100,
              Math.round(
                ((node.counts.matureCards + node.counts.youngCards * 0.5) /
                  node.counts.totalCards) *
                  100
              )
            )
          : 0;
      const marker = (settings.sidebarStyle?.markers || []).find((m) =>
        m.deckIds.includes(node.deck.id)
      );

      return (
        <React.Fragment key={node.deck.id}>
          <div
            className={`grid grid-cols-[1fr_84px_44px_48px_48px] items-center gap-2 ${
              dense ? 'py-1.5' : 'py-2.5'
            } px-2.5 rounded-xl hover:bg-[var(--surface-subtle)] transition-colors`}
          >
            <div
              className="flex items-center gap-2 min-w-0"
              style={{ paddingLeft: `${node.depth * 18}px` }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedDecks((p) => ({
                      ...p,
                      [node.deck.name]: !p[node.deck.name],
                    }))
                  }
                  className="opacity-65 hover:opacity-100 cursor-pointer"
                >
                  {isCollapsed ? (
                    <ChevronRight className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-3.5 text-center text-xs">{node.deck.icon}</span>
              )}

              <button
                type="button"
                onClick={() =>
                  settings.menuStyle?.komeSkipOverview
                    ? onStartStudy(node.deck.id)
                    : onSelectDeck(node.deck.id)
                }
                className="text-left text-[14px] font-medium truncate hover:underline underline-offset-4 cursor-pointer"
              >
                {node.shortName}
              </button>

              {marker && (
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold shrink-0"
                  style={{
                    background: colorWithAlpha(marker.color, 0.18),
                    color: marker.color,
                  }}
                >
                  {marker.icon} {marker.name}
                </span>
              )}
            </div>

            <div className="px-1">
              <div
                className="h-1.5 rounded-full overflow-hidden"
                style={{ background: 'var(--surface-input)' }}
              >
                <div
                  className="h-full rounded-full"
                  style={{ width: `${masteredRatio}%`, background: 'var(--accent-color)' }}
                />
              </div>
            </div>

            <div
              className="text-right text-xs font-semibold tabular-nums"
              style={{ color: kome.activeCardColors.new }}
            >
              {node.counts.newCount || '—'}
            </div>
            <div
              className="text-right text-xs font-semibold tabular-nums"
              style={{ color: kome.activeCardColors.learning }}
            >
              {node.counts.learningCount || '—'}
            </div>
            <div
              className="text-right text-xs font-semibold tabular-nums"
              style={{ color: kome.activeCardColors.young }}
            >
              {node.counts.reviewCount || '—'}
            </div>
          </div>
          {hasChildren && !isCollapsed && renderEditorialDeckRows(node.children)}
        </React.Fragment>
      );
    });

  // Donut SVG geometry (`r = 46`, `C = 289.026`)
  const donutRadius = 46;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let cumulativeArc = 0;

  // Weekly Area SVG geometry
  const maxWeekVal = Math.max(10, ...weeklySeries.map((s) => s.count));
  const areaPoints = weeklySeries.map((s, idx) => {
    const x = (idx / Math.max(1, weeklySeries.length - 1)) * 300;
    const y = 92 - (s.count / maxWeekVal) * 74;
    return { x, y, ...s };
  });
  const linePath = areaPoints
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L 300 96 L 0 96 Z`;

  return (
    <div
      className="mx-auto py-6 px-4 sm:px-8 pb-24 md:pb-10 space-y-5"
      style={{ maxWidth: `${settings.menuStyle?.gridMaxWidthPx || 1160}px` }}
    >
      {/* Editorial Top Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-2.5">
          <span className="text-xl font-bold tracking-tight" style={{ color: 'var(--accent-color)' }}>
            米
          </span>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">
              {settings.greetingTitle || 'Para Hoje'}
            </h1>
            <p className="text-[11.5px] opacity-65">
              Painel Editorial Kome · Estudados hoje: <b>{stats.studiedToday}</b>/{dailyGoal}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="px-3 py-1.5 rounded-xl border text-xs inline-flex items-center gap-1.5 hover:bg-[var(--highlight-bg)] cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            <Command className="w-3.5 h-3.5" />
            <span>Comandos</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="p-2 rounded-xl border hover:bg-[var(--highlight-bg)] cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
            title="Configurações Kome & Kortex"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Authentic 2-Column `things_theme` Kome Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-5 items-start">
        {/* ==================== LEFT COLUMN ==================== */}
        <div className="space-y-4">
          {/* 1. Giant Hero `Para Hoje` Card */}
          <div className="onigiri-card p-6 space-y-4" style={widgetSurfaceStyle}>
            <div className="flex items-center justify-between gap-2">
              <span className="oni-eyebrow flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent-color)' }} />
                <span>PARA HOJE</span>
              </span>

              <div
                className="inline-flex items-center p-0.5 rounded-full text-[11px]"
                style={{ background: 'var(--surface-input)' }}
              >
                {(
                  [
                    { id: 'due', label: 'Pendentes' },
                    { id: 'new', label: 'Novos' },
                    { id: 'learning', label: 'Aprend.' },
                  ] as const
                ).map((m) => {
                  const active = kome.heroMetric === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => updateKome({ heroMetric: m.id })}
                      className="px-2.5 py-0.5 rounded-full transition-colors cursor-pointer"
                      style={{
                        background: active ? 'var(--highlight-bg)' : 'transparent',
                        color: active ? 'var(--fg)' : 'var(--fg-subtle)',
                        fontWeight: active ? 600 : 400,
                      }}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-end justify-between gap-4 pt-1">
              <div>
                <div className="text-5xl font-bold tracking-tight tabular-nums leading-none">
                  {heroValue}
                </div>
                <div className="text-xs opacity-65 mt-2">{heroSubtitle}</div>
              </div>

              {settings.menuStyle?.komeShowHeroRing !== false && (
                <div className="relative w-14 h-14 flex items-center justify-center shrink-0">
                  <svg className="w-full h-full -rotate-90" viewBox="0 0 56 56">
                    <circle
                      cx="28"
                      cy="28"
                      r="23"
                      fill="none"
                      stroke="var(--surface-input)"
                      strokeWidth="4.5"
                    />
                    <circle
                      cx="28"
                      cy="28"
                      r="23"
                      fill="none"
                      stroke="var(--accent-color)"
                      strokeWidth="4.5"
                      strokeDasharray={`${(dailyPct / 100) * 144.5} 144.5`}
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="absolute text-[11px] font-bold tabular-nums">{dailyPct}%</span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onStartStudy(undefined)}
              className="onigiri-btn-primary w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{settings.studyNowLabel || 'Estudar Agora'}</span>
            </button>
          </div>

          {/* 2. Interactive `Cartões Ativos` 5-State Donut */}
          {kome.showActiveDonut && (
            <div className="onigiri-card p-5 space-y-4" style={widgetSurfaceStyle}>
              <div className="flex items-center justify-between">
                <span className="oni-eyebrow">CARTÕES ATIVOS</span>
                <span className="text-[11px] opacity-65">Clique para filtrar no Painel</span>
              </div>

              <div className="flex items-center gap-5">
                <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
                  <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                    <circle
                      cx="60"
                      cy="60"
                      r={donutRadius}
                      fill="none"
                      stroke="var(--surface-input)"
                      strokeWidth="13"
                    />
                    {totalActiveCards > 0 &&
                      activeBreakdown.map((seg) => {
                        if (seg.count <= 0) return null;
                        const arc = (seg.count / totalActiveCards) * donutCircumference;
                        const offset = -cumulativeArc;
                        cumulativeArc += arc;
                        return (
                          <circle
                            key={seg.key}
                            cx="60"
                            cy="60"
                            r={donutRadius}
                            fill="none"
                            stroke={seg.color}
                            strokeWidth="13"
                            strokeDasharray={`${Math.max(1, arc - 1.5)} ${donutCircumference}`}
                            strokeDashoffset={offset}
                            className="cursor-pointer transition-opacity hover:opacity-80"
                            onClick={() => onFilterInBrowser(seg.query)}
                          >
                            <title>
                              {seg.label}: {seg.count} cartões (clique para abrir no Painel)
                            </title>
                          </circle>
                        );
                      })}
                  </svg>
                  <div className="absolute text-center pointer-events-none">
                    <div className="text-base font-bold tabular-nums leading-none">
                      {totalActiveCards}
                    </div>
                    <div className="text-[9.5px] opacity-60 mt-0.5">ativos</div>
                  </div>
                </div>

                <div className="flex-1 space-y-1.5 text-xs">
                  {activeBreakdown.map((seg) => {
                    const pct =
                      totalActiveCards > 0 ? Math.round((seg.count / totalActiveCards) * 100) : 0;
                    return (
                      <button
                        key={seg.key}
                        type="button"
                        onClick={() => onFilterInBrowser(seg.query)}
                        className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer text-left"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ background: seg.color }}
                          />
                          <span className="truncate">{seg.label}</span>
                        </span>
                        <span className="tabular-nums opacity-80 font-medium shrink-0">
                          {seg.count} <span className="opacity-55 text-[10px]">({pct}%)</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* 3. Synchronized Checklist `Tarefas (Tasks)` */}
          {kome.showTasks && (
            <div className="onigiri-card p-5 space-y-3.5" style={widgetSurfaceStyle}>
              <div className="flex items-center justify-between">
                <span className="oni-eyebrow flex items-center gap-1.5">
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>TAREFAS DE ESTUDO</span>
                </span>
                <span className="text-[11px] opacity-65 tabular-nums">
                  {(kome.tasks || []).filter((t) => t.done).length}/{(kome.tasks || []).length}
                </span>
              </div>

              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                {(kome.tasks || []).length === 0 ? (
                  <p className="text-xs opacity-60 py-2">
                    Adicione metas rápidas para sua sessão de hoje.
                  </p>
                ) : (
                  (kome.tasks || []).map((task) => (
                    <div
                      key={task.id}
                      className="group flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl hover:bg-[var(--surface-subtle)] text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => toggleTask(task.id)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span
                          className="w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors"
                          style={{
                            borderColor: task.done ? 'var(--accent-color)' : 'var(--border)',
                            background: task.done ? 'var(--accent-color)' : 'transparent',
                            color: 'var(--accent-fg)',
                          }}
                        >
                          {task.done && <Check className="w-3 h-3 stroke-[2.5]" />}
                        </span>
                        <span className={`truncate ${task.done ? 'line-through opacity-50' : ''}`}>
                          {task.text}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeTask(task.id)}
                        className="opacity-0 group-hover:opacity-70 hover:!opacity-100 p-1 rounded cursor-pointer"
                        title="Remover tarefa"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="flex items-center gap-1.5 pt-0.5">
                <input
                  type="text"
                  value={newTaskText}
                  onChange={(e) => setNewTaskText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addTask();
                  }}
                  placeholder="Nova tarefa..."
                  className="oni-input flex-1 h-8 px-3 text-xs"
                />
                <button
                  type="button"
                  onClick={addTask}
                  className="h-8 w-8 rounded-xl flex items-center justify-center onigiri-btn-primary cursor-pointer shrink-0"
                  title="Adicionar tarefa"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* 4. Recent Progress Bars */}
          {kome.showRecentProgress && (
            <div className="onigiri-card p-5 space-y-3" style={widgetSurfaceStyle}>
              <div className="oni-eyebrow">PROGRESSO RECENTE</div>
              {[
                {
                  label: 'Meta de Hoje',
                  valText: `${stats.studiedToday}/${dailyGoal}`,
                  pct: dailyPct,
                  color: 'var(--accent-color)',
                },
                {
                  label: 'Meta Semanal',
                  valText: `${stats.studiedThisWeek}/${weeklyGoal}`,
                  pct: weeklyPct,
                  color: kome.activeCardColors.young,
                },
                {
                  label: 'Retenção FSRS',
                  valText: `${stats.trueRetentionPct}%`,
                  pct: Math.min(100, Math.max(0, stats.trueRetentionPct)),
                  color: kome.activeCardColors.mature,
                },
              ].map((bar) => (
                <div key={bar.label} className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="opacity-80">{bar.label}</span>
                    <span className="font-semibold tabular-nums">{bar.valText}</span>
                  </div>
                  <div
                    className="h-2 rounded-full overflow-hidden"
                    style={{ background: 'var(--surface-input)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${bar.pct}%`, background: bar.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ==================== RIGHT COLUMN ==================== */}
        <div className="space-y-4 min-w-0">
          {/* Optional `Single Deck Hero` spotlight */}
          {kome.singleDeckHero && primaryHeroDeck && (
            <div
              className="onigiri-card p-6 flex flex-wrap items-center justify-between gap-4 border-l-4"
              style={{ ...deckSurfaceStyle, borderLeftColor: 'var(--accent-color)' }}
            >
              <div className="space-y-1">
                <div className="oni-eyebrow">FOCO PRINCIPAL · SINGLE DECK HERO</div>
                <div className="text-xl font-bold flex items-center gap-2">
                  {primaryHeroDeck.deck.icon && <span>{primaryHeroDeck.deck.icon}</span>}
                  <span>{primaryHeroDeck.shortName}</span>
                </div>
                <div className="text-xs opacity-75 flex items-center gap-3">
                  <span>Novos: {primaryHeroDeck.counts.newCount}</span>
                  <span>Aprend.: {primaryHeroDeck.counts.learningCount}</span>
                  <span>Revisões: {primaryHeroDeck.counts.reviewCount}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onStartStudy(primaryHeroDeck.deck.id)}
                className="onigiri-btn-primary px-5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Estudar Baralho</span>
              </button>
            </div>
          )}

          {/* Clean Editorial Deck Tree */}
          <div className="onigiri-card p-5" style={deckSurfaceStyle}>
            <div
              className="grid grid-cols-[1fr_84px_44px_48px_48px] items-center gap-2 pb-2.5 mb-2 border-b px-2.5 oni-eyebrow !text-[10px]"
              style={{ borderColor: 'var(--surface-divider)' }}
            >
              <span>BARALHO</span>
              <span>DOMÍNIO</span>
              <span className="text-right">NOVO</span>
              <span className="text-right">APREND</span>
              <span className="text-right">HOJE</span>
            </div>
            {deckTree.length === 0 ? (
              <p className="text-xs opacity-60 text-center py-8">
                Nenhum baralho encontrado. Importe um arquivo .apkg ou crie seu primeiro baralho.
              </p>
            ) : (
              <div className="space-y-0.5">{renderEditorialDeckRows(deckTree)}</div>
            )}
          </div>

          {/* Weekly Reviews Smooth Area Chart */}
          {kome.showWeeklyAreaChart && (
            <div className="onigiri-card p-5 space-y-3" style={widgetSurfaceStyle}>
              <div className="flex items-center justify-between">
                <span className="oni-eyebrow">REVISÕES SEMANAIS</span>
                <span className="text-xs font-semibold tabular-nums opacity-80">
                  {stats.studiedThisWeek} revisões nos últimos 7 dias
                </span>
              </div>

              <div className="w-full pt-1">
                <svg viewBox="0 0 300 112" className="w-full h-32 overflow-visible">
                  <defs>
                    <linearGradient id="komeWeeklyGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent-color)" stopOpacity="0.38" />
                      <stop offset="100%" stopColor="var(--accent-color)" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>
                  <path d={areaPath} fill="url(#komeWeeklyGrad)" />
                  <path
                    d={linePath}
                    fill="none"
                    stroke="var(--accent-color)"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {areaPoints.map((p) => (
                    <g key={p.date}>
                      <circle cx={p.x} cy={p.y} r="3.2" fill="var(--accent-color)">
                        <title>
                          {p.date}: {p.count} revisões
                        </title>
                      </circle>
                      <text
                        x={p.x}
                        y="109"
                        textAnchor="middle"
                        fontSize="8.5"
                        fill="var(--fg-subtle)"
                      >
                        {p.label}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
            </div>
          )}

          {/* Kome Heatmap */}
          {kome.showHeatmap && (
            <div style={widgetSurfaceStyle} className="rounded-[var(--card-radius)]">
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
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
