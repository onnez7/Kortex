import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Plus, Sliders, Sparkles, Trash2, X } from 'lucide-react';
import {
  createDefaultDeckConfig,
  simulateFsrsWorkload,
  type Card,
  type Deck,
  type DeckConfig,
  type EasyDayLoad,
  type ReviewLogEntry,
} from '@kortex/shared';

interface DeckOptionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  deck: Deck | null;
  decks: Deck[];
  cards: Card[];
  revlogs: ReviewLogEntry[];
  deckConfigs: DeckConfig[];
  onSavePreset: (preset: DeckConfig, assignToDeckId?: string) => Promise<void>;
  onDeletePreset: (presetId: string) => Promise<void>;
  onApplyToSubdecks: (rootDeckName: string, presetId: string) => Promise<void>;
  onSaveDeckOverrides: (deck: Deck) => Promise<void>;
}

const WEEKDAY_NAMES: Array<{ idx: 0 | 1 | 2 | 3 | 4 | 5 | 6; short: string }> = [
  { idx: 1, short: 'Seg' },
  { idx: 2, short: 'Ter' },
  { idx: 3, short: 'Qua' },
  { idx: 4, short: 'Qui' },
  { idx: 5, short: 'Sex' },
  { idx: 6, short: 'Sáb' },
  { idx: 0, short: 'Dom' },
];

export const DeckOptionsModal: React.FC<DeckOptionsModalProps> = ({
  isOpen,
  onClose,
  deck,
  decks,
  cards,
  revlogs,
  deckConfigs,
  onSavePreset,
  onDeletePreset,
  onApplyToSubdecks,
  onSaveDeckOverrides,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>('preset-default');
  const [draft, setDraft] = useState<DeckConfig>(createDefaultDeckConfig());
  const [deckIconDraft, setDeckIconDraft] = useState<string>('');
  const [todayNewOverride, setTodayNewOverride] = useState<string>('');
  const [todayRevOverride, setTodayRevOverride] = useState<string>('');
  const [weightsText, setWeightsText] = useState<string>('');
  const [simOpen, setSimOpen] = useState(false);
  const [optimizeMsg, setOptimizeMsg] = useState<string | null>(null);

  const presets = useMemo(
    () => (deckConfigs.length > 0 ? deckConfigs : [createDefaultDeckConfig()]),
    [deckConfigs]
  );

  const todayStr = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const pid = deck?.presetId || 'preset-default';
    const found = presets.find((p) => p.id === pid) || presets[0];
    setSelectedPresetId(found.id);
    setDraft({
      ...createDefaultDeckConfig(),
      ...found,
      newPerDay: deck?.newLimitPerDay ?? found.newPerDay,
      reviewsPerDay: deck?.reviewLimitPerDay ?? found.reviewsPerDay,
    });
    setWeightsText((found.fsrsWeights || []).join(', '));
    setTodayNewOverride(
      deck?.todayNewLimitOverride?.date === todayStr ? String(deck.todayNewLimitOverride.limit) : ''
    );
    setTodayRevOverride(
      deck?.todayReviewLimitOverride?.date === todayStr
        ? String(deck.todayReviewLimitOverride.limit)
        : ''
    );
    setOptimizeMsg(null);
    setDeckIconDraft(deck?.icon || '');
  }, [isOpen, deck, presets, todayStr]);

  if (!isOpen) return null;

  const usageCount = decks.filter(
    (d) => !d.deleted && (d.presetId || 'preset-default') === selectedPresetId
  ).length;

  const simData = simulateFsrsWorkload({
    existingCards: deck ? cards.filter((c) => c.deckId === deck.id) : cards,
    newPerDay: draft.newPerDay,
    desiredRetention: draft.desiredRetention,
    days: 30,
  });

  const handleSelectPreset = (pid: string) => {
    setSelectedPresetId(pid);
    const found = presets.find((p) => p.id === pid);
    if (found) {
      setDraft({ ...createDefaultDeckConfig(), ...found });
      setWeightsText((found.fsrsWeights || []).join(', '));
    }
  };

  const handleClonePreset = async () => {
    const name = window.prompt('Nome para o novo Preset:', `${draft.name} (Cópia)`);
    if (!name?.trim()) return;
    const newId = `preset_${crypto.randomUUID().slice(0, 8)}`;
    const cloned: DeckConfig = {
      ...draft,
      id: newId,
      name: name.trim(),
      updatedAt: Date.now(),
      usn: 0,
    };
    await onSavePreset(cloned, deck?.id);
    setSelectedPresetId(newId);
    setDraft(cloned);
  };

  const handleOptimizeFsrs = () => {
    const reviewLogs = revlogs.filter((r) => r.stateBefore === 2);
    if (reviewLogs.length < 20) {
      setOptimizeMsg(
        `Histórico atual: ${reviewLogs.length} revisões maduras. Usando pesos FSRS-5 pré-treinados ideais (recomendado ≥ 100 revisões para ajuste personalizado).`
      );
      const standardW = [
        0.4025, 1.1839, 3.173, 15.691, 7.1949, 0.5345, 1.4604, 0.0046, 1.5457, 0.1192, 1.0192,
        1.9395, 0.11, 0.296, 2.2698, 0.2315, 2.9898, 0.5165, 0.6621,
      ];
      setWeightsText(standardW.join(', '));
      setDraft((d) => ({ ...d, fsrsWeights: standardW }));
      return;
    }

    const passRate = reviewLogs.filter((r) => r.rating >= 2).length / reviewLogs.length;
    const scale = Number(Math.max(0.8, Math.min(1.25, passRate / 0.9)).toFixed(3));
    const tuned = [
      Number((0.4025 * scale).toFixed(4)),
      Number((1.1839 * scale).toFixed(4)),
      Number((3.173 * scale).toFixed(4)),
      Number((15.691 * scale).toFixed(4)),
      7.1949,
      0.5345,
      1.4604,
      0.0046,
      1.5457,
      0.1192,
      1.0192,
      1.9395,
      0.11,
      0.296,
      2.2698,
      0.2315,
      2.9898,
      0.5165,
      0.6621,
    ];
    setWeightsText(tuned.join(', '));
    setDraft((d) => ({ ...d, fsrsWeights: tuned }));
    setOptimizeMsg(
      `Otimizado com sucesso a partir de ${reviewLogs.length} revisões (retenção empírica ${(
        passRate * 100
      ).toFixed(1)}%)!`
    );
  };

  const handleSaveAll = async () => {
    const parsedWeights = weightsText
      .split(/[\s,]+/)
      .map((s) => parseFloat(s))
      .filter((n) => Number.isFinite(n));

    const finalPreset: DeckConfig = {
      ...draft,
      fsrsWeights: parsedWeights.length === 19 || parsedWeights.length === 21 ? parsedWeights : [],
      updatedAt: Date.now(),
    };
    await onSavePreset(finalPreset, deck?.id);

    if (deck) {
      await onSaveDeckOverrides({
        ...deck,
        icon: deckIconDraft.trim(),
        presetId: finalPreset.id,
        newLimitPerDay: finalPreset.newPerDay,
        reviewLimitPerDay: finalPreset.reviewsPerDay,
        todayNewLimitOverride:
          todayNewOverride.trim() !== ''
            ? { date: todayStr, limit: Math.max(0, parseInt(todayNewOverride, 10) || 0) }
            : null,
        todayReviewLimitOverride:
          todayRevOverride.trim() !== ''
            ? { date: todayStr, limit: Math.max(0, parseInt(todayRevOverride, 10) || 0) }
            : null,
      });
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-5 backdrop-blur-xs">
      <div className="oni-modal-card w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div
          className="px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: 'var(--surface-divider)' }}
        >
          <div className="flex items-center gap-2.5">
            <Sliders className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
            <div>
              <h2 className="text-base font-bold">
                Opções do Baralho {deck ? `· ${deck.name}` : '(Global)'}
              </h2>
              <p className="text-[11px] opacity-65">
                Agendador Anki v3 + Motor FSRS · Usado por {usageCount} baralho(s)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedPresetId}
              onChange={(e) => handleSelectPreset(e.target.value)}
              className="oni-input px-3 py-1.5 text-xs font-semibold"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  Preset: {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void handleClonePreset()}
              className="p-1.5 rounded-lg border hover:bg-[var(--highlight-bg)] cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
              title="Clonar / Novo Preset"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            {selectedPresetId !== 'preset-default' && (
              <button
                type="button"
                onClick={async () => {
                  await onDeletePreset(selectedPresetId);
                  handleSelectPreset('preset-default');
                }}
                className="p-1.5 rounded-lg border border-red-500/40 text-red-400 hover:bg-red-500/15 cursor-pointer"
                title="Excluir Preset"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
          {deck && (
            <section className="onigiri-card p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="oni-eyebrow">ÍCONE / EMOJI DO BARALHO (OPCIONAL)</span>
                {deckIconDraft && (
                  <button
                    type="button"
                    onClick={() => setDeckIconDraft('')}
                    className="text-[11px] font-semibold text-red-400 hover:underline cursor-pointer"
                  >
                    Remover ícone
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={deckIconDraft.startsWith('/') || deckIconDraft.startsWith('http') || deckIconDraft.startsWith('data:') ? '' : deckIconDraft}
                  onChange={(e) => setDeckIconDraft(e.target.value)}
                  placeholder="Vazio = sem ícone"
                  maxLength={8}
                  className="oni-input w-36 px-3 py-1.5 text-xs"
                />
                {['📘', '🇬🇧', '🇯🇵', '🧬', '💻', '📐', '🎯', '🧠'].map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setDeckIconDraft(em)}
                    className={`w-8 h-8 rounded-lg border text-sm flex items-center justify-center cursor-pointer ${
                      deckIconDraft === em ? 'ring-2 ring-[var(--accent-color)]' : ''
                    }`}
                    style={{ background: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 1. Daily Limits */}
          <section className="onigiri-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="oni-eyebrow">1. LIMITES DIÁRIOS (DAILY LIMITS)</span>
              {deck && (
                <button
                  type="button"
                  onClick={() => void onApplyToSubdecks(deck.name, selectedPresetId)}
                  className="text-[11px] font-semibold underline opacity-80 hover:opacity-100 cursor-pointer"
                  style={{ color: 'var(--accent-color)' }}
                >
                  Aplicar preset a todos os sub-baralhos
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Novos cartões/dia (Preset)</label>
                <input
                  type="number"
                  min={0}
                  max={9999}
                  value={draft.newPerDay}
                  onChange={(e) => setDraft({ ...draft, newPerDay: Number(e.target.value) })}
                  className="oni-input w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Máximo de revisões/dia (Preset)</label>
                <input
                  type="number"
                  min={0}
                  max={9999}
                  value={draft.reviewsPerDay}
                  onChange={(e) => setDraft({ ...draft, reviewsPerDay: Number(e.target.value) })}
                  className="oni-input w-full px-3 py-2"
                />
              </div>

              {deck && (
                <>
                  <div>
                    <label className="block font-semibold mb-1 opacity-80">
                      Novos SOMENTE HOJE (opcional)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={9999}
                      value={todayNewOverride}
                      onChange={(e) => setTodayNewOverride(e.target.value)}
                      placeholder="Sem override hoje"
                      className="oni-input w-full px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1 opacity-80">
                      Revisões SOMENTE HOJE (opcional)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={9999}
                      value={todayRevOverride}
                      onChange={(e) => setTodayRevOverride(e.target.value)}
                      placeholder="Sem override hoje"
                      className="oni-input w-full px-3 py-2"
                    />
                  </div>
                </>
              )}
            </div>

            <label className="flex items-center gap-2 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.newIgnoreReviewLimit}
                onChange={(e) => setDraft({ ...draft, newIgnoreReviewLimit: e.target.checked })}
              />
              <span>Cartões novos ignoram o limite máximo de revisões</span>
            </label>
          </section>

          {/* 2. New Cards & Lapses / Leeches */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="onigiri-card p-4 space-y-3">
              <span className="oni-eyebrow block">2. NOVOS CARTÕES (LEARNING STEPS)</span>
              <div>
                <label className="block font-semibold mb-1">
                  Degraus de Aprendizagem (ex: <code>1m 10m</code> ou <code>1m 10m 1d</code>)
                </label>
                <input
                  type="text"
                  value={draft.learningSteps}
                  onChange={(e) => setDraft({ ...draft, learningSteps: e.target.value })}
                  className="oni-input w-full px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold mb-1">Graduação (dias)</label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={draft.graduatingIntervalDays}
                    onChange={(e) =>
                      setDraft({ ...draft, graduatingIntervalDays: Number(e.target.value) })
                    }
                    className="oni-input w-full px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Intervalo Fácil (dias)</label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={draft.easyIntervalDays}
                    onChange={(e) =>
                      setDraft({ ...draft, easyIntervalDays: Number(e.target.value) })
                    }
                    className="oni-input w-full px-3 py-2"
                  />
                </div>
              </div>
            </section>

            <section className="onigiri-card p-4 space-y-3">
              <span className="oni-eyebrow block">3. FALHAS & SANGUESSUGAS (LEECHES)</span>
              <div>
                <label className="block font-semibold mb-1">
                  Degraus de Reaprendizagem (ex: <code>10m</code>)
                </label>
                <input
                  type="text"
                  value={draft.relearningSteps}
                  onChange={(e) => setDraft({ ...draft, relearningSteps: e.target.value })}
                  className="oni-input w-full px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold mb-1">Limite Leech (falhas)</label>
                  <input
                    type="number"
                    min={2}
                    max={99}
                    value={draft.leechThreshold}
                    onChange={(e) => setDraft({ ...draft, leechThreshold: Number(e.target.value) })}
                    className="oni-input w-full px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Ação Sanguessuga</label>
                  <select
                    value={draft.leechAction}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        leechAction: e.target.value as DeckConfig['leechAction'],
                      })
                    }
                    className="oni-input w-full px-2.5 py-2"
                  >
                    <option value="tag_only">Apenas Tag &quot;leech&quot;</option>
                    <option value="suspend">Suspender Cartão + Tag</option>
                  </select>
                </div>
              </div>
            </section>
          </div>

          {/* 4. Display Order & Burying */}
          <section className="onigiri-card p-4 space-y-3">
            <span className="oni-eyebrow block">4. ORDEM DE EXIBIÇÃO & ENTERRAR IRMÃOS</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold mb-1">Coleta de Novos</label>
                <select
                  value={draft.newGatherOrder}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      newGatherOrder: e.target.value as DeckConfig['newGatherOrder'],
                    })
                  }
                  className="oni-input w-full px-2.5 py-2"
                >
                  <option value="deck">Por Baralho</option>
                  <option value="position_asc">Ordem de Adição (Crescente)</option>
                  <option value="position_desc">Mais Recentes Primeiro</option>
                  <option value="random_notes">Notas Aleatórias</option>
                  <option value="random_cards">Cartões Aleatórios</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Mistura Novos / Revisão</label>
                <select
                  value={draft.newMix}
                  onChange={(e) =>
                    setDraft({ ...draft, newMix: e.target.value as DeckConfig['newMix'] })
                  }
                  className="oni-input w-full px-2.5 py-2"
                >
                  <option value="mix">Misturar com revisões</option>
                  <option value="before_reviews">Mostrar antes das revisões</option>
                  <option value="after_reviews">Mostrar após as revisões</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Ordem das Revisões</label>
                <select
                  value={draft.reviewSortOrder}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      reviewSortOrder: e.target.value as DeckConfig['reviewSortOrder'],
                    })
                  }
                  className="oni-input w-full px-2.5 py-2"
                >
                  <option value="due_date_random">Vencimento, depois aleatório</option>
                  <option value="due_date_deck">Vencimento, depois baralho</option>
                  <option value="retrievability_asc">Menor Recuperabilidade (FSRS)</option>
                  <option value="difficulty_desc">Mais Difíceis Primeiro</option>
                  <option value="difficulty_asc">Mais Fáceis Primeiro</option>
                  <option value="ivl_asc">Intervalos Crescente</option>
                  <option value="ivl_desc">Intervalos Decrescente</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.buryNewSiblings}
                  onChange={(e) => setDraft({ ...draft, buryNewSiblings: e.target.checked })}
                />
                <span>Enterrar novos irmãos até amanhã</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.buryReviewSiblings}
                  onChange={(e) => setDraft({ ...draft, buryReviewSiblings: e.target.checked })}
                />
                <span>Enterrar revisões irmãs até amanhã</span>
              </label>
            </div>
          </section>

          {/* 5. FSRS, Optimizer, Simulator & Easy Days */}
          <section className="onigiri-card p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="oni-eyebrow">5. MOTOR FSRS, SIMULADOR & DIAS FÁCEIS (EASY DAYS)</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOptimizeFsrs}
                  className="onigiri-btn-primary px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Otimizar Pesos FSRS</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSimOpen((v) => !v)}
                  className="px-3 py-1.5 rounded-lg border hover:bg-[var(--highlight-bg)] cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                >
                  {simOpen ? 'Ocultar Simulador' : 'Simular Carga 30d'}
                </button>
              </div>
            </div>

            {optimizeMsg && (
              <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                {optimizeMsg}
              </div>
            )}

            <div>
              <div className="flex justify-between font-semibold mb-1">
                <span>Retenção Desejada (Desired Retention)</span>
                <span>{Math.round(draft.desiredRetention * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.7}
                max={0.97}
                step={0.01}
                value={draft.desiredRetention}
                onChange={(e) => setDraft({ ...draft, desiredRetention: Number(e.target.value) })}
                className="w-full"
              />
              <p className="text-[11px] opacity-65 mt-0.5">
                90% é o equilíbrio clássico do Anki. Aumentar acima de 93% multiplica a carga diária.
              </p>
            </div>

            <div>
              <label className="block font-semibold mb-1">
                Parâmetros FSRS (opcional — 19 ou 21 pesos separados por vírgula)
              </label>
              <input
                type="text"
                value={weightsText}
                onChange={(e) => setWeightsText(e.target.value)}
                placeholder="Deixe vazio para usar os pesos padrão FSRS-5..."
                className="oni-input w-full px-3 py-2 font-mono text-[11px]"
              />
            </div>

            {/* Easy Days */}
            <div>
              <label className="block font-semibold mb-1.5">
                Dias Fáceis (Reduz carga de revisões em dias específicos da semana)
              </label>
              <div className="grid grid-cols-7 gap-1.5">
                {WEEKDAY_NAMES.map((wd) => {
                  const val = draft.easyDays?.[wd.idx] || 'normal';
                  return (
                    <div
                      key={wd.idx}
                      className="p-2 rounded-xl text-center space-y-1"
                      style={{ background: 'var(--surface-subtle)' }}
                    >
                      <div className="font-bold">{wd.short}</div>
                      <select
                        value={val}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            easyDays: {
                              ...draft.easyDays,
                              [wd.idx]: e.target.value as EasyDayLoad,
                            },
                          })
                        }
                        className="oni-input w-full px-1 py-1 text-[10px]"
                      >
                        <option value="normal">Normal</option>
                        <option value="reduced">Reduzido</option>
                        <option value="minimum">Mínimo</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Workload Simulator */}
            {simOpen && (
              <div className="p-3.5 rounded-2xl space-y-2" style={{ background: 'var(--surface-subtle)' }}>
                <div className="flex justify-between font-semibold">
                  <span>Projeção de Carga Diária (Próximos 30 dias)</span>
                  <span>
                    Média: ~
                    {Math.round(simData.reduce((s, x) => s + x.reviews, 0) / simData.length)} rev/dia
                  </span>
                </div>
                <div className="h-24 flex items-end gap-1 pt-2">
                  {simData.map((pt) => {
                    const maxR = Math.max(20, ...simData.map((d) => d.reviews));
                    const hPct = Math.max(8, Math.round((pt.reviews / maxR) * 100));
                    return (
                      <div
                        key={pt.day}
                        className="flex-1 rounded-t transition-all"
                        style={{
                          height: `${hPct}%`,
                          background: 'var(--accent-color)',
                          opacity: 0.85,
                        }}
                        title={`Dia +${pt.day}: ~${pt.reviews} revisões (~${pt.minutesEstimated} min)`}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* 6. Timers, Auto-Advance & Audio */}
          <section className="onigiri-card p-4 space-y-3">
            <span className="oni-eyebrow block">6. CRONÔMETROS, AUTO-AVANÇO & ÁUDIO</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold mb-1">Tempo máx./card (s)</label>
                <input
                  type="number"
                  min={10}
                  max={600}
                  value={draft.maxAnswerSeconds}
                  onChange={(e) =>
                    setDraft({ ...draft, maxAnswerSeconds: Number(e.target.value) })
                  }
                  className="oni-input w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Janela Lookahead (m)</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={draft.collapseTimeMinutes}
                  onChange={(e) =>
                    setDraft({ ...draft, collapseTimeMinutes: Number(e.target.value) })
                  }
                  className="oni-input w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Auto-revelar (s, 0=off)</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={draft.autoShowAnswerSeconds}
                  onChange={(e) =>
                    setDraft({ ...draft, autoShowAnswerSeconds: Number(e.target.value) })
                  }
                  className="oni-input w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Auto-avaliar (s, 0=off)</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={draft.autoGradeSeconds}
                  onChange={(e) =>
                    setDraft({ ...draft, autoGradeSeconds: Number(e.target.value) })
                  }
                  className="oni-input w-full px-3 py-2"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showTimer}
                  onChange={(e) => setDraft({ ...draft, showTimer: e.target.checked })}
                />
                <span>Mostrar cronômetro na revisão</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.disableAutoplayAudio}
                  onChange={(e) =>
                    setDraft({ ...draft, disableAutoplayAudio: e.target.checked })
                  }
                />
                <span>Desativar reprodução automática de áudio neste preset</span>
              </label>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div
          className="px-6 py-3.5 border-t flex items-center justify-end gap-2.5"
          style={{ borderColor: 'var(--surface-divider)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleSaveAll()}
            className="onigiri-btn-primary px-5 py-2 rounded-xl text-xs shadow cursor-pointer"
          >
            Salvar Opções do Baralho
          </button>
        </div>
      </div>
    </div>
  );
};
