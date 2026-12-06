import type React from 'react';
import { useDeferredValue, useMemo, useState } from 'react';
import {
  CalendarClock,
  Edit3,
  FileText,
  FileUp,
  FolderPlus,
  Gamepad2,
  Info,
  Plus,
  Search,
  Table2,
  X,
} from 'lucide-react';
import type { Card, Deck, MobileHapticsIntensity, Note } from '@kortex/shared';
import { triggerHaptic } from '../lib/nativeBridge.js';

function stripHtmlFast(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export type MobileSubViewId = 'browser' | 'hashi' | 'prep' | 'games' | 'fullStats' | 'social';

interface MobileExploreTabProps {
  decks: Deck[];
  cards: Card[];
  notes: Note[];
  hapticsIntensity: MobileHapticsIntensity;
  onEditNote: (note: Note, deckId?: string) => void;
  onOpenCardInfo: (card: Card) => void;
  onOpenApkgModal: () => void;
  onOpenCreateDeck: () => void;
  onOpenQuickAdd: () => void;
  onOpenSubView: (view: MobileSubViewId) => void;
}

export const MobileExploreTab: React.FC<MobileExploreTabProps> = ({
  decks,
  cards,
  notes,
  hapticsIntensity,
  onEditNote,
  onOpenCardInfo,
  onOpenApkgModal,
  onOpenCreateDeck,
  onOpenQuickAdd,
  onOpenSubView,
}) => {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  const deckNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of decks) {
      if (!d.deleted) map.set(d.id, d.name);
    }
    return map;
  }, [decks]);

  const cardByNoteId = useMemo(() => {
    const map = new Map<string, Card>();
    for (const c of cards) {
      if (!c.deleted && !map.has(c.noteId)) {
        map.set(c.noteId, c);
      }
    }
    return map;
  }, [cards]);

  const searchableNotes = useMemo(() => {
    const items: Array<{
      note: Note;
      card?: Card;
      deckName: string;
      front: string;
      back: string;
      haystack: string;
    }> = [];
    for (const note of notes) {
      if (note.deleted) continue;
      const card = cardByNoteId.get(note.id);
      if (!card) continue;
      const deckName = deckNameById.get(card.deckId) || 'Baralho';
      const front = stripHtmlFast(note.fields[0] || '');
      const back = stripHtmlFast(note.fields[1] || '');
      const extra = note.fields.slice(2).map(stripHtmlFast).join(' ');
      const tagsStr = (note.tags || []).join(' ');
      items.push({
        note,
        card,
        deckName,
        front,
        back,
        haystack: `${front} ${back} ${extra} ${deckName} ${tagsStr}`.toLowerCase(),
      });
    }
    return items;
  }, [notes, cardByNoteId, deckNameById]);

  const searchResults = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return [];
    const out: typeof searchableNotes = [];
    for (const item of searchableNotes) {
      if (item.haystack.includes(q)) {
        out.push(item);
        if (out.length >= 30) break;
      }
    }
    return out;
  }, [deferredQuery, searchableNotes]);

  const tools: Array<{
    title: string;
    desc: string;
    icon: React.ReactNode;
    onClick: () => void;
  }> = [
    {
      title: 'Cartão Rápido',
      desc: 'Criar básico ou cloze agora',
      icon: <Plus className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />,
      onClick: onOpenQuickAdd,
    },
    {
      title: 'Importar .apkg',
      desc: 'Pacotes Anki & zstd',
      icon: <FileUp className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />,
      onClick: onOpenApkgModal,
    },
    {
      title: 'Novo Baralho',
      desc: 'Organize em pastas ::',
      icon: <FolderPlus className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />,
      onClick: onOpenCreateDeck,
    },
    {
      title: 'Navegador',
      desc: 'Sintaxe Anki & ações em lote',
      icon: <Table2 className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />,
      onClick: () => onOpenSubView('browser'),
    },
    {
      title: 'Notas Hashi',
      desc: 'Resumos e mnemônicos',
      icon: <FileText className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />,
      onClick: () => onOpenSubView('hashi'),
    },
    {
      title: 'Central Prep',
      desc: 'Metas e provas agendadas',
      icon: <CalendarClock className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />,
      onClick: () => onOpenSubView('prep'),
    },
    {
      title: 'Jogos & Mascote',
      desc: 'Loja Nook, missões e XP',
      icon: <Gamepad2 className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />,
      onClick: () => onOpenSubView('games'),
    },
  ];

  return (
    <div className="px-4 pt-2 pb-6 space-y-5">
      <header className="kortex-mobile-safe-top space-y-1">
        <h1 className="text-xl font-extrabold tracking-tight">Explorar & Ferramentas</h1>
        <p className="text-xs" style={{ color: 'var(--fg-subtle)' }}>
          Pesquise suas {searchableNotes.length} notas offline ou abra módulos Kortex.
        </p>
      </header>

      {/* Search Cards Box */}
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar cartões, tags ou baralho..."
          className="oni-input w-full pl-10 pr-9 py-3 text-sm rounded-2xl"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Limpar busca"
            className="w-8 h-8 rounded-full flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 opacity-70"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Live Search Results OR Tool Grid */}
      {query.trim() ? (
        <section className="space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wider opacity-65 px-1">
            Resultados ({searchResults.length}{searchResults.length === 30 ? '+' : ''})
          </div>
          {searchResults.length === 0 ? (
            <div
              className="p-5 rounded-[20px] border text-center text-xs opacity-75"
              style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
            >
              Nenhum cartão encontrado para "{query.trim()}".
            </div>
          ) : (
            <div className="space-y-2">
              {searchResults.map(({ note, card, deckName, front, back }) => (
                <div
                  key={note.id}
                  className="p-3.5 rounded-[18px] border flex items-start justify-between gap-2.5"
                  style={{
                    background: 'var(--surface-glass)',
                    borderColor: 'var(--border-glass)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      void triggerHaptic('light', hapticsIntensity);
                      onEditNote(note, card?.deckId);
                    }}
                    className="flex-1 min-w-0 text-left space-y-1 cursor-pointer"
                  >
                    <div
                      className="text-[10.5px] font-semibold truncate"
                      style={{ color: 'var(--accent-color)' }}
                    >
                      {deckName}
                    </div>
                    <div className="text-sm font-semibold line-clamp-2 leading-snug">
                      {front || '(Sem frente)'}
                    </div>
                    {back && (
                      <div className="text-xs line-clamp-1 opacity-70">{back}</div>
                    )}
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {card && (
                      <button
                        type="button"
                        onClick={() => onOpenCardInfo(card)}
                        aria-label="Informações do cartão"
                        className="w-9 h-9 rounded-xl flex items-center justify-center opacity-75 hover:opacity-100 cursor-pointer"
                        style={{ background: 'var(--surface-subtle)' }}
                      >
                        <Info className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onEditNote(note, card?.deckId)}
                      aria-label="Editar nota"
                      className="w-9 h-9 rounded-xl flex items-center justify-center opacity-75 hover:opacity-100 cursor-pointer"
                      style={{ background: 'var(--surface-subtle)' }}
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="grid grid-cols-2 gap-2.5">
          {tools.map((tool) => (
            <button
              key={tool.title}
              type="button"
              onClick={() => {
                void triggerHaptic('light', hapticsIntensity);
                tool.onClick();
              }}
              className="p-4 rounded-[22px] border text-left space-y-2.5 cursor-pointer active:scale-[0.98] transition-transform"
              style={{
                background: 'var(--surface-glass)',
                borderColor: 'var(--border-glass)',
              }}
            >
              <div
                className="w-10 h-10 rounded-2xl flex items-center justify-center"
                style={{ background: 'color-mix(in srgb, var(--accent-color) 15%, transparent)' }}
              >
                {tool.icon}
              </div>
              <div>
                <div className="text-[13px] font-bold leading-snug">{tool.title}</div>
                <div className="text-[11px] mt-0.5 leading-snug" style={{ color: 'var(--fg-subtle)' }}>
                  {tool.desc}
                </div>
              </div>
            </button>
          ))}
        </section>
      )}
    </div>
  );
};
