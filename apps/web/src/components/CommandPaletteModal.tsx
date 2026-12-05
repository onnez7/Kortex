import React, { useEffect, useMemo, useState } from 'react';
import { Command, Play, Plus, Search, Settings, Sparkles, X } from 'lucide-react';
import type { Deck } from '@kortex/shared';

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  decks: Deck[];
  onStartStudy: (deckId?: string) => void;
  onSelectDeckOverview: (deckId: string) => void;
  onOpenDeckOptions: (deck: Deck) => void;
  onOpenAddCard: () => void;
  onOpenSettings: () => void;
  onOpenStats: () => void;
  onOpenBrowser: () => void;
  onOpenPrepStation: () => void;
  onOpenGames: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  decks,
  onStartStudy,
  onSelectDeckOverview,
  onOpenDeckOptions,
  onOpenAddCard,
  onOpenSettings,
  onOpenStats,
  onOpenBrowser,
  onOpenPrepStation,
  onOpenGames,
}) => {
  const [q, setQ] = useState('');

  useEffect(() => {
    if (isOpen) setQ('');
  }, [isOpen]);

  const actions = useMemo(() => {
    const base = [
      { id: 'add', label: '➕ Adicionar Novo Cartão', run: onOpenAddCard },
      { id: 'browse', label: '🔍 Abrir Navegador de Cartões Anki', run: onOpenBrowser },
      { id: 'stats', label: '📊 Abrir 12 Gráficos de Estatísticas', run: onOpenStats },
      { id: 'prep', label: '🗓️ Abrir Prep Station (Provas)', run: onOpenPrepStation },
      { id: 'games', label: '🍱 Abrir Nook Level & Jogos Kortex', run: onOpenGames },
      { id: 'settings', label: '🎨 Abrir Estúdio de Configurações Kortex', run: onOpenSettings },
      ...decks.flatMap((d) => [
        {
          id: `study-${d.id}`,
          label: `▶ Estudar Baralho: ${d.icon} ${d.name}`,
          run: () => onStartStudy(d.id),
        },
        {
          id: `ov-${d.id}`,
          label: `📖 Visão Geral: ${d.name}`,
          run: () => onSelectDeckOverview(d.id),
        },
        {
          id: `opt-${d.id}`,
          label: `⚙️ Opções FSRS: ${d.name}`,
          run: () => onOpenDeckOptions(d),
        },
      ]),
    ];

    if (!q.trim()) return base.slice(0, 14);
    const lower = q.toLowerCase();
    return base.filter((a) => a.label.toLowerCase().includes(lower)).slice(0, 16);
  }, [
    q,
    decks,
    onOpenAddCard,
    onOpenBrowser,
    onOpenStats,
    onOpenPrepStation,
    onOpenGames,
    onOpenSettings,
    onStartStudy,
    onSelectDeckOverview,
    onOpenDeckOptions,
  ]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-black/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="oni-modal-card w-full max-w-lg overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-4 py-3 border-b flex items-center gap-2.5"
          style={{ borderColor: 'var(--surface-divider)' }}
        >
          <Command className="w-4 h-4 opacity-60" />
          <input
            type="text"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && actions[0]) {
                actions[0].run();
                onClose();
              }
            }}
            placeholder="Buscar baralho, comando ou ferramenta (Enter para executar)..."
            className="bg-transparent flex-1 outline-none text-sm"
          />
          <button type="button" onClick={onClose} className="p-1 opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {actions.map((act) => (
            <button
              key={act.id}
              type="button"
              onClick={() => {
                act.run();
                onClose();
              }}
              className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[var(--highlight-bg)] font-medium transition-colors cursor-pointer"
            >
              {act.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
