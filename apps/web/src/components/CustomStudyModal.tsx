import React, { useMemo, useState } from 'react';
import { Filter, Sparkles, X } from 'lucide-react';
import type { Deck, FilteredDeckConfig, Note } from '@kortex/shared';

interface CustomStudyModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceDeck: Deck | null;
  notes: Note[];
  onIncreaseTodayLimits: (deck: Deck, extraNew: number, extraRev: number) => Promise<void>;
  onCreateOrRebuildFilteredDeck: (params: {
    deckId?: string;
    name: string;
    config: FilteredDeckConfig;
  }) => Promise<Deck>;
  onStartStudy: (deckId: string) => void;
}

type CustomMode =
  | 'increase_new'
  | 'increase_rev'
  | 'forgotten'
  | 'ahead'
  | 'preview_new'
  | 'by_tags';

export const CustomStudyModal: React.FC<CustomStudyModalProps> = ({
  isOpen,
  onClose,
  sourceDeck,
  notes,
  onIncreaseTodayLimits,
  onCreateOrRebuildFilteredDeck,
  onStartStudy,
}) => {
  const [tab, setTab] = useState<'wizard' | 'filtered'>(
    sourceDeck?.isFiltered ? 'filtered' : 'wizard'
  );
  const [mode, setMode] = useState<CustomMode>('increase_new');
  const [amount, setAmount] = useState<number>(20);
  const [daysParam, setDaysParam] = useState<number>(3);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  const [fName, setFName] = useState<string>(
    sourceDeck?.isFiltered
      ? sourceDeck.name
      : `Estudo Personalizado${sourceDeck ? ` · ${sourceDeck.name.split('::').pop()}` : ''}`
  );
  const [fQuery, setFQuery] = useState<string>(
    sourceDeck?.filteredConfig?.searchQuery ||
      (sourceDeck ? `deck:"${sourceDeck.name}" is:due` : 'is:due')
  );
  const [fLimit, setFLimit] = useState<number>(sourceDeck?.filteredConfig?.limit || 50);
  const [fSort, setFSort] = useState<FilteredDeckConfig['sortOrder']>(
    sourceDeck?.filteredConfig?.sortOrder || 'due_asc'
  );
  const [fReschedule, setFReschedule] = useState<boolean>(
    sourceDeck?.filteredConfig?.reschedule ?? true
  );

  const availableTags = useMemo(() => {
    const s = new Set<string>();
    for (const n of notes) {
      if (!n.deleted) for (const t of n.tags) s.add(t);
    }
    return Array.from(s).sort();
  }, [notes]);

  if (!isOpen) return null;

  const handleRunWizard = async () => {
    if (sourceDeck && mode === 'increase_new') {
      await onIncreaseTodayLimits(sourceDeck, Math.max(1, amount), 0);
      onStartStudy(sourceDeck.id);
      onClose();
      return;
    }
    if (sourceDeck && mode === 'increase_rev') {
      await onIncreaseTodayLimits(sourceDeck, 0, Math.max(1, amount));
      onStartStudy(sourceDeck.id);
      onClose();
      return;
    }

    const deckClause = sourceDeck ? `deck:"${sourceDeck.name}" ` : '';
    let searchQuery = `${deckClause}is:due`;
    let reschedule = true;

    if (mode === 'forgotten') {
      searchQuery = `${deckClause}rated:${Math.max(1, daysParam)}:1`;
      reschedule = false;
    } else if (mode === 'ahead') {
      searchQuery = `${deckClause}is:review prop:due<=${Math.max(1, daysParam)}`;
      reschedule = true;
    } else if (mode === 'preview_new') {
      searchQuery = `${deckClause}is:new added:${Math.max(1, daysParam)}`;
      reschedule = false;
    } else if (mode === 'by_tags') {
      const tagPart =
        selectedTags.length > 0
          ? `(${selectedTags.map((t) => `tag:${t}`).join(' OR ')})`
          : '';
      searchQuery = `${deckClause}${tagPart}`.trim() || 'is:new';
      reschedule = true;
    }

    const created = await onCreateOrRebuildFilteredDeck({
      name: `Estudo Personalizado · ${sourceDeck?.name.split('::').pop() || 'Sessão'}`,
      config: {
        searchQuery,
        limit: Math.max(1, amount),
        sortOrder: 'random',
        reschedule,
      },
    });
    onStartStudy(created.id);
    onClose();
  };

  const handleSaveFilteredDeck = async () => {
    const created = await onCreateOrRebuildFilteredDeck({
      deckId: sourceDeck?.isFiltered ? sourceDeck.id : undefined,
      name: fName.trim() || 'Baralho Filtrado',
      config: {
        searchQuery: fQuery.trim() || 'is:due',
        limit: Math.max(1, fLimit),
        sortOrder: fSort,
        reschedule: fReschedule,
      },
    });
    onStartStudy(created.id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="oni-modal-card w-full max-w-xl max-h-[88vh] overflow-y-auto p-5 sm:p-6 space-y-4 text-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Filter className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
            <h2 className="text-base font-bold">Estudo Personalizado & Baralhos Filtrados</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          className="flex p-1 rounded-xl font-semibold"
          style={{ background: 'var(--surface-input)' }}
        >
          <button
            type="button"
            onClick={() => setTab('wizard')}
            className="flex-1 py-2 rounded-lg cursor-pointer"
            style={{
              background: tab === 'wizard' ? 'var(--accent-color)' : 'transparent',
              color: tab === 'wizard' ? 'var(--accent-fg)' : 'var(--fg)',
            }}
          >
            Assistente Estudo Personalizado
          </button>
          <button
            type="button"
            onClick={() => setTab('filtered')}
            className="flex-1 py-2 rounded-lg cursor-pointer"
            style={{
              background: tab === 'filtered' ? 'var(--accent-color)' : 'transparent',
              color: tab === 'filtered' ? 'var(--accent-fg)' : 'var(--fg)',
            }}
          >
            Baralho Filtrado Avançado
          </button>
        </div>

        {tab === 'wizard' ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              {(
                [
                  { id: 'increase_new', label: 'Aumentar o limite de cartões novos de hoje' },
                  { id: 'increase_rev', label: 'Aumentar o limite de revisões de hoje' },
                  { id: 'forgotten', label: 'Revisar cartões esquecidos recentemente' },
                  { id: 'ahead', label: 'Adiantar revisões dos próximos dias' },
                  { id: 'preview_new', label: 'Pré-visualizar cartões novos recém-adicionados' },
                  { id: 'by_tags', label: 'Estudar por tags específicas' },
                ] as const
              ).map((opt) => (
                <label
                  key={opt.id}
                  className="flex items-center gap-2.5 p-2.5 rounded-xl border cursor-pointer"
                  style={{
                    borderColor: mode === opt.id ? 'var(--accent-color)' : 'var(--border)',
                    background: mode === opt.id ? 'var(--surface-subtle)' : 'transparent',
                  }}
                >
                  <input
                    type="radio"
                    name="customMode"
                    checked={mode === opt.id}
                    onChange={() => setMode(opt.id)}
                  />
                  <span className="font-medium">{opt.label}</span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Quantidade de cartões</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  className="oni-input w-full px-3 py-2"
                />
              </div>
              {(mode === 'forgotten' || mode === 'ahead' || mode === 'preview_new') && (
                <div>
                  <label className="block font-semibold mb-1">Janela em dias</label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={daysParam}
                    onChange={(e) => setDaysParam(Number(e.target.value))}
                    className="oni-input w-full px-3 py-2"
                  />
                </div>
              )}
            </div>

            {mode === 'by_tags' && (
              <div className="space-y-1.5">
                <span className="oni-eyebrow block">SELECIONAR TAGS</span>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 rounded-xl border" style={{ borderColor: 'var(--border)' }}>
                  {availableTags.length === 0 ? (
                    <span className="opacity-60">Nenhuma tag cadastrada nas notas ainda.</span>
                  ) : (
                    availableTags.map((tag) => {
                      const active = selectedTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setSelectedTags((prev) =>
                              active ? prev.filter((t) => t !== tag) : [...prev, tag]
                            )
                          }
                          className="px-2.5 py-1 rounded-full border cursor-pointer"
                          style={{
                            borderColor: active ? 'var(--accent-color)' : 'var(--border)',
                            background: active ? 'var(--highlight-bg)' : 'transparent',
                          }}
                        >
                          #{tag}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border cursor-pointer"
                style={{ borderColor: 'var(--border)' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleRunWizard()}
                className="onigiri-btn-primary px-5 py-2 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Construir & Estudar</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            <div>
              <label className="block font-semibold mb-1">Nome do Baralho Filtrado</label>
              <input
                type="text"
                value={fName}
                onChange={(e) => setFName(e.target.value)}
                className="oni-input w-full px-3 py-2"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">
                Filtro de Busca (Sintaxe Oficial do Anki)
              </label>
              <input
                type="text"
                value={fQuery}
                onChange={(e) => setFQuery(e.target.value)}
                placeholder='ex: deck:"Medicina" tag:prova (is:due OR is:new)'
                className="oni-input w-full px-3 py-2 font-mono"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Limite de Cartões</label>
                <input
                  type="number"
                  min={1}
                  max={9999}
                  value={fLimit}
                  onChange={(e) => setFLimit(Number(e.target.value))}
                  className="oni-input w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Cartões Selecionados Por</label>
                <select
                  value={fSort}
                  onChange={(e) => setFSort(e.target.value as FilteredDeckConfig['sortOrder'])}
                  className="oni-input w-full px-2.5 py-2"
                >
                  <option value="due_asc">Vencimento mais próximo</option>
                  <option value="oldest">Vistos há mais tempo</option>
                  <option value="random">Aleatório</option>
                  <option value="lapses_desc">Mais falhas (difíceis)</option>
                  <option value="ivl_asc">Intervalos crescentes</option>
                  <option value="ivl_desc">Intervalos decrescentes</option>
                  <option value="added_asc">Ordem de criação</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={fReschedule}
                onChange={(e) => setFReschedule(e.target.checked)}
              />
              <span>Reagendar cartões com base nas minhas respostas neste baralho</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border cursor-pointer"
                style={{ borderColor: 'var(--border)' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleSaveFilteredDeck()}
                className="onigiri-btn-primary px-5 py-2 rounded-xl cursor-pointer"
              >
                Reconstruir Baralho Filtrado
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
