import type React from 'react';
import { useMemo } from 'react';
import { BarChart2, ChevronRight, Clock, Flame, Target, Users } from 'lucide-react';
import type { Card, StudyDashboardStats, UserSettings } from '@kortex/shared';

interface MobileStatsTabProps {
  stats: StudyDashboardStats;
  settings: UserSettings;
  cards: Card[];
  onOpenFullStats: () => void;
  onOpenSocial: () => void;
}

function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

function heatCellOpacity(count: number): number {
  if (count <= 0) return 1;
  if (count < 10) return 0.35;
  if (count < 25) return 0.58;
  if (count < 50) return 0.8;
  return 1;
}

export const MobileStatsTab: React.FC<MobileStatsTabProps> = ({
  stats,
  settings,
  cards,
  onOpenFullStats,
  onOpenSocial,
}) => {
  const dailyGoal = Math.max(1, settings.gamification.dailyTarget || 50);
  const goalPct = Math.min(100, Math.round((stats.studiedToday / dailyGoal) * 100));

  const recentHeatmap = useMemo(() => {
    const slice = (stats.heatmap || []).slice(-84);
    if (slice.length >= 84) return slice;
    const padCount = 84 - slice.length;
    const padding = Array.from({ length: padCount }, (_, i) => ({
      date: `empty-${i}`,
      count: 0,
      durationMs: 0,
    }));
    return [...padding, ...slice];
  }, [stats.heatmap]);

  const maturity = stats.maturityBreakdown;
  const activeCardTotal = Math.max(
    1,
    maturity.newCards + maturity.learningCards + maturity.youngCards + maturity.matureCards
  );
  const totalActiveInCollection = useMemo(
    () => cards.filter((c) => !c.deleted).length,
    [cards]
  );

  return (
    <div className="px-4 pt-2 pb-6 space-y-4">
      <header className="kortex-mobile-safe-top space-y-1">
        <h1 className="text-xl font-extrabold tracking-tight">Progresso & Memória</h1>
        <p className="text-xs" style={{ color: 'var(--fg-subtle)' }}>
          {stats.studiedThisWeek} revisões nos últimos 7 dias · {totalActiveInCollection} cartões ativos
        </p>
      </header>

      {/* 2x2 Metrics Grid */}
      <section className="grid grid-cols-2 gap-2.5">
        <div
          className="p-4 rounded-[22px] border space-y-2"
          style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
        >
          <div className="flex items-center justify-between text-xs font-semibold opacity-70">
            <span>Estudados Hoje</span>
            <Target className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
          </div>
          <div className="text-2xl font-extrabold tabular-nums">
            {stats.studiedToday}
            <span className="text-xs font-semibold opacity-55"> / {dailyGoal}</span>
          </div>
          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-input)' }}>
            <div
              className="h-full rounded-full"
              style={{ width: `${goalPct}%`, background: 'var(--accent-color)' }}
            />
          </div>
        </div>

        <div
          className="p-4 rounded-[22px] border space-y-1.5"
          style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
        >
          <div className="flex items-center justify-between text-xs font-semibold opacity-70">
            <span>Sequência</span>
            <Flame className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
          </div>
          <div className="text-2xl font-extrabold tabular-nums">
            {stats.currentStreakDays}d
          </div>
          <div className="text-[11px]" style={{ color: 'var(--fg-subtle)' }}>
            Recorde: {stats.longestStreakDays} dias
          </div>
        </div>

        <div
          className="p-4 rounded-[22px] border space-y-1.5"
          style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
        >
          <div className="flex items-center justify-between text-xs font-semibold opacity-70">
            <span>Tempo Hoje</span>
            <Clock className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
          </div>
          <div className="text-2xl font-extrabold tabular-nums">
            {formatDurationMs(stats.timeTodayMs)}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--fg-subtle)' }}>
            Ritmo: {stats.paceSecondsPerCard > 0 ? `${stats.paceSecondsPerCard.toFixed(1)}s/cartão` : '—'}
          </div>
        </div>

        <div
          className="p-4 rounded-[22px] border space-y-1.5"
          style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
        >
          <div className="flex items-center justify-between text-xs font-semibold opacity-70">
            <span>Retenção Real</span>
            <BarChart2 className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
          </div>
          <div className="text-2xl font-extrabold tabular-nums">
            {Math.round(stats.trueRetentionPct)}%
          </div>
          <div className="text-[11px]" style={{ color: 'var(--fg-subtle)' }}>
            Motor FSRS calibrado
          </div>
        </div>
      </section>

      {/* 12-Week Heatmap */}
      <section
        className="p-4 rounded-[22px] border space-y-3"
        style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
      >
        <div className="flex items-center justify-between">
          <div className="text-xs font-bold uppercase tracking-wider opacity-75">
            Atividade (12 Semanas)
          </div>
          <div className="text-[11px]" style={{ color: 'var(--fg-subtle)' }}>
            84 dias
          </div>
        </div>

        <div className="grid grid-flow-col grid-rows-7 gap-1.5 justify-between">
          {recentHeatmap.map((day) => (
            <div
              key={day.date}
              title={
                day.date.startsWith('empty-') ? '' : `${day.date}: ${day.count} revisões`
              }
              className="w-3.5 h-3.5 rounded-[4px]"
              style={{
                background: day.count > 0 ? 'var(--heatmap-color)' : 'var(--heatmap-color-zero)',
                opacity: heatCellOpacity(day.count),
              }}
            />
          ))}
        </div>
      </section>

      {/* Maturity Breakdown */}
      <section
        className="p-4 rounded-[22px] border space-y-3"
        style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
      >
        <div className="text-xs font-bold uppercase tracking-wider opacity-75">
          Maturidade dos Cartões
        </div>
        <div className="h-3 rounded-full overflow-hidden flex" style={{ background: 'var(--surface-input)' }}>
          <div
            style={{
              width: `${(maturity.newCards / activeCardTotal) * 100}%`,
              background: '#60a5fa',
            }}
          />
          <div
            style={{
              width: `${(maturity.learningCards / activeCardTotal) * 100}%`,
              background: '#fb923c',
            }}
          />
          <div
            style={{
              width: `${(maturity.youngCards / activeCardTotal) * 100}%`,
              background: '#4ade80',
            }}
          />
          <div
            style={{
              width: `${(maturity.matureCards / activeCardTotal) * 100}%`,
              background: '#2dd4bf',
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 opacity-80">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#60a5fa' }} />
              Novos
            </span>
            <span className="font-bold tabular-nums">{maturity.newCards}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 opacity-80">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#fb923c' }} />
              Aprendendo
            </span>
            <span className="font-bold tabular-nums">{maturity.learningCards}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 opacity-80">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#4ade80' }} />
              Jovens
            </span>
            <span className="font-bold tabular-nums">{maturity.youngCards}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 opacity-80">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#2dd4bf' }} />
              Maduros
            </span>
            <span className="font-bold tabular-nums">{maturity.matureCards}</span>
          </div>
        </div>
      </section>

      {/* Deep Links to Full Views */}
      <section className="space-y-2">
        <button
          type="button"
          onClick={onOpenFullStats}
          className="w-full p-4 rounded-[20px] border flex items-center justify-between text-xs font-bold cursor-pointer"
          style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
        >
          <span className="flex items-center gap-2.5">
            <BarChart2 className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
            <span>Ver Todos os 12 Gráficos Detalhados</span>
          </span>
          <ChevronRight className="w-4 h-4 opacity-50" />
        </button>

        <button
          type="button"
          onClick={onOpenSocial}
          className="w-full p-4 rounded-[20px] border flex items-center justify-between text-xs font-bold cursor-pointer"
          style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
        >
          <span className="flex items-center gap-2.5">
            <Users className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
            <span>Ranking, Ligas & Amigos</span>
          </span>
          <ChevronRight className="w-4 h-4 opacity-50" />
        </button>
      </section>
    </div>
  );
};
