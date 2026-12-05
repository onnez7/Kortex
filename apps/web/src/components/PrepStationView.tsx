import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  Edit3,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildDeckTree,
  calculatePrepPlanPace,
  type Card,
  type Deck,
  type DeckTreeNode,
  type FilteredDeckConfig,
  type PrepPlan,
  type UserSettings,
} from '@kortex/shared';

interface PrepStationViewProps {
  decks: Deck[];
  cards: Card[];
  settings: UserSettings;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
  onLaunchPlanStudy: (name: string, cfg: FilteredDeckConfig) => Promise<void>;
}

const PLAN_EMBLEMS = ['🎯', '🩺', '🇯🇵', '🇬🇧', '⚖️', '💻', '📐', '🏛️', '🧬', '🏆'];
const PLAN_COLORS = ['#89b4fa', '#34d399', '#f472b6', '#fbbf24', '#a78bfa', '#38bdf8', '#fb7185'];

export const PrepStationView: React.FC<PrepStationViewProps> = ({
  decks,
  cards,
  settings,
  onUpdateSettings,
  onLaunchPlanStudy,
}) => {
  const st = settings.studyTools;
  const plans = st?.prepPlans || [];
  const quotes =
    st?.prepQuotes && st.prepQuotes.length > 0
      ? st.prepQuotes
      : [
          'Pequenos passos todos os dias constroem resultados extraordinários.',
          'A repetição espaçada transforma esforço curto em memória permanente.',
          'Confie no processo: cada cartão revisado aproxima você da aprovação.',
        ];

  const [quoteIdx, setQuoteIdx] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [examDate, setExamDate] = useState(() => {
    const d = new Date(Date.now() + 30 * 86_400_000);
    return d.toISOString().slice(0, 10);
  });
  const [bufferDays, setBufferDays] = useState(3);
  const [includeSuspended, setIncludeSuspended] = useState(false);
  const [planColor, setPlanColor] = useState('#89b4fa');
  const [planEmblem, setPlanEmblem] = useState('🎯');
  const [selectedDeckIds, setSelectedDeckIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (quotes.length < 2) return;
    const timer = window.setInterval(() => {
      setQuoteIdx((i) => (i + 1) % quotes.length);
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [quotes.length]);

  const deckTree = useMemo(
    () => buildDeckTree(decks.filter((d) => !d.isFiltered), cards),
    [decks, cards]
  );

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    const d = new Date(Date.now() + 30 * 86_400_000);
    setExamDate(d.toISOString().slice(0, 10));
    setBufferDays(3);
    setIncludeSuspended(false);
    setPlanColor('#89b4fa');
    setPlanEmblem('🎯');
    setSelectedDeckIds([]);
    setNotes('');
  };

  const startEditPlan = (plan: PrepPlan) => {
    setEditingId(plan.id);
    setTitle(plan.title);
    setExamDate(plan.examDate);
    setBufferDays(plan.bufferDays);
    setIncludeSuspended(Boolean(plan.includeSuspended));
    setPlanColor(plan.color || '#89b4fa');
    setPlanEmblem(plan.thumbnailUrl || '🎯');
    setSelectedDeckIds(plan.deckIds);
    setNotes(plan.notes || '');
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || selectedDeckIds.length === 0) return;
    const item: PrepPlan = {
      id: editingId || `prep_${crypto.randomUUID().slice(0, 8)}`,
      title: title.trim(),
      examDate,
      deckIds: selectedDeckIds,
      bufferDays: Math.max(0, bufferDays),
      includeSuspended,
      thumbnailUrl: planEmblem,
      color: planColor,
      notes: notes.trim(),
      createdAt: editingId
        ? plans.find((p) => p.id === editingId)?.createdAt || Date.now()
        : Date.now(),
    };

    const nextPlans = editingId
      ? plans.map((p) => (p.id === editingId ? item : p))
      : [...plans, item];

    await onUpdateSettings({
      ...settings,
      studyTools: {
        ...settings.studyTools!,
        prepPlans: nextPlans,
      },
    });
    resetForm();
  };

  const handleRemovePlan = async (id: string) => {
    await onUpdateSettings({
      ...settings,
      studyTools: {
        ...settings.studyTools!,
        prepPlans: plans.filter((p) => p.id !== id),
      },
    });
    if (editingId === id) resetForm();
  };

  const toggleDeckId = (id: string) => {
    setSelectedDeckIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const renderHierarchicalSelector = (nodes: DeckTreeNode[]): React.ReactNode =>
    nodes.map((n) => {
      const checked = selectedDeckIds.includes(n.deck.id);
      return (
        <React.Fragment key={n.deck.id}>
          <button
            type="button"
            onClick={() => toggleDeckId(n.deck.id)}
            className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl hover:bg-[var(--highlight-bg)] text-left transition-colors cursor-pointer"
            style={{
              paddingLeft: `${10 + n.depth * 18}px`,
              background: checked ? 'var(--highlight-bg)' : 'transparent',
            }}
          >
            <span className="flex items-center gap-2 min-w-0">
              <span
                className="w-4 h-4 rounded border flex items-center justify-center shrink-0"
                style={{
                  borderColor: checked ? planColor : 'var(--border)',
                  background: checked ? planColor : 'transparent',
                  color: '#111827',
                }}
              >
                {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
              </span>
              {n.deck.icon && <span>{n.deck.icon}</span>}
              <span className="truncate font-medium">{n.shortName}</span>
            </span>
            <span className="text-[10.5px] opacity-60 tabular-nums shrink-0">
              {n.counts.totalCards} cartões
            </span>
          </button>
          {n.children.length > 0 && renderHierarchicalSelector(n.children)}
        </React.Fragment>
      );
    });

  const cardSurfaceStyle: React.CSSProperties = {
    borderRadius: `${st?.prepWidgetRadiusPx ?? 16}px`,
    backdropFilter: `blur(${st?.prepWidgetBlurPx ?? 14}px)`,
    opacity: (st?.prepWidgetOpacityPct ?? 95) / 100,
    fontSize: `${st?.prepWidgetScalePct ?? 100}%`,
  };

  return (
    <div className="max-w-5xl mx-auto py-5 px-4 sm:px-6 space-y-4 pb-24 md:pb-10 text-xs">
      {/* Header + Rotating Quote Banner */}
      <div className="onigiri-card p-5 space-y-3" style={cardSurfaceStyle}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CalendarClock className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
            <div>
              <h1 className="text-base font-bold">
                Central de Estudos (Prep Station · FSRS)
              </h1>
              <p className="text-[11px] opacity-65">
                Planejador hierárquico de provas e metas com projeção semanal automática
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setQuoteIdx((i) => (i + 1) % quotes.length)}
            className="px-3 py-1.5 rounded-full border inline-flex items-center gap-1.5 text-[11px] hover:bg-[var(--highlight-bg)] cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
            title="Próxima frase motivacional"
          >
            <RefreshCw className="w-3 h-3 opacity-70" />
            <span>Nova inspiração</span>
          </button>
        </div>

        <div
          className="px-4 py-2.5 rounded-xl flex items-center gap-2.5 text-xs italic"
          style={{ background: 'var(--surface-subtle)' }}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-color)' }} />
          <span>&ldquo;{quotes[quoteIdx % quotes.length]}&rdquo;</span>
        </div>
      </div>

      {/* Create / Edit Plan Form */}
      <form onSubmit={handleSavePlan} className="onigiri-card p-5 space-y-4" style={cardSurfaceStyle}>
        <div className="flex items-center justify-between">
          <span className="oni-eyebrow">
            {editingId ? 'EDITANDO PLANO DE ESTUDO' : 'CRIAR NOVO PLANO DE PROVA / META'}
          </span>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 text-[11px] opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Cancelar Edição
            </button>
          )}
        </div>

        {/* Emblem + Color Picker Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold mr-1">Ícone:</span>
            {PLAN_EMBLEMS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => setPlanEmblem(em)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-base cursor-pointer"
                style={{
                  background: planEmblem === em ? 'var(--highlight-bg)' : 'var(--surface-subtle)',
                  border: `1.5px solid ${planEmblem === em ? planColor : 'transparent'}`,
                }}
              >
                {em}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-semibold mr-1">Cor:</span>
            {PLAN_COLORS.map((col) => (
              <button
                key={col}
                type="button"
                onClick={() => setPlanColor(col)}
                className="w-6 h-6 rounded-full cursor-pointer"
                style={{
                  background: col,
                  boxShadow: planColor === col ? '0 0 0 2px #fff' : undefined,
                }}
              />
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-semibold mb-1">Nome da Prova / Meta</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="ex: Residência / Concurso / JLPT N2"
              className="oni-input w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Data-Alvo</label>
            <input
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="oni-input w-full px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Dias de Margem (Buffer Final)</label>
            <input
              type="number"
              min={0}
              max={90}
              value={bufferDays}
              onChange={(e) => setBufferDays(Number(e.target.value))}
              className="oni-input w-full px-3 py-2"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block font-semibold">
              Seletor Hierárquico de Baralhos ({selectedDeckIds.length} selecionados)
            </label>
            <div
              className="max-h-44 overflow-y-auto p-2 rounded-xl border space-y-0.5"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
            >
              {deckTree.length === 0 ? (
                <p className="opacity-60 p-2">Nenhum baralho criado ainda.</p>
              ) : (
                renderHierarchicalSelector(deckTree)
              )}
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3">
            <div>
              <label className="block font-semibold mb-1">Observações / Tópicos Prioritários</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Priorizar questões erradas nos últimos 10 dias..."
                className="oni-input w-full p-2.5 text-xs"
              />
            </div>

            <label className="flex items-center gap-2 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={includeSuspended}
                onChange={(e) => setIncludeSuspended(e.target.checked)}
              />
              <span>Incluir cartões suspensos no cálculo e sessão de estudo</span>
            </label>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!title.trim() || selectedDeckIds.length === 0}
            className="onigiri-btn-primary px-5 py-2.5 rounded-xl inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{editingId ? 'Salvar Alterações do Plano' : 'Criar Plano na Central de Estudos'}</span>
          </button>
        </div>
      </form>

      {/* Active Plans Grid with Weekly Bar Chart & Numbers */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {plans.length === 0 ? (
          <div className="onigiri-card p-8 text-center opacity-65 col-span-full">
            Nenhum plano ativo ainda. Crie sua próxima prova ou meta acima para visualizar o gráfico semanal FSRS!
          </div>
        ) : (
          plans.map((plan) => {
            const pace = calculatePrepPlanPace(plan, cards, decks);
            const planDecks = decks.filter((d) => plan.deckIds.includes(d.id));
            const statusLabels = {
              on_track: { text: 'No Ritmo Ideal', cls: 'bg-emerald-500/20 text-emerald-300' },
              tight: { text: 'Ritmo Intenso', cls: 'bg-amber-500/20 text-amber-300' },
              overdue: { text: 'Prazo Vencido', cls: 'bg-rose-500/20 text-rose-300' },
              completed: { text: '100% Dominado!', cls: 'bg-sky-500/20 text-sky-300' },
            };
            const badge = statusLabels[pace.status];
            const maxBar = Math.max(10, ...pace.weeklyProjection.map((w) => w.totalLoad));

            return (
              <div
                key={plan.id}
                className="onigiri-card p-5 space-y-4 flex flex-col justify-between border-t-4"
                style={{ ...cardSurfaceStyle, borderTopColor: plan.color || 'var(--accent-color)' }}
              >
                <div className="space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-xl shrink-0"
                        style={{ background: `${plan.color || '#89b4fa'}24` }}
                      >
                        {plan.thumbnailUrl || '🎯'}
                      </span>
                      <div>
                        <h3 className="text-base font-bold leading-tight">{plan.title}</h3>
                        <p className="opacity-65 text-[11px] mt-0.5">
                          Data: <b>{plan.examDate}</b> · Faltam{' '}
                          <b>{Math.max(0, pace.daysRemaining)}d</b> ({pace.effectiveStudyDays}d úteis · margem {plan.bufferDays}d)
                        </p>
                      </div>
                    </div>
                    <span className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold shrink-0 ${badge.cls}`}>
                      {badge.text}
                    </span>
                  </div>

                  {plan.notes && (
                    <p className="text-[11px] opacity-75 italic px-2.5 py-1.5 rounded-lg" style={{ background: 'var(--surface-subtle)' }}>
                      {plan.notes}
                    </p>
                  )}

                  {/* 3 KPI Metrics */}
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2.5 rounded-xl" style={{ background: 'var(--surface-subtle)' }}>
                      <div className="text-[10px] opacity-65">NOVOS/DIA</div>
                      <div className="text-lg font-bold tabular-nums" style={{ color: plan.color }}>
                        {pace.requiredNewPerDay}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl" style={{ background: 'var(--surface-subtle)' }}>
                      <div className="text-[10px] opacity-65">REVISÕES/DIA</div>
                      <div className="text-lg font-bold text-emerald-400 tabular-nums">
                        ~{pace.estimatedReviewsPerDay}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl" style={{ background: 'var(--surface-subtle)' }}>
                      <div className="text-[10px] opacity-65">DOMÍNIO</div>
                      <div className="text-lg font-bold tabular-nums">{pace.masteryPct}%</div>
                    </div>
                  </div>

                  {/* Weekly Bar Chart with Numbers on Bars */}
                  <div className="p-3 rounded-xl space-y-2" style={{ background: 'var(--surface-subtle)' }}>
                    <div className="flex justify-between text-[10.5px] opacity-75 font-semibold">
                      <span>PROJEÇÃO SEMANAL DE CARGA (CARTÕES/DIA)</span>
                      <span>{pace.totalCards} cartões no plano</span>
                    </div>
                    <div className="grid grid-cols-7 gap-1.5 items-end h-24 pt-3">
                      {pace.weeklyProjection.map((d, idx) => {
                        const hPct = Math.max(8, Math.round((d.totalLoad / maxBar) * 100));
                        return (
                          <div key={idx} className="flex flex-col items-center justify-end h-full gap-1">
                            <span className="text-[9.5px] font-bold tabular-nums opacity-85">
                              {d.totalLoad}
                            </span>
                            <div className="w-full flex-1 flex items-end">
                              <div
                                className="w-full rounded-t-md transition-all"
                                style={{
                                  height: `${hPct}%`,
                                  background: plan.color || 'var(--accent-color)',
                                  opacity: idx === 0 ? 1 : 0.72,
                                }}
                                title={`${d.dayLabel}: ${d.newCards} novos + ${d.reviewCards} revisões`}
                              />
                            </div>
                            <span className="text-[9.5px] opacity-65">{d.dayLabel}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEditPlan(plan)}
                      className="p-2 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
                      title="Editar plano"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRemovePlan(plan.id)}
                      className="p-2 rounded-xl text-red-400 hover:bg-red-500/15 cursor-pointer"
                      title="Excluir plano"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const deckQuery = planDecks.map((d) => `deck:"${d.name}"`).join(' OR ');
                      const suspClause = plan.includeSuspended ? '' : ' -is:suspended';
                      void onLaunchPlanStudy(`Prep · ${plan.title}`, {
                        searchQuery: `(${deckQuery}) (is:due OR is:new)${suspClause}`,
                        limit: Math.max(20, pace.requiredNewPerDay + pace.estimatedReviewsPerDay),
                        sortOrder: 'due_asc',
                        reschedule: true,
                      });
                    }}
                    className="onigiri-btn-primary px-4 py-2 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Estudar Meta de Hoje</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
