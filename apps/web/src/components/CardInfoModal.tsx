import React, { useMemo } from 'react';
import { Info, X } from 'lucide-react';
import {
  computeCardRetrievability,
  type Card,
  type Deck,
  type Note,
  type Notetype,
  type ReviewLogEntry,
} from '@kortex/shared';

interface CardInfoModalProps {
  card: Card | null;
  onClose: () => void;
  notes: Note[];
  decks: Deck[];
  notetypes: Notetype[];
  revlogs: ReviewLogEntry[];
}

export const CardInfoModal: React.FC<CardInfoModalProps> = ({
  card,
  onClose,
  notes,
  decks,
  notetypes,
  revlogs,
}) => {
  const cardLogs = useMemo(() => {
    if (!card) return [];
    return revlogs
      .filter((r) => r.cardId === card.id)
      .sort((a, b) => b.reviewedAt - a.reviewedAt);
  }, [card, revlogs]);

  if (!card) return null;

  const note = notes.find((n) => n.id === card.noteId);
  const deck = decks.find((d) => d.id === card.deckId);
  const nt = notetypes.find((n) => n.id === note?.notetypeId);
  const rPct = card.state === 0 ? null : Math.round(computeCardRetrievability(card) * 100);
  const totalSec = cardLogs.reduce((s, r) => s + r.durationMs, 0) / 1000;
  const avgSec = cardLogs.length > 0 ? totalSec / cardLogs.length : 0;
  const stateNames = ['Novo (0)', 'Aprendendo (1)', 'Revisão FSRS (2)', 'Reaprendendo (3)'];
  const ratingLabels: Record<number, { text: string; color: string }> = {
    1: { text: '1 · Errei', color: '#ef4444' },
    2: { text: '2 · Difícil', color: '#f59e0b' },
    3: { text: '3 · Bom', color: '#22c55e' },
    4: { text: '4 · Fácil', color: '#38bdf8' },
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="oni-modal-card w-full max-w-2xl max-h-[88vh] overflow-y-auto p-5 sm:p-6 space-y-5 text-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Info className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
            <h2 className="text-base font-bold">Informações do Cartão (Card Info)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { label: 'Estado', value: card.suspended ? 'Suspenso' : stateNames[card.state] },
            {
              label: 'Estabilidade (S)',
              value: card.stability > 0 ? `${card.stability.toFixed(2)} dias` : '—',
            },
            {
              label: 'Dificuldade (D)',
              value: card.difficulty > 0 ? `${Math.round(card.difficulty * 10)}% (${card.difficulty.toFixed(2)})` : '—',
            },
            {
              label: 'Recuperabilidade (R)',
              value: rPct !== null ? `${rPct}%` : '—',
            },
            { label: 'Revisões Totais', value: String(card.reps) },
            { label: 'Falhas (Lapses)', value: String(card.lapses) },
            { label: 'Tempo Médio', value: `${avgSec.toFixed(1)}s` },
            { label: 'Tempo Total', value: `${totalSec.toFixed(1)}s` },
          ].map((m) => (
            <div
              key={m.label}
              className="p-3 rounded-xl space-y-0.5"
              style={{ background: 'var(--surface-subtle)' }}
            >
              <div className="text-[10px] opacity-65 uppercase font-semibold">{m.label}</div>
              <div className="text-sm font-bold tabular-nums">{m.value}</div>
            </div>
          ))}
        </div>

        <div className="p-3.5 rounded-xl space-y-1 opacity-85" style={{ background: 'var(--surface-subtle)' }}>
          <div>
            <b>Baralho:</b> {deck?.name || card.deckId}
          </div>
          <div>
            <b>Modelo:</b> {nt?.name || '—'} · Cartão #{card.ord + 1}
          </div>
          <div>
            <b>Próximo Vencimento:</b> {new Date(card.due).toLocaleString('pt-BR')}
          </div>
          <div>
            <b>ID Cartão / Nota:</b> <code>{card.id}</code> / <code>{card.noteId}</code>
          </div>
        </div>

        <div className="space-y-2">
          <div className="oni-eyebrow">HISTÓRICO DE REVISÕES ({cardLogs.length})</div>
          {cardLogs.length === 0 ? (
            <p className="opacity-65 py-4 text-center">Este cartão ainda não possui revisões registradas.</p>
          ) : (
            <div className="onigiri-card overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--surface-divider)' }}>
                    <th className="p-2.5 oni-eyebrow">DATA</th>
                    <th className="p-2.5 oni-eyebrow">AVALIAÇÃO</th>
                    <th className="p-2.5 oni-eyebrow">INTERVALO</th>
                    <th className="p-2.5 oni-eyebrow">ESTABILIDADE</th>
                    <th className="p-2.5 oni-eyebrow text-right">TEMPO</th>
                  </tr>
                </thead>
                <tbody>
                  {cardLogs.map((log) => {
                    const rl = ratingLabels[log.rating] || { text: String(log.rating), color: '#fff' };
                    return (
                      <tr
                        key={log.id}
                        className="border-b last:border-0"
                        style={{ borderColor: 'var(--surface-divider)' }}
                      >
                        <td className="p-2.5 tabular-nums">
                          {new Date(log.reviewedAt).toLocaleString('pt-BR')}
                        </td>
                        <td className="p-2.5 font-bold" style={{ color: rl.color }}>
                          {rl.text}
                        </td>
                        <td className="p-2.5 tabular-nums">
                          {log.scheduledDays > 0 ? `${log.scheduledDays}d` : 'Aprend.'}
                        </td>
                        <td className="p-2.5 tabular-nums">{log.stabilityAfter.toFixed(2)}d</td>
                        <td className="p-2.5 text-right tabular-nums">
                          {(log.durationMs / 1000).toFixed(1)}s
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
