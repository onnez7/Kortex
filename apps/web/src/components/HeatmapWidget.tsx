import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Flame } from 'lucide-react';
import { mixColors, type HeatmapDay, type MenuStyleSettings } from '@kortex/shared';

interface HeatmapWidgetProps {
  heatmap: HeatmapDay[];
  currentStreak: number;
  longestStreak: number;
  menuStyle?: MenuStyleSettings;
  onChangeRange?: (range: 'year' | 'month' | 'week') => void;
}

const PT_MONTHS_SHORT = [
  'jan.',
  'fev.',
  'mar.',
  'abr.',
  'mai.',
  'jun.',
  'jul.',
  'ago.',
  'set.',
  'out.',
  'nov.',
  'dez.',
];

const WEEKDAYS_MON = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];
const WEEKDAYS_SUN = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const HeatmapWidget: React.FC<HeatmapWidgetProps> = ({
  heatmap,
  currentStreak,
  longestStreak,
  menuStyle,
  onChangeRange,
}) => {
  const now = new Date();
  const [localRange, setLocalRange] = useState<'year' | 'month' | 'week'>(
    menuStyle?.heatmapRange || 'year'
  );
  const [yearOffset, setYearOffset] = useState(0);
  const [monthOffset, setMonthOffset] = useState(0);
  const [weekOffset, setWeekOffset] = useState(0);

  const range = onChangeRange ? menuStyle?.heatmapRange || localRange : localRange;
  const setRange = (r: 'year' | 'month' | 'week') => {
    setLocalRange(r);
    onChangeRange?.(r);
  };

  const cellShape = menuStyle?.heatmapCellShape || 'rounded';
  const showMonths = menuStyle?.heatmapShowMonths ?? true;
  const showWeekdays = menuStyle?.heatmapShowWeekdays ?? true;
  const showHeader = menuStyle?.heatmapShowHeader ?? true;
  const showStreak = menuStyle?.heatmapShowStreak ?? true;
  const terrainEffect = Boolean(menuStyle?.heatmapTerrainEffect);
  const particlesEffect = Boolean(menuStyle?.heatmapParticles);
  const startMonday = menuStyle?.heatmapStartMonday ?? true;
  const streakColor = menuStyle?.heatmapStreakColor || '#f97316';
  const zeroFireColor = menuStyle?.heatmapZeroFireColor || '#64748b';

  const countMap = useMemo(() => {
    const map = new Map<string, HeatmapDay>();
    for (const d of heatmap) {
      map.set(d.date, d);
    }
    return map;
  }, [heatmap]);

  const targetYear = now.getFullYear() + yearOffset;
  const todayIso = toIsoDate(now);

  // Full Jan 1 .. Dec 31 calendar grid for `targetYear` aligned to weekday rows (exact Onigiri `heatmap.js` layout)
  const yearGrid = useMemo(() => {
    const jan1 = new Date(targetYear, 0, 1);
    const dec31 = new Date(targetYear, 11, 31);
    const rawDow = jan1.getDay(); // 0 = Sun .. 6 = Sat
    const startPad = startMonday ? (rawDow + 6) % 7 : rawDow;

    const cols: Array<Array<{ date: string; inYear: boolean; count: number; durationMs: number } | null>> = [];
    const monthColStart: Array<{ monthIdx: number; colIdx: number }> = [];
    const seenMonths = new Set<number>();

    const cursor = new Date(jan1);
    cursor.setDate(cursor.getDate() - startPad);

    let colIdx = 0;
    while (cursor <= dec31 || cursor.getDay() !== (startMonday ? 1 : 0)) {
      const col: Array<{ date: string; inYear: boolean; count: number; durationMs: number } | null> = [];
      for (let r = 0; r < 7; r++) {
        const inYear = cursor.getFullYear() === targetYear;
        const iso = toIsoDate(cursor);
        if (inYear && cursor.getDate() <= 7 && !seenMonths.has(cursor.getMonth())) {
          seenMonths.add(cursor.getMonth());
          monthColStart.push({ monthIdx: cursor.getMonth(), colIdx });
        }
        const entry = countMap.get(iso);
        col.push(
          inYear
            ? {
                date: iso,
                inYear: true,
                count: entry?.count || 0,
                durationMs: entry?.durationMs || 0,
              }
            : null
        );
        cursor.setDate(cursor.getDate() + 1);
      }
      cols.push(col);
      colIdx++;
      if (colIdx > 54) break;
    }

    return { cols, monthColStart };
  }, [targetYear, startMonday, countMap]);

  // Month view data
  const monthView = useMemo(() => {
    const base = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
    const y = base.getFullYear();
    const m = base.getMonth();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const rawDow = base.getDay();
    const pad = startMonday ? (rawDow + 6) % 7 : rawDow;
    const cells: Array<{ date: string; dayNum: number; count: number; durationMs: number } | null> = [];
    for (let i = 0; i < pad; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = toIsoDate(new Date(y, m, d));
      const entry = countMap.get(iso);
      cells.push({
        date: iso,
        dayNum: d,
        count: entry?.count || 0,
        durationMs: entry?.durationMs || 0,
      });
    }
    return {
      label: `${PT_MONTHS_SHORT[m].replace('.', '')} ${y}`,
      cells,
    };
  }, [now.getFullYear(), now.getMonth(), monthOffset, startMonday, countMap]);

  // Week view data
  const weekView = useMemo(() => {
    const anchor = new Date(now);
    anchor.setDate(anchor.getDate() + weekOffset * 7);
    const rawDow = anchor.getDay();
    const diffToStart = startMonday ? (rawDow + 6) % 7 : rawDow;
    const start = new Date(anchor);
    start.setDate(anchor.getDate() - diffToStart);
    const days: Array<{ date: string; label: string; dayNum: number; count: number; durationMs: number }> = [];
    const labels = startMonday ? WEEKDAYS_MON : WEEKDAYS_SUN;
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const iso = toIsoDate(d);
      const entry = countMap.get(iso);
      days.push({
        date: iso,
        label: labels[i],
        dayNum: d.getDate(),
        count: entry?.count || 0,
        durationMs: entry?.durationMs || 0,
      });
    }
    const end = days[6];
    return {
      label: `${days[0].dayNum} – ${end.dayNum} ${PT_MONTHS_SHORT[new Date(end.date + 'T12:00:00').getMonth()]}`,
      days,
    };
  }, [todayIso, weekOffset, startMonday, countMap]);

  const radiusClass =
    cellShape === 'circle'
      ? 'rounded-full'
      : cellShape === 'square'
        ? 'rounded-[1.5px]'
        : 'rounded-[3px]';

  const getCellStyle = (count: number, isToday: boolean): React.CSSProperties => {
    if (count <= 0) {
      return {
        background: 'var(--heatmap-color-zero)',
        opacity: 0.72,
        outline: isToday ? '1px solid var(--fg-subtle)' : undefined,
      };
    }
    const fxShadow =
      terrainEffect
        ? '0 2px 0 rgba(0,0,0,0.38), inset 0 1px 0 rgba(255,255,255,0.28)'
        : particlesEffect && count >= 25
          ? '0 0 8px var(--heatmap-color)'
          : undefined;
    // Soft luminous progression matching Onigiri's `heatmap.css`
    if (count < 12) {
      return {
        background: 'color-mix(in srgb, var(--heatmap-color) 42%, #ffffff)',
        boxShadow: fxShadow,
      };
    }
    if (count < 35) {
      return {
        background: 'color-mix(in srgb, var(--heatmap-color) 68%, #ffffff)',
        boxShadow: fxShadow,
      };
    }
    if (count < 75) {
      return {
        background: 'color-mix(in srgb, var(--heatmap-color) 86%, #ffffff)',
        boxShadow: fxShadow,
      };
    }
    return { background: mixColors('#3b82f6', '#2563eb', 0.5), boxShadow: fxShadow };
  };

  const weekdayLabels = startMonday ? WEEKDAYS_MON : WEEKDAYS_SUN;

  const periodLabel =
    range === 'year'
      ? String(targetYear)
      : range === 'month'
        ? monthView.label
        : weekView.label;

  const stepPeriod = (delta: -1 | 1) => {
    if (range === 'year') setYearOffset((y) => y + delta);
    else if (range === 'month') setMonthOffset((m) => m + delta);
    else setWeekOffset((w) => w + delta);
  };

  return (
    <div className="onigiri-card px-[22px] py-[20px] flex flex-col justify-between h-full gap-5">
      {/* Header Row matching Screenshot 1 */}
      {showHeader && (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-[11.5px] font-medium tracking-[0.04em] uppercase opacity-90">
          ATIVIDADE
        </span>

        <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
          {/* Streak Pill */}
          {showStreak && (
            <div
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full"
              style={{ background: 'var(--highlight-bg)' }}
              title={`Recorde: ${longestStreak} dias`}
            >
              <Flame
                className="w-3.5 h-3.5 fill-current"
                style={{ color: currentStreak > 0 ? streakColor : zeroFireColor }}
              />
              <span className="font-bold tabular-nums">{currentStreak}</span>
              <span className="opacity-75">dias seguidos</span>
            </div>
          )}

          {/* Year / Period Navigator Pill */}
          <div
            className="inline-flex items-center gap-2 px-2 py-1 rounded-full"
            style={{ background: 'var(--highlight-bg)' }}
          >
            <button
              type="button"
              onClick={() => stepPeriod(-1)}
              className="w-4 h-4 flex items-center justify-center rounded-full opacity-65 hover:opacity-100 cursor-pointer"
              title="Período anterior"
            >
              <ChevronLeft className="w-3 h-3" />
            </button>
            <span className="font-semibold tabular-nums min-w-[38px] text-center capitalize">
              {periodLabel}
            </span>
            <button
              type="button"
              onClick={() => stepPeriod(1)}
              className="w-4 h-4 flex items-center justify-center rounded-full opacity-65 hover:opacity-100 cursor-pointer"
              title="Próximo período"
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>

          {/* Ano / Mês / Semana Segmented Pill */}
          <div
            className="inline-flex items-center p-0.5 rounded-full"
            style={{ background: 'var(--surface-input)' }}
          >
            {(
              [
                { id: 'year', label: 'Ano' },
                { id: 'month', label: 'Mês' },
                { id: 'week', label: 'Semana' },
              ] as const
            ).map((opt) => {
              const active = range === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRange(opt.id)}
                  className="px-2.5 py-0.5 rounded-full transition-colors cursor-pointer"
                  style={{
                    background: active ? 'var(--highlight-bg)' : 'transparent',
                    color: active ? 'var(--fg)' : 'var(--fg-subtle)',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      )}

      {/* YEAR VIEW (53 weeks x 7 days + Month Row + Weekday Column) */}
      {range === 'year' && (
        <div className="overflow-x-auto pb-1">
          <div className="inline-flex flex-col min-w-full items-center">
            <div className="inline-flex flex-col gap-1.5">
              {showMonths && (
                <div
                  className="relative h-4 text-[11px] select-none"
                  style={{
                    marginLeft: showWeekdays ? '20px' : '0px',
                    color: 'var(--fg-subtle)',
                  }}
                >
                  {yearGrid.monthColStart.map((m) => (
                    <span
                      key={m.monthIdx}
                      className="absolute top-0 whitespace-nowrap"
                      style={{ left: `${m.colIdx * 15.5}px` }}
                    >
                      {PT_MONTHS_SHORT[m.monthIdx]}
                    </span>
                  ))}
                </div>
              )}

              <div className="inline-flex items-start gap-2">
                {showWeekdays && (
                  <div
                    className="flex flex-col gap-[4px] text-[10.5px] leading-[11.5px] pr-0.5 select-none"
                    style={{ color: 'var(--fg-subtle)' }}
                  >
                    {weekdayLabels.map((w, i) => (
                      <span key={i} className="h-[11.5px] flex items-center justify-center">
                        {w}
                      </span>
                    ))}
                  </div>
                )}

                <div className="inline-flex gap-[4px]">
                  {yearGrid.cols.map((col, cIdx) => (
                    <div key={cIdx} className="flex flex-col gap-[4px]">
                      {col.map((cell, rIdx) => {
                        if (!cell) {
                          return <div key={`pad-${cIdx}-${rIdx}`} className="w-[11.5px] h-[11.5px] opacity-0" />;
                        }
                        const isToday = cell.date === todayIso;
                        return (
                          <div
                            key={cell.date}
                            className={`w-[11.5px] h-[11.5px] ${radiusClass} transition-transform hover:scale-125`}
                            style={getCellStyle(cell.count, isToday)}
                            title={`${cell.date}: ${cell.count} cartões (${(
                              cell.durationMs / 60000
                            ).toFixed(1)} min)`}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MONTH VIEW */}
      {range === 'month' && (
        <div className="max-w-md mx-auto w-full space-y-1.5 py-1">
          <div className="grid grid-cols-7 gap-1.5 text-center text-[10.5px] opacity-60">
            {weekdayLabels.map((w, idx) => (
              <span key={idx}>{w}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {monthView.cells.map((cell, idx) =>
              cell ? (
                <div
                  key={cell.date}
                  className="h-8 rounded-lg flex items-center justify-center text-[11px] font-medium tabular-nums"
                  style={getCellStyle(cell.count, cell.date === todayIso)}
                  title={`${cell.date}: ${cell.count} revisões`}
                >
                  {cell.dayNum}
                </div>
              ) : (
                <div key={`mpad-${idx}`} className="h-8" />
              )
            )}
          </div>
        </div>
      )}

      {/* WEEK VIEW */}
      {range === 'week' && (
        <div className="grid grid-cols-7 gap-2.5 py-2">
          {weekView.days.map((d) => (
            <div
              key={d.date}
              className="p-3 rounded-xl flex flex-col items-center justify-between gap-2 border"
              style={{
                borderColor: d.date === todayIso ? 'var(--accent-color)' : 'var(--border-glass)',
                background: 'var(--surface-subtle)',
              }}
            >
              <span className="text-[10.5px] opacity-65">
                {d.label} · {d.dayNum}
              </span>
              <div
                className={`w-6 h-6 ${radiusClass}`}
                style={getCellStyle(d.count, d.date === todayIso)}
              />
              <span className="text-xs font-bold tabular-nums">{d.count}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
