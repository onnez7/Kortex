import React, { useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import {
  computeFullAnkiStats,
  type Card,
  type Deck,
  type HeatmapDay,
  type Note,
  type ReviewLogEntry,
} from '@kortex/shared';
import { HeatmapWidget } from './HeatmapWidget.js';

interface StatsPageViewProps {
  cards: Card[];
  notes: Note[];
  decks: Deck[];
  revlogs: ReviewLogEntry[];
  heatmap: HeatmapDay[];
  currentStreak: number;
  longestStreak: number;
}

const HistogramBars: React.FC<{
  data: Array<{ bucketLabel: string; count: number }>;
  color?: string;
}> = ({ data, color = 'var(--accent-color)' }) => {
  const max = Math.max(1, ...data.map((d) => d.count));
  return (
    <div className="space-y-2 pt-2">
      <div className="h-36 flex items-end gap-2">
        {data.map((b) => {
          const pct = Math.max(b.count > 0 ? 6 : 1, Math.round((b.count / max) * 100));
          return (
            <div key={b.bucketLabel} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
              <span className="text-[10px] opacity-75 tabular-nums">{b.count || ''}</span>
              <div
                className="w-full rounded-t-lg transition-all"
                style={{ height: `${pct}%`, background: color }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex gap-2 text-[10px] opacity-70 text-center">
        {data.map((b) => (
          <div key={b.bucketLabel} className="flex-1 truncate">
            {b.bucketLabel}
          </div>
        ))}
      </div>
    </div>
  );
};

export const StatsPageView: React.FC<StatsPageViewProps> = ({
  cards,
  notes,
  decks,
  revlogs,
  heatmap,
  currentStreak,
  longestStreak,
}) => {
  const [scopeDeckId, setScopeDeckId] = useState<string>('');
  const [rangeDays, setRangeDays] = useState<30 | 90 | 365 | 9999>(30);
  const [reviewMetric, setReviewMetric] = useState<'count' | 'minutes'>('count');

  const report = useMemo(
    () =>
      computeFullAnkiStats({
        cards,
        notes,
        decks,
        revlogs,
        scopeDeckId: scopeDeckId || null,
        rangeDays,
      }),
    [cards, notes, decks, revlogs, scopeDeckId, rangeDays]
  );

  const maxFuture = Math.max(
    5,
    ...report.futureDue.map((d) => d.youngDue + d.matureDue + d.backlogOverdue)
  );
  const maxHist = Math.max(
    5,
    ...report.reviewsHistory.map((d) =>
      reviewMetric === 'minutes'
        ? d.minutes
        : d.learning + d.young + d.mature + d.relearning
    )
  );

  return (
    <div className="max-w-6xl mx-auto py-4 px-3 sm:px-6 space-y-4 pb-24 md:pb-10 text-xs">
      {/* Header Filter */}
      <div className="onigiri-card px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
          <div>
            <h1 className="text-base font-bold">Estatísticas Oficiais Anki + FSRS (12 Gráficos)</h1>
            <p className="text-[11px] opacity-65">
              Previsão futura, estabilidade, dificuldade, recuperabilidade e retenção verdadeira
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={scopeDeckId}
            onChange={(e) => setScopeDeckId(e.target.value)}
            className="oni-input px-3 py-1.5 font-semibold"
          >
            <option value="">Escopo: Toda a Coleção</option>
            {decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.icon} {d.name}
              </option>
            ))}
          </select>

          <div
            className="inline-flex p-0.5 rounded-xl font-semibold"
            style={{ background: 'var(--surface-input)' }}
          >
            {(
              [
                { v: 30, l: '1 Mês' },
                { v: 90, l: '3 Meses' },
                { v: 365, l: '1 Ano' },
                { v: 9999, l: 'Sempre' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.v}
                type="button"
                onClick={() => setRangeDays(opt.v)}
                className="px-2.5 py-1 rounded-lg cursor-pointer"
                style={{
                  background: rangeDays === opt.v ? 'var(--accent-color)' : 'transparent',
                  color: rangeDays === opt.v ? 'var(--accent-fg)' : 'var(--fg)',
                }}
              >
                {opt.l}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 1. Today Summary */}
      <div className="onigiri-card p-5 space-y-3">
        <div className="oni-eyebrow">1. RESUMO DE HOJE (TODAY)</div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          {[
            { l: 'Revisões Hoje', v: `${report.today.studied} cards` },
            { l: 'Tempo Total', v: `${report.today.timeMinutes} min` },
            { l: 'Ritmo Médio', v: `${report.today.paceSec} s/card` },
            { l: 'Aprendidos', v: String(report.today.learnedCount) },
            { l: 'Revisados / Maduros', v: `${report.today.reviewedCount} (${report.today.matureStudiedCount})` },
            { l: 'Reaprendidos', v: String(report.today.relearnedCount) },
          ].map((k) => (
            <div key={k.l} className="p-3 rounded-xl" style={{ background: 'var(--surface-subtle)' }}>
              <div className="text-[10px] opacity-65 uppercase">{k.l}</div>
              <div className="text-base font-bold mt-0.5 tabular-nums">{k.v}</div>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Calendar Heatmap */}
      <HeatmapWidget
        heatmap={heatmap}
        currentStreak={currentStreak}
        longestStreak={longestStreak}
      />

      {/* 3. Future Due & 4. Reviews History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="onigiri-card p-5 space-y-3">
          <div className="flex justify-between items-center">
            <span className="oni-eyebrow">3. PREVISÃO FUTURA (FUTURE DUE)</span>
            <span className="opacity-65">Jovens + Maduros</span>
          </div>
          <div className="h-40 flex items-end gap-1 pt-2">
            {report.futureDue.slice(0, 30).map((d) => {
              const tot = d.youngDue + d.matureDue + d.backlogOverdue;
              const hPct = Math.max(tot > 0 ? 6 : 1, Math.round((tot / maxFuture) * 100));
              return (
                <div
                  key={d.dayOffset}
                  className="flex-1 rounded-t transition-all"
                  style={{ height: `${hPct}%`, background: d.backlogOverdue > 0 ? '#f97316' : '#38a169' }}
                  title={`${d.dateLabel}: ${tot} cartões (${d.youngDue} jovens, ${d.matureDue} maduros)`}
                />
              );
            })}
          </div>
        </div>

        <div className="onigiri-card p-5 space-y-3">
          <div className="flex justify-between items-center">
            <span className="oni-eyebrow">4. HISTÓRICO DE REVISÕES (REVIEWS)</span>
            <button
              type="button"
              onClick={() => setReviewMetric((m) => (m === 'count' ? 'minutes' : 'count'))}
              className="underline opacity-80 cursor-pointer"
            >
              Mostrar: {reviewMetric === 'count' ? 'Quantidade' : 'Minutos'}
            </button>
          </div>
          <div className="h-40 flex items-end gap-1 pt-2">
            {report.reviewsHistory.slice(-30).map((d) => {
              const val =
                reviewMetric === 'minutes'
                  ? d.minutes
                  : d.learning + d.young + d.mature + d.relearning;
              const hPct = Math.max(val > 0 ? 6 : 1, Math.round((val / maxHist) * 100));
              return (
                <div
                  key={d.date}
                  className="flex-1 rounded-t"
                  style={{ height: `${hPct}%`, background: 'var(--accent-color)' }}
                  title={`${d.date}: ${val} ${reviewMetric === 'minutes' ? 'min' : 'revisões'}`}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* 5. Card Counts & 6. True Retention Table */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="onigiri-card p-5 space-y-3">
          <div className="oni-eyebrow">
            5. CONTAGEM DE CARTÕES ({report.cardCounts.totalCards} TOTAL)
          </div>
          <div className="space-y-2.5 pt-1">
            {[
              { l: 'Novos', v: report.cardCounts.newCards, c: '#3b82f6' },
              { l: 'Aprendendo / Reaprendendo', v: report.cardCounts.learningCards, c: '#ef4444' },
              { l: 'Jovens (< 21d)', v: report.cardCounts.youngCards, c: '#22c55e' },
              { l: 'Maduros (≥ 21d)', v: report.cardCounts.matureCards, c: '#14b8a6' },
              { l: 'Suspensos', v: report.cardCounts.suspendedCards, c: '#eab308' },
              { l: 'Enterrados', v: report.cardCounts.buriedCards, c: '#94a3b8' },
            ].map((item) => {
              const pct = Math.round((item.v / Math.max(1, report.cardCounts.totalCards)) * 100);
              return (
                <div key={item.l} className="flex items-center gap-3">
                  <span className="w-40 opacity-85">{item.l}</span>
                  <div className="flex-1 h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-input)' }}>
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, background: item.c }} />
                  </div>
                  <span className="w-16 text-right tabular-nums opacity-80">
                    {item.v} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="onigiri-card p-5 space-y-3">
          <div className="oni-eyebrow">6. TABELA DE RETENÇÃO VERDADEIRA (TRUE RETENTION)</div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b opacity-70" style={{ borderColor: 'var(--surface-divider)' }}>
                <th className="py-1.5">Período</th>
                <th className="py-1.5 text-right">Jovens</th>
                <th className="py-1.5 text-right">Maduros</th>
                <th className="py-1.5 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {report.trueRetentionTable.map((row) => (
                <tr key={row.label} className="border-b last:border-0" style={{ borderColor: 'var(--surface-divider)' }}>
                  <td className="py-2 font-medium">{row.label}</td>
                  <td className="py-2 text-right tabular-nums">
                    {row.youngPct !== null ? `${row.youngPct}%` : '—'}
                  </td>
                  <td className="py-2 text-right tabular-nums">
                    {row.maturePct !== null ? `${row.maturePct}%` : '—'}
                  </td>
                  <td className="py-2 text-right font-bold tabular-nums">
                    {row.totalPct !== null ? `${row.totalPct}%` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 7. Intervals, 8. FSRS Stability, 9. FSRS Difficulty, 10. FSRS Retrievability */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="onigiri-card p-5">
          <div className="oni-eyebrow">7. INTERVALOS DE REVISÃO</div>
          <HistogramBars data={report.intervalBuckets} color="#38bdf8" />
        </div>

        <div className="onigiri-card p-5">
          <div className="oni-eyebrow">8. ESTABILIDADE DA MEMÓRIA (FSRS S)</div>
          <HistogramBars data={report.stabilityBuckets} color="#2dd4bf" />
        </div>

        <div className="onigiri-card p-5">
          <div className="oni-eyebrow">9. DIFICULDADE DOS CARTÕES (FSRS D)</div>
          <HistogramBars data={report.difficultyBuckets} color="#f59e0b" />
        </div>

        <div className="onigiri-card p-5">
          <div className="flex justify-between items-center">
            <span className="oni-eyebrow">10. RECUPERABILIDADE (FSRS R)</span>
            <span className="font-bold text-emerald-400">
              Média {report.averageRetrievabilityPct}% · ~{report.estimatedKnowledgeCards} dominados
            </span>
          </div>
          <HistogramBars data={report.retrievabilityBuckets} color="#4ade80" />
        </div>
      </div>

      {/* 11. Hourly Breakdown & 12. Answer Buttons + Added */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="onigiri-card p-5 space-y-3">
          <div className="oni-eyebrow">11. DESEMPENHO POR HORA DO DIA (00h–23h)</div>
          <div className="h-32 flex items-end gap-1 pt-2">
            {report.hourlyBreakdown.map((h) => {
              const maxH = Math.max(1, ...report.hourlyBreakdown.map((x) => x.reviews));
              const pct = Math.max(h.reviews > 0 ? 8 : 2, Math.round((h.reviews / maxH) * 100));
              return (
                <div
                  key={h.hour}
                  className="flex-1 rounded-t"
                  style={{ height: `${pct}%`, background: 'var(--accent-color)' }}
                  title={`${String(h.hour).padStart(2, '0')}h: ${h.reviews} revisões (${h.passRatePct}% acerto)`}
                />
              );
            })}
          </div>
        </div>

        <div className="onigiri-card p-5 space-y-3">
          <div className="oni-eyebrow">12. BOTÕES DE RESPOSTA & NOVOS ADICIONADOS</div>
          <div className="grid grid-cols-3 gap-2.5 text-center">
            {(
              [
                { title: 'Aprendendo', arr: report.answerButtons.learning },
                { title: 'Jovens', arr: report.answerButtons.young },
                { title: 'Maduros', arr: report.answerButtons.mature },
              ] as const
            ).map((grp) => {
              const sum = Math.max(1, grp.arr.reduce((a, b) => a + b, 0));
              const pass = Math.round(((grp.arr[1] + grp.arr[2] + grp.arr[3]) / sum) * 100);
              return (
                <div key={grp.title} className="p-3 rounded-xl space-y-1" style={{ background: 'var(--surface-subtle)' }}>
                  <div className="font-bold">{grp.title}</div>
                  <div className="text-lg font-bold text-emerald-400">
                    { grp.arr.some((v) => v > 0) ? `${pass}%` : '—' }
                  </div>
                  <div className="text-[10px] opacity-65 tabular-nums">
                    E:{grp.arr[0]} · D:{grp.arr[1]} · B:{grp.arr[2]} · F:{grp.arr[3]}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
