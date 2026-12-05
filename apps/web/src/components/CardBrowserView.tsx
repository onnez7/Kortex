import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  CornerLeftUp,
  Droplet,
  Edit3,
  Eye,
  EyeOff,
  Flame,
  Flag,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Info,
  MoreHorizontal,
  PanelLeft,
  PauseCircle,
  Pin,
  PlayCircle,
  Plus,
  Replace,
  RotateCcw,
  Search,
  Share2,
  Sliders,
  Sparkles,
  Star,
  StickyNote,
  Tag,
  Trash2,
  TrendingUp,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import {
  buildDeckTree,
  computeCardRetrievability,
  filterCardsByAnkiQuery,
  getLanguagePack,
  renderCardContent,
  type AppLanguage,
  type Card,
  type CardFlag,
  type Deck,
  type DeckTreeNode,
  type HashiNote,
  type Note,
  type Notetype,
  type ReviewLogEntry,
} from '@kortex/shared';
import { getMediaBaseUrl, resolveMediaUrl } from '../lib/apiClient.js';
import { sanitizeCardHtml } from '../lib/sanitizeHtml.js';
import {
  clampMenuPosition,
  computeDeckDropZone,
  TodoistDropLine,
  type DeckDropZone,
} from './DeckDragDropHelper.js';

interface CardBrowserViewProps {
  mode: 'browser' | 'hashi';
  language?: AppLanguage;
  initialQuery?: string;
  iconStyle?: 'minimal' | 'emoji';
  decks: Deck[];
  notetypes: Notetype[];
  notes: Note[];
  cards: Card[];
  revlogs: ReviewLogEntry[];
  hashiNotes: HashiNote[];
  onEditNote: (note: Note) => void;
  onDeleteNote: (noteId: string) => void;
  onDeleteNotes?: (noteIds: string[]) => Promise<void>;
  onOpenCardInfo: (card: Card) => void;
  onToggleSuspendCard: (card: Card) => void;
  onResetCard: (card: Card) => void;
  onCloseBrowser?: () => void;
  onOpenAddCard?: (deckId?: string) => void;
  onRenameDeck?: (deck: Deck) => void;
  onCreateSubdeck?: (parentName: string) => void;
  onReparentDeck?: (draggedDeckId: string, newParentDeckName: string | null) => void;
  onOpenDeckOptions?: (deck: Deck) => void;
  onOpenShareDeck?: (deck: Deck) => void;
  onDeleteDeck?: (deck: Deck) => void;
  onBatchAction: (
    cardIds: string[],
    op:
      | { type: 'move_deck'; deckId: string }
      | { type: 'suspend'; value: boolean }
      | { type: 'bury'; value: boolean }
      | { type: 'flag'; flag: CardFlag }
      | { type: 'reset' }
      | { type: 'set_due_days'; spec: string }
      | { type: 'reposition'; start: number; step: number; randomize: boolean }
      | { type: 'add_tag'; tag: string }
      | { type: 'remove_tag'; tag: string }
      | { type: 'find_replace'; find: string; replace: string; useRegex: boolean }
  ) => Promise<void>;
  onSaveHashiNote: (item: Partial<HashiNote> & { title: string; content: string }) => void;
  onDeleteHashiNote: (item: HashiNote, permanent?: boolean) => void;
}

const PAPER_COLORS = [
  { label: 'Vidro Tema', value: '' },
  { label: 'Amarelo Post-it', value: 'rgba(253, 224, 71, 0.18)' },
  { label: 'Sakura Rosa', value: 'rgba(249, 168, 212, 0.18)' },
  { label: 'Matcha Verde', value: 'rgba(134, 239, 172, 0.18)' },
  { label: 'Céu Azul', value: 'rgba(125, 211, 252, 0.18)' },
  { label: 'Lavanda', value: 'rgba(216, 180, 254, 0.18)' },
];

const FLAG_DEFS: Array<{ f: CardFlag; name: string; col: string }> = [
  { f: 1, name: 'Vermelha', col: '#ef4444' },
  { f: 2, name: 'Laranja', col: '#f97316' },
  { f: 3, name: 'Verde', col: '#22c55e' },
  { f: 4, name: 'Azul', col: '#3b82f6' },
  { f: 5, name: 'Rosa', col: '#ec4899' },
  { f: 6, name: 'Turquesa', col: '#14b8a6' },
  { f: 7, name: 'Roxa', col: '#a855f7' },
];

const FLAG_COLOR_BY_NUM: Record<number, string> = Object.fromEntries(
  FLAG_DEFS.map((fl) => [fl.f, fl.col])
);

const BROWSER_SIDEBAR_STORAGE_KEY = 'kortex_browser_sidebar_w';

type SortColumn = 'front' | 'deck' | 'due' | 'state' | 'ivl' | 'stability' | 'lapses';

const BrowserSortHeader: React.FC<{
  col: SortColumn;
  label: string;
  sortBy: SortColumn;
  sortDir: 'asc' | 'desc';
  onSort: (col: SortColumn) => void;
  className?: string;
}> = ({ col, label, sortBy, sortDir, onSort, className = '' }) => {
  const active = sortBy === col;
  return (
    <th className={`p-2.5 select-none ${className}`}>
      <button
        type="button"
        onClick={() => onSort(col)}
        className="inline-flex items-center gap-1 oni-eyebrow hover:opacity-100 cursor-pointer"
        style={{ opacity: active ? 1 : 0.72 }}
      >
        <span>{label}</span>
        {active &&
          (sortDir === 'asc' ? (
            <ArrowUp className="w-3 h-3" />
          ) : (
            <ArrowDown className="w-3 h-3" />
          ))}
      </button>
    </th>
  );
};

type ActiveBrowserDialog =
  | null
  | { type: 'move_deck'; cardIds: string[] }
  | { type: 'add_tag'; cardIds: string[] }
  | { type: 'remove_tag'; cardIds: string[] }
  | { type: 'set_due'; cardIds: string[] }
  | { type: 'reposition'; cardIds: string[] }
  | { type: 'confirm_delete'; noteIds: string[]; cardCount: number };

type CardContextMenuState = {
  x: number;
  y: number;
  card: Card;
  note: Note;
  targetCardIds: string[];
} | null;

type SidebarContextMenuState =
  | null
  | { kind: 'deck'; x: number; y: number; node: DeckTreeNode }
  | { kind: 'query_item'; x: number; y: number; label: string; token: string };

function formatDueDate(card: Card): string {
  if (card.suspended) return 'Suspenso';
  if (card.buried) return 'Enterrado';
  if (card.state === 0) {
    return card.customPosition !== undefined ? `Novo #${card.customPosition}` : 'Novo';
  }
  const diffDays = Math.round((card.due - Date.now()) / 86_400_000);
  if (diffDays <= 0) return 'Hoje';
  if (diffDays === 1) return 'Amanhã';
  if (diffDays < 30) return `em ${diffDays}d`;
  return new Date(card.due).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export const CardBrowserView: React.FC<CardBrowserViewProps> = ({
  mode,
  language,
  initialQuery,
  iconStyle = 'minimal',
  decks,
  notetypes,
  notes,
  cards,
  revlogs,
  hashiNotes,
  onEditNote,
  onDeleteNote,
  onDeleteNotes,
  onOpenCardInfo,
  onToggleSuspendCard,
  onResetCard,
  onCloseBrowser,
  onOpenAddCard,
  onRenameDeck,
  onCreateSubdeck,
  onReparentDeck,
  onOpenDeckOptions,
  onOpenShareDeck,
  onDeleteDeck,
  onBatchAction,
  onSaveHashiNote,
  onDeleteHashiNote,
}) => {
  const [query, setQuery] = useState(initialQuery || '');
  useEffect(() => {
    if (initialQuery !== undefined) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  const [viewMode, setViewMode] = useState<'cards' | 'notes'>('cards');
  const [sortBy, setSortBy] = useState<SortColumn>('due');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [lastClickedIdx, setLastClickedIdx] = useState<number | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Resizable & collapsible Browser sidebar
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    if (typeof window === 'undefined') return 260;
    const saved = Number(window.localStorage.getItem(BROWSER_SIDEBAR_STORAGE_KEY));
    return Number.isFinite(saved) && saved >= 180 && saved <= 480 ? saved : 260;
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [collapsedDecks, setCollapsedDecks] = useState<Record<string, boolean>>({});

  // Todoist drag-and-drop inside Browser deck tree + card-to-deck drop
  const [draggingDeckId, setDraggingDeckId] = useState<string | null>(null);
  const [draggingCardIds, setDraggingCardIds] = useState<string[] | null>(null);
  const [deckDropZone, setDeckDropZone] = useState<DeckDropZone | null>(null);
  const [cardDropDeckId, setCardDropDeckId] = useState<string | null>(null);

  // Context menus & themed modals (no window.prompt!)
  const [cardCtxMenu, setCardCtxMenu] = useState<CardContextMenuState>(null);
  const [sidebarCtxMenu, setSidebarCtxMenu] = useState<SidebarContextMenuState>(null);
  const [dialog, setDialog] = useState<ActiveBrowserDialog>(null);
  const [dialogDeckId, setDialogDeckId] = useState('');
  const [dialogDeckFilter, setDialogDeckFilter] = useState('');
  const [dialogTagInput, setDialogTagInput] = useState('');
  const [dialogDueSpec, setDialogDueSpec] = useState('0');
  const [dialogRepoStart, setDialogRepoStart] = useState(1);
  const [dialogRepoStep, setDialogRepoStep] = useState(1);
  const [dialogRepoRandom, setDialogRepoRandom] = useState(false);
  const [dialogBusy, setDialogBusy] = useState(false);

  // Find & Replace inline bar
  const [findReplaceOpen, setFindReplaceOpen] = useState(false);
  const [findStr, setFindStr] = useState('');
  const [replaceStr, setReplaceStr] = useState('');
  const [useRegex, setUseRegex] = useState(false);

  // Hashi state
  const [hashiView, setHashiView] = useState<'active' | 'trash'>('active');
  const [hashiSearch, setHashiSearch] = useState('');
  const [newHashiTitle, setNewHashiTitle] = useState('');
  const [newHashiBody, setNewHashiBody] = useState('');
  const [newHashiColor, setNewHashiColor] = useState('');

  const cardMenuRef = useRef<HTMLDivElement | null>(null);
  const sidebarMenuRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(560);
  const langBr = getLanguagePack(language).ui.browser;

  const noteById = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  const deckById = useMemo(() => new Map(decks.map((d) => [d.id, d])), [decks]);
  const ntById = useMemo(() => new Map(notetypes.map((nt) => [nt.id, nt])), [notetypes]);
  const deckTree = useMemo(() => buildDeckTree(decks, cards), [decks, cards]);

  const nonFilteredDecksSorted = useMemo(
    () =>
      decks
        .filter((d) => !d.deleted && !d.isFiltered)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [decks]
  );

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const n of notes) if (!n.deleted) for (const t of n.tags) s.add(t);
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [notes]);

  const draggedDeck = useMemo(
    () => (draggingDeckId ? decks.find((d) => d.id === draggingDeckId) || null : null),
    [draggingDeckId, decks]
  );

  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    if (tableScrollRef.current) {
      tableScrollRef.current.scrollTop = 0;
    }
    setScrollTop(0);
  }, [deferredQuery, viewMode, sortBy, sortDir]);

  useEffect(() => {
    const el = tableScrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    setViewportHeight(el.clientHeight || 560);
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.height > 0) {
          setViewportHeight(entry.contentRect.height);
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode]);

  const filteredCards = useMemo(() => {
    const matched = filterCardsByAnkiQuery(deferredQuery, {
      cards,
      notes,
      decks,
      notetypes,
      revlogs,
    });

    const deduped =
      viewMode === 'notes'
        ? (() => {
            const seen = new Set<string>();
            return matched.filter((c) => {
              if (seen.has(c.noteId)) return false;
              seen.add(c.noteId);
              return true;
            });
          })()
        : matched;

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...deduped].sort((a, b) => {
      if (sortBy === 'front') {
        const fa = (noteById.get(a.noteId)?.fields[0] || '').replace(/<[^>]*>/g, '');
        const fb = (noteById.get(b.noteId)?.fields[0] || '').replace(/<[^>]*>/g, '');
        return fa.localeCompare(fb, 'pt-BR') * dir;
      }
      if (sortBy === 'deck') {
        const da = deckById.get(a.deckId)?.name || '';
        const db = deckById.get(b.deckId)?.name || '';
        return da.localeCompare(db, 'pt-BR') * dir;
      }
      if (sortBy === 'state') {
        const sa = a.suspended ? 10 : a.buried ? 9 : a.state;
        const sb = b.suspended ? 10 : b.buried ? 9 : b.state;
        return (sa - sb) * dir;
      }
      if (sortBy === 'ivl') return (a.scheduledDays - b.scheduledDays) * dir;
      if (sortBy === 'stability') return (a.stability - b.stability) * dir;
      if (sortBy === 'lapses') return (a.lapses - b.lapses) * dir;
      return (a.due - b.due) * dir;
    });
  }, [
    cards,
    notes,
    decks,
    notetypes,
    revlogs,
    deferredQuery,
    viewMode,
    sortBy,
    sortDir,
    noteById,
    deckById,
  ]);

  const ROW_HEIGHT = 42;
  const OVERSCAN = 15;
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIdx = Math.min(
    filteredCards.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN
  );
  const virtualSlice = useMemo(
    () => filteredCards.slice(startIdx, endIdx),
    [filteredCards, startIdx, endIdx]
  );
  const topSpacerPx = startIdx * ROW_HEIGHT;
  const bottomSpacerPx = Math.max(0, (filteredCards.length - endIdx) * ROW_HEIGHT);
  const selectedArray = useMemo(() => Array.from(selectedIds), [selectedIds]);

  const activeCard = useMemo(() => {
    if (activeCardId) {
      const found = filteredCards.find((c) => c.id === activeCardId);
      if (found) return found;
    }
    if (selectedArray.length > 0) {
      const found = filteredCards.find((c) => c.id === selectedArray[0]);
      if (found) return found;
    }
    return filteredCards[0] || null;
  }, [activeCardId, filteredCards, selectedArray]);

  const activePreview = useMemo(() => {
    if (!previewOpen || !activeCard) return null;
    const note = noteById.get(activeCard.noteId);
    const nt = note ? ntById.get(note.notetypeId) : undefined;
    const deck = deckById.get(activeCard.deckId);
    if (!note || !nt) return null;
    return {
      card: activeCard,
      note,
      deck,
      rendered: renderCardContent({
        notetype: nt,
        fields: note.fields,
        tags: note.tags,
        deckName: deck?.name || '',
        cardOrd: activeCard.ord,
        mediaBaseUrl: getMediaBaseUrl(),
      }),
    };
  }, [previewOpen, activeCard, noteById, ntById, deckById]);

  const openMoveDeckDialog = (cardIds: string[]) => {
    if (cardIds.length === 0) return;
    const firstCard = cards.find((c) => c.id === cardIds[0]);
    setDialogDeckId(firstCard?.deckId || nonFilteredDecksSorted[0]?.id || '');
    setDialogDeckFilter('');
    setDialog({ type: 'move_deck', cardIds });
  };

  const openDeleteConfirmForCards = (cardIds: string[]) => {
    const uniqueNoteIds = Array.from(
      new Set(
        cardIds
          .map((cid) => cards.find((c) => c.id === cid)?.noteId)
          .filter((id): id is string => Boolean(id))
      )
    );
    if (uniqueNoteIds.length === 0) return;
    setDialog({ type: 'confirm_delete', noteIds: uniqueNoteIds, cardCount: cardIds.length });
  };

  // Close context menus on outside click & handle Anki-like keyboard shortcuts
  useEffect(() => {
    if (mode !== 'browser') return;
    const onDocDown = (e: MouseEvent) => {
      if (cardMenuRef.current && !cardMenuRef.current.contains(e.target as Node)) {
        setCardCtxMenu(null);
      }
      if (sidebarMenuRef.current && !sidebarMenuRef.current.contains(e.target as Node)) {
        setSidebarCtxMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCardCtxMenu(null);
        setSidebarCtxMenu(null);
        if (dialog) {
          setDialog(null);
          return;
        }
        if (selectedIds.size > 0) setSelectedIds(new Set());
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean((e.target as HTMLElement | null)?.isContentEditable);
      if (isEditable || dialog) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedIds(new Set(filteredCards.map((c) => c.id)));
      } else if (mod && e.key.toLowerCase() === 'd' && selectedArray.length > 0) {
        e.preventDefault();
        openMoveDeckDialog(selectedArray);
      } else if (mod && e.key.toLowerCase() === 'j' && selectedArray.length > 0) {
        e.preventDefault();
        const selectedCards = selectedArray
          .map((id) => cards.find((c) => c.id === id))
          .filter((c): c is Card => Boolean(c));
        const allSuspended = selectedCards.length > 0 && selectedCards.every((c) => c.suspended);
        void onBatchAction(selectedArray, { type: 'suspend', value: !allSuspended });
      } else if (e.key === 'Delete' && selectedArray.length > 0) {
        e.preventDefault();
        openDeleteConfirmForCards(selectedArray);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, dialog, selectedIds, selectedArray, filteredCards, cards]);

  if (mode === 'hashi') {
    const visibleNotes = hashiNotes.filter((hn) => {
      const inTrash = Boolean(hn.trashedAt);
      if (hashiView === 'trash' ? !inTrash : inTrash) return false;
      if (!hashiSearch.trim()) return true;
      const q = hashiSearch.toLowerCase();
      return hn.title.toLowerCase().includes(q) || hn.content.toLowerCase().includes(q);
    });

    return (
      <div className="max-w-5xl mx-auto py-4 px-4 space-y-4 pb-24 md:pb-8">
        <div className="onigiri-card px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <StickyNote className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
            <h1 className="text-base font-bold">Hashi Notes · Caderno & Post-its</h1>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <input
              type="text"
              value={hashiSearch}
              onChange={(e) => setHashiSearch(e.target.value)}
              placeholder="Buscar nas anotações..."
              className="oni-input px-3 py-1.5"
            />
            <button
              type="button"
              onClick={() => setHashiView(hashiView === 'active' ? 'trash' : 'active')}
              className="px-3 py-1.5 rounded-xl border inline-flex items-center gap-1.5 cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
            >
              {hashiView === 'active' ? (
                <>
                  {iconStyle === 'emoji' ? <span>🗑</span> : <Trash2 className="w-3.5 h-3.5 opacity-75" />}
                  <span>Lixeira</span>
                </>
              ) : (
                <>
                  <ArrowLeft className="w-3.5 h-3.5 opacity-75" />
                  <span>Voltar às Notas</span>
                </>
              )}
            </button>
          </div>
        </div>

        {hashiView === 'active' && (
          <div className="onigiri-card p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newHashiTitle}
                onChange={(e) => setNewHashiTitle(e.target.value)}
                placeholder="Título da anotação..."
                className="oni-input flex-1 px-3 py-2 text-sm"
              />
              <select
                value={newHashiColor}
                onChange={(e) => setNewHashiColor(e.target.value)}
                className="oni-input px-3 py-2 text-xs"
              >
                {PAPER_COLORS.map((p) => (
                  <option key={p.label} value={p.value}>
                    Cor: {p.label}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              rows={3}
              value={newHashiBody}
              onChange={(e) => setNewHashiBody(e.target.value)}
              placeholder="Resumos rápidos, mnemônicos, fórmulas ou observações de estudo..."
              className="oni-input w-full p-3 text-sm"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (!newHashiBody.trim() && !newHashiTitle.trim()) return;
                  onSaveHashiNote({
                    title: newHashiTitle || 'Nota Rápida',
                    content: newHashiBody,
                    color: newHashiColor,
                  });
                  setNewHashiTitle('');
                  setNewHashiBody('');
                }}
                className="onigiri-btn-primary px-4 py-2 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Criar Hashi Note</span>
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {visibleNotes.map((hn) => (
            <div
              key={hn.id}
              className="onigiri-card p-4 space-y-2 flex flex-col justify-between"
              style={hn.color ? { background: hn.color } : undefined}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-sm flex items-center gap-1.5">
                    {hn.pinned &&
                      (iconStyle === 'emoji' ? (
                        <span className="text-amber-400">📌</span>
                      ) : (
                        <Pin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      ))}
                    <span>{hn.title}</span>
                  </h3>
                  <div className="flex items-center gap-1">
                    {!hn.trashedAt ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onSaveHashiNote({ ...hn, pinned: !hn.pinned })
                          }
                          className="p-1 rounded hover:bg-[var(--highlight-bg)] cursor-pointer"
                          title="Fixar no Bento Dashboard"
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteHashiNote(hn, false)}
                          className="p-1 rounded hover:bg-red-500/20 text-red-400 cursor-pointer"
                          title="Mover para a lixeira"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onSaveHashiNote({ ...hn, trashedAt: null })}
                          className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[11px] cursor-pointer"
                        >
                          Restaurar
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteHashiNote(hn, true)}
                          className="px-2 py-0.5 rounded bg-red-500/20 text-red-400 text-[11px] cursor-pointer"
                        >
                          Excluir Definitivo
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <p className="text-xs opacity-90 whitespace-pre-wrap mt-2 leading-relaxed">
                  {hn.content}
                </p>
              </div>
              <div className="text-[11px] opacity-55 pt-2">
                {new Date(hn.updatedAt).toLocaleDateString('pt-BR')}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ---- Browser Helpers ----

  const applyFilterToken = (token: string, modeArg: 'replace' | 'append' | 'exclude' = 'replace') => {
    if (!token) {
      setQuery('');
      return;
    }
    if (modeArg === 'exclude') {
      const neg = token.startsWith('-') ? token : `-${token}`;
      setQuery((prev) => (prev.trim() ? `${prev.trim()} ${neg}` : neg));
      return;
    }
    if (modeArg === 'append') {
      setQuery((prev) => (prev.trim() ? `${prev.trim()} ${token}` : token));
      return;
    }
    setQuery(token);
  };

  const handleSortClick = (col: SortColumn) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'ivl' || col === 'stability' || col === 'lapses' ? 'desc' : 'asc');
    }
  };

  const handleRowClick = (e: React.MouseEvent, card: Card, idx: number) => {
    setActiveCardId(card.id);
    if (e.shiftKey && lastClickedIdx !== null) {
      const start = Math.min(lastClickedIdx, idx);
      const end = Math.max(lastClickedIdx, idx);
      const rangeIds = filteredCards.slice(start, end + 1).map((c) => c.id);
      setSelectedIds((prev) => {
        const next = new Set(e.ctrlKey || e.metaKey ? prev : []);
        rangeIds.forEach((id) => next.add(id));
        return next;
      });
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(card.id)) next.delete(card.id);
        else next.add(card.id);
        return next;
      });
      setLastClickedIdx(idx);
      return;
    }
    setSelectedIds(new Set([card.id]));
    setLastClickedIdx(idx);
  };

  const toggleCheckbox = (cardId: string, idx: number) => {
    setActiveCardId(cardId);
    setLastClickedIdx(idx);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) next.delete(cardId);
      else next.add(cardId);
      return next;
    });
  };

  const openCardMenuAt = (e: React.MouseEvent, card: Card, note: Note, idx: number) => {
    e.preventDefault();
    e.stopPropagation();
    setSidebarCtxMenu(null);
    setActiveCardId(card.id);
    setLastClickedIdx(idx);
    let targetCardIds = selectedArray;
    if (!selectedIds.has(card.id)) {
      setSelectedIds(new Set([card.id]));
      targetCardIds = [card.id];
    }
    setCardCtxMenu({
      x: e.clientX,
      y: e.clientY,
      card,
      note,
      targetCardIds,
    });
  };

  const startBrowserSidebarResize = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const baseW = sidebarWidth;
    let latestW = baseW;
    setIsResizingSidebar(true);

    const onMove = (ev: PointerEvent) => {
      latestW = Math.max(180, Math.min(480, Math.round(baseW + (ev.clientX - startX))));
      setSidebarWidth(latestW);
    };
    const onEnd = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      setIsResizingSidebar(false);
      try {
        window.localStorage.setItem(BROWSER_SIDEBAR_STORAGE_KEY, String(latestW));
      } catch {
        // Ignore storage errors
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };

  const playAudioFile = (filename: string) => {
    try {
      audioRef.current?.pause();
      const audio = new Audio(resolveMediaUrl(filename));
      audioRef.current = audio;
      void audio.play();
    } catch {
      // Ignore playback errors
    }
  };

  const toggleSection = (key: string) =>
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));

  const BROWSER_INDENT_STEP = 14;

  const renderBrowserDeckNodes = (nodes: DeckTreeNode[]): React.ReactNode =>
    nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const isExpanded = !collapsedDecks[node.deck.name];
      const deckToken = `deck:"${node.deck.name}"`;
      const isSelectedQuery = query.trim() === deckToken;
      const isDraggingThis = draggingDeckId === node.deck.id;
      const activeDrop =
        deckDropZone && deckDropZone.targetDeckId === node.deck.id ? deckDropZone : null;
      const isCardTarget = cardDropDeckId === node.deck.id && !node.deck.isFiltered;
      const emojiPrefix =
        node.deck.icon &&
        !node.deck.icon.startsWith('/') &&
        !node.deck.icon.startsWith('http') &&
        !node.deck.icon.startsWith('data:')
          ? node.deck.icon
          : '';

      return (
        <React.Fragment key={node.deck.id}>
          <div
            draggable={Boolean(onReparentDeck)}
            onDragStart={(e) => {
              if (!onReparentDeck) return;
              e.stopPropagation();
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', `deck:${node.deck.id}`);
              setDraggingDeckId(node.deck.id);
              setDraggingCardIds(null);
            }}
            onDragOver={(e) => {
              if (draggingCardIds && draggingCardIds.length > 0 && !node.deck.isFiltered) {
                e.preventDefault();
                e.stopPropagation();
                setCardDropDeckId(node.deck.id);
                return;
              }
              if (draggedDeck && onReparentDeck) {
                e.preventDefault();
                e.stopPropagation();
                const zone = computeDeckDropZone({
                  draggedDeck,
                  targetNode: node,
                  clientX: e.clientX,
                  clientY: e.clientY,
                  rect: e.currentTarget.getBoundingClientRect(),
                  indentStep: BROWSER_INDENT_STEP,
                  basePaddingPx: 6,
                });
                setDeckDropZone(zone);
              }
            }}
            onDragLeave={() => {
              if (cardDropDeckId === node.deck.id) setCardDropDeckId(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (draggingCardIds && draggingCardIds.length > 0 && !node.deck.isFiltered) {
                void onBatchAction(draggingCardIds, { type: 'move_deck', deckId: node.deck.id });
                setDraggingCardIds(null);
                setCardDropDeckId(null);
                return;
              }
              if (draggingDeckId && draggedDeck && onReparentDeck) {
                const zone =
                  activeDrop ||
                  computeDeckDropZone({
                    draggedDeck,
                    targetNode: node,
                    clientX: e.clientX,
                    clientY: e.clientY,
                    rect: e.currentTarget.getBoundingClientRect(),
                    indentStep: BROWSER_INDENT_STEP,
                    basePaddingPx: 6,
                  });
                if (zone) {
                  onReparentDeck(draggingDeckId, zone.targetParentName);
                }
              }
              setDraggingDeckId(null);
              setDeckDropZone(null);
            }}
            onDragEnd={() => {
              setDraggingDeckId(null);
              setDeckDropZone(null);
              setCardDropDeckId(null);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setCardCtxMenu(null);
              setSidebarCtxMenu({ kind: 'deck', x: e.clientX, y: e.clientY, node });
            }}
            className={`group relative flex items-center justify-between gap-1.5 pr-2 py-1 min-h-[28px] rounded-lg transition-colors select-none cursor-pointer ${
              isDraggingThis ? 'opacity-45' : ''
            }`}
            style={{
              paddingLeft: `${6 + node.depth * BROWSER_INDENT_STEP}px`,
              background: isCardTarget
                ? 'color-mix(in srgb, var(--accent-color) 20%, transparent)'
                : activeDrop?.isNesting
                ? 'color-mix(in srgb, var(--accent-color) 16%, transparent)'
                : isSelectedQuery
                ? 'var(--highlight-bg)'
                : undefined,
              outline: isCardTarget ? '1.5px solid var(--accent-color)' : undefined,
            }}
          >
            {activeDrop && (
              <TodoistDropLine
                indentPx={6 + activeDrop.indentDepth * BROWSER_INDENT_STEP}
                position={activeDrop.position}
                label={activeDrop.label}
              />
            )}

            <div className="flex items-center gap-1 min-w-0 flex-1">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCollapsedDecks((p) => ({ ...p, [node.deck.name]: !p[node.deck.name] }));
                  }}
                  className="w-4 h-4 flex items-center justify-center rounded opacity-65 hover:opacity-100 shrink-0 cursor-pointer"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-4 shrink-0" />
              )}

              <button
                type="button"
                onClick={(e) => {
                  if (e.altKey) applyFilterToken(deckToken, 'exclude');
                  else if (e.shiftKey || e.ctrlKey || e.metaKey) applyFilterToken(deckToken, 'append');
                  else applyFilterToken(deckToken, 'replace');
                }}
                title={node.deck.name}
                className="flex items-center gap-1.5 min-w-0 flex-1 text-left leading-snug cursor-pointer"
              >
                {emojiPrefix ? (
                  <span className="shrink-0 text-[12px]">{emojiPrefix}</span>
                ) : hasChildren ? (
                  isExpanded ? (
                    <FolderOpen className="w-3.5 h-3.5 opacity-65 shrink-0" />
                  ) : (
                    <Folder className="w-3.5 h-3.5 opacity-65 shrink-0" />
                  )
                ) : null}
                <span
                  className={`truncate ${isSelectedQuery ? 'font-semibold' : 'font-normal'} ${
                    node.deck.isFiltered ? 'text-sky-400' : ''
                  }`}
                >
                  {node.shortName}
                </span>
              </button>
            </div>

            <span className="text-[10.5px] opacity-55 tabular-nums shrink-0">
              {node.counts.totalCards}
            </span>
          </div>

          {hasChildren && isExpanded && renderBrowserDeckNodes(node.children)}
        </React.Fragment>
      );
    });

  return (
    <div className="max-w-[1600px] mx-auto h-full flex flex-col py-3 px-3 sm:px-4 gap-3 pb-24 md:pb-4 text-xs">
      {/* Top Anki Browser Header Bar */}
      <div className="onigiri-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          {onCloseBrowser && (
            <button
              type="button"
              onClick={onCloseBrowser}
              className="px-2.5 py-1.5 rounded-lg border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1.5 font-semibold cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
              title="Sair do Navegador Anki"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{langBr.back}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="p-1.5 rounded-lg border hover:bg-[var(--highlight-bg)] cursor-pointer"
            style={{
              borderColor: 'var(--border)',
              background: sidebarOpen ? 'var(--highlight-bg)' : 'transparent',
            }}
            title={sidebarOpen ? 'Ocultar barra lateral do Navegador' : 'Mostrar barra lateral do Navegador'}
          >
            <PanelLeft className="w-3.5 h-3.5" />
          </button>

          <h1 className="text-sm sm:text-base font-bold">
            {langBr.title}{' '}
            <span className="opacity-65 font-normal text-xs">
              ({filteredCards.length} {viewMode === 'cards' ? langBr.cards.toLowerCase() : langBr.notes.toLowerCase()})
            </span>
          </h1>

          <div
            className="inline-flex p-0.5 rounded-lg font-semibold"
            style={{ background: 'var(--surface-input)' }}
          >
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className="px-2.5 py-1 rounded-md cursor-pointer"
              style={{
                background: viewMode === 'cards' ? 'var(--accent-color)' : 'transparent',
                color: viewMode === 'cards' ? 'var(--accent-fg)' : 'var(--fg)',
              }}
            >
              {langBr.cards}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('notes')}
              className="px-2.5 py-1 rounded-md cursor-pointer"
              style={{
                background: viewMode === 'notes' ? 'var(--accent-color)' : 'transparent',
                color: viewMode === 'notes' ? 'var(--accent-fg)' : 'var(--fg)',
              }}
            >
              {langBr.notes}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 flex-1 max-w-3xl justify-end">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Sintaxe Anki: deck:"..." tag:leech is:due prop:ivl>=21 -is:suspended'
              className="oni-input w-full pl-8 pr-8 py-1.5 font-mono text-xs"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded opacity-60 hover:opacity-100 cursor-pointer"
                title="Limpar busca"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setPreviewOpen((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1.5 font-semibold cursor-pointer"
            style={{
              borderColor: 'var(--border)',
              background: previewOpen ? 'var(--highlight-bg)' : 'transparent',
            }}
            title="Alternar pré-visualização do cartão selecionado"
          >
            {previewOpen ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{langBr.preview}</span>
          </button>

          {onOpenAddCard && (
            <button
              type="button"
              onClick={() => onOpenAddCard(activeCard?.deckId)}
              className="onigiri-btn-primary px-3 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{langBr.add}</span>
            </button>
          )}
        </div>
      </div>

      {/* Batch Action Bar when cards are selected */}
      {selectedArray.length > 0 && (
        <div
          className="onigiri-card px-3.5 py-2 flex flex-wrap items-center gap-1.5 border shrink-0"
          style={{ borderColor: 'var(--accent-color)' }}
        >
          <span className="font-bold mr-1">
            {selectedArray.length} selecionado{selectedArray.length > 1 ? 's' : ''}:
          </span>

          <button
            type="button"
            onClick={() => openMoveDeckDialog(selectedArray)}
            className="px-2.5 py-1 rounded-lg border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1 cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            <FolderInput className="w-3.5 h-3.5" />
            <span>Alterar Baralho</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDialogTagInput('');
              setDialog({ type: 'add_tag', cardIds: selectedArray });
            }}
            className="px-2.5 py-1 rounded-lg border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1 cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>+ Tag</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDialogTagInput('');
              setDialog({ type: 'remove_tag', cardIds: selectedArray });
            }}
            className="px-2.5 py-1 rounded-lg border hover:bg-[var(--highlight-bg)] cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            − Tag
          </button>

          <button
            type="button"
            onClick={() => void onBatchAction(selectedArray, { type: 'suspend', value: true })}
            className="px-2.5 py-1 rounded-lg border hover:bg-[var(--highlight-bg)] cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            Suspender
          </button>

          <button
            type="button"
            onClick={() => void onBatchAction(selectedArray, { type: 'suspend', value: false })}
            className="px-2.5 py-1 rounded-lg border hover:bg-[var(--highlight-bg)] cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            Reativar
          </button>

          <button
            type="button"
            onClick={() => {
              setDialogDueSpec('0');
              setDialog({ type: 'set_due', cardIds: selectedArray });
            }}
            className="px-2.5 py-1 rounded-lg border hover:bg-[var(--highlight-bg)] cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            Vencimento
          </button>

          <button
            type="button"
            onClick={() => {
              setDialogRepoStart(1);
              setDialogRepoStep(1);
              setDialogRepoRandom(false);
              setDialog({ type: 'reposition', cardIds: selectedArray });
            }}
            className="px-2.5 py-1 rounded-lg border hover:bg-[var(--highlight-bg)] cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            Reposicionar
          </button>

          <button
            type="button"
            onClick={() => setFindReplaceOpen((v) => !v)}
            className="px-2.5 py-1 rounded-lg border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1 cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            <Replace className="w-3.5 h-3.5" />
            <span>Substituir</span>
          </button>

          <button
            type="button"
            onClick={() => openDeleteConfirmForCards(selectedArray)}
            className="px-2.5 py-1 rounded-lg border border-red-500/35 hover:bg-red-500/15 text-red-400 inline-flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Excluir</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="ml-auto opacity-70 hover:opacity-100 underline cursor-pointer"
          >
            Limpar
          </button>
        </div>
      )}

      {findReplaceOpen && selectedArray.length > 0 && (
        <div className="onigiri-card p-3 flex flex-wrap items-center gap-2 shrink-0">
          <input
            type="text"
            value={findStr}
            onChange={(e) => setFindStr(e.target.value)}
            placeholder="Localizar..."
            className="oni-input px-3 py-1.5"
          />
          <input
            type="text"
            value={replaceStr}
            onChange={(e) => setReplaceStr(e.target.value)}
            placeholder="Substituir por..."
            className="oni-input px-3 py-1.5"
          />
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={useRegex}
              onChange={(e) => setUseRegex(e.target.checked)}
            />
            <span>Regex</span>
          </label>
          <button
            type="button"
            onClick={async () => {
              await onBatchAction(selectedArray, {
                type: 'find_replace',
                find: findStr,
                replace: replaceStr,
                useRegex,
              });
              setFindReplaceOpen(false);
            }}
            className="onigiri-btn-primary px-3.5 py-1.5 rounded-lg cursor-pointer"
          >
            Aplicar nas {selectedArray.length} selecionadas
          </button>
        </div>
      )}

      {/* Main Desktop Split Pane: Resizable Filter/Deck Sidebar + Drag Divider + Table (& Preview) */}
      <div
        className={`flex-1 flex flex-col lg:flex-row min-h-0 gap-3 lg:gap-0 ${
          isResizingSidebar ? 'select-none' : ''
        }`}
      >
        {sidebarOpen && (
          <>
            <aside
              className="onigiri-card p-3 space-y-3 overflow-y-auto shrink-0 max-h-[38vh] lg:max-h-none lg:h-full w-full lg:w-[var(--browser-sb-w)]"
              style={
                {
                  '--browser-sb-w': `${sidebarWidth}px`,
                } as React.CSSProperties
              }
            >
              {/* Section: Baralhos (Hierarchical Tree with Todoist Drag & Drop + Card Drop) */}
              <div
                className="space-y-0.5"
                onDragOver={(e) => {
                  if (!draggingDeckId || !onReparentDeck) return;
                  e.preventDefault();
                  setDeckDropZone({
                    targetDeckId: '__root__',
                    position: 'bottom',
                    targetParentName: null,
                    indentDepth: 0,
                    isNesting: false,
                    label: 'Mover para a raiz',
                  });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (draggingDeckId && onReparentDeck) {
                    onReparentDeck(draggingDeckId, null);
                  }
                  setDraggingDeckId(null);
                  setDeckDropZone(null);
                }}
              >
                <button
                  type="button"
                  onClick={() => toggleSection('decks')}
                  className="w-full flex items-center justify-between px-1 py-1 oni-eyebrow hover:opacity-100 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1">
                    {collapsedSections.decks ? (
                      <ChevronRight className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                    {langBr.decks} ({decks.filter((d) => !d.deleted).length})
                  </span>
                  {onCreateSubdeck && (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCreateSubdeck('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.stopPropagation();
                          onCreateSubdeck('');
                        }
                      }}
                      className="p-0.5 rounded hover:bg-[var(--highlight-bg)]"
                      title="Criar novo baralho"
                    >
                      <Plus className="w-3 h-3" />
                    </span>
                  )}
                </button>
                {!collapsedSections.decks && (
                  <div className="space-y-[2px]">
                    {renderBrowserDeckNodes(deckTree)}
                    {draggingDeckId && onReparentDeck && (
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDeckDropZone({
                            targetDeckId: '__root__',
                            position: 'bottom',
                            targetParentName: null,
                            indentDepth: 0,
                            isNesting: false,
                            label: 'Mover para a raiz',
                          });
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onReparentDeck(draggingDeckId, null);
                          setDraggingDeckId(null);
                          setDeckDropZone(null);
                        }}
                        className="relative mt-1 py-2.5 px-2 rounded-lg text-[10.5px] text-center opacity-75"
                      >
                        {deckDropZone?.targetDeckId === '__root__' ? (
                          <TodoistDropLine indentPx={6} position="top" label="Mover para a raiz" />
                        ) : (
                          <span className="opacity-60">Solte aqui para mover para a raiz</span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Section: Filtros Rápidos */}
              <div className="space-y-0.5 pt-1 border-t" style={{ borderColor: 'var(--surface-divider)' }}>
                <button
                  type="button"
                  onClick={() => toggleSection('filters')}
                  className="w-full flex items-center gap-1 px-1 py-1 oni-eyebrow hover:opacity-100 cursor-pointer"
                >
                  {collapsedSections.filters ? (
                    <ChevronRight className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                  <span>{langBr.quickFilters}</span>
                </button>
                {!collapsedSections.filters &&
                  [
                    { label: langBr.allCollection, emoji: '📚', icon: <BookOpen className="w-3.5 h-3.5 opacity-75 shrink-0" />, q: '' },
                    { label: langBr.dueToday, emoji: '⏰', icon: <Clock className="w-3.5 h-3.5 opacity-75 shrink-0" />, q: 'is:due' },
                    { label: langBr.newCards, emoji: '🆕', icon: <Sparkles className="w-3.5 h-3.5 opacity-75 shrink-0" />, q: 'is:new' },
                    { label: langBr.learning, emoji: '🔥', icon: <Flame className="w-3.5 h-3.5 opacity-75 shrink-0" />, q: 'is:learn' },
                    { label: langBr.review, emoji: '📈', icon: <TrendingUp className="w-3.5 h-3.5 opacity-75 shrink-0" />, q: 'is:review' },
                    { label: langBr.suspended, emoji: '⏸', icon: <PauseCircle className="w-3.5 h-3.5 opacity-75 shrink-0" />, q: 'is:suspended' },
                    { label: langBr.buried, emoji: '🕳', icon: <Archive className="w-3.5 h-3.5 opacity-75 shrink-0" />, q: 'is:buried' },
                    { label: langBr.leeches, emoji: '🩸', icon: <Droplet className="w-3.5 h-3.5 opacity-75 shrink-0" />, q: 'tag:leech' },
                    { label: langBr.marked, emoji: '★', icon: <Star className="w-3.5 h-3.5 opacity-75 shrink-0" />, q: 'tag:marked' },
                    { label: langBr.addedToday, emoji: '➕', icon: <Plus className="w-3.5 h-3.5 opacity-75 shrink-0" />, q: 'added:1' },
                    { label: langBr.studiedToday, emoji: '✅', icon: <CheckCircle2 className="w-3.5 h-3.5 opacity-75 shrink-0" />, q: 'rated:1' },
                    { label: langBr.againToday, emoji: '❌', icon: <XCircle className="w-3.5 h-3.5 opacity-75 shrink-0" />, q: 'rated:1:1' },
                  ].map((f) => (
                    <button
                      key={f.label}
                      type="button"
                      onClick={(e) => {
                        if (e.altKey && f.q) applyFilterToken(f.q, 'exclude');
                        else if ((e.shiftKey || e.ctrlKey || e.metaKey) && f.q) applyFilterToken(f.q, 'append');
                        else applyFilterToken(f.q, 'replace');
                      }}
                      onContextMenu={(e) => {
                        if (!f.q) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setCardCtxMenu(null);
                        setSidebarCtxMenu({
                          kind: 'query_item',
                          x: e.clientX,
                          y: e.clientY,
                          label: f.label,
                          token: f.q,
                        });
                      }}
                      className="w-full flex items-center gap-2 text-left px-2 py-1 min-h-[27px] rounded-lg hover:bg-[var(--highlight-bg)] truncate cursor-pointer"
                      style={{
                        background: query.trim() === f.q ? 'var(--highlight-bg)' : 'transparent',
                        fontWeight: query.trim() === f.q ? 600 : 400,
                      }}
                    >
                      {iconStyle === 'emoji' ? <span>{f.emoji}</span> : f.icon}
                      <span className="truncate">{f.label}</span>
                    </button>
                  ))}
              </div>

              {/* Section: Bandeiras */}
              <div className="space-y-0.5 pt-1 border-t" style={{ borderColor: 'var(--surface-divider)' }}>
                <button
                  type="button"
                  onClick={() => toggleSection('flags')}
                  className="w-full flex items-center gap-1 px-1 py-1 oni-eyebrow hover:opacity-100 cursor-pointer"
                >
                  {collapsedSections.flags ? (
                    <ChevronRight className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                  <span>{langBr.flags}</span>
                </button>
                {!collapsedSections.flags &&
                  FLAG_DEFS.map((fl) => {
                    const tok = `flag:${fl.f}`;
                    return (
                      <button
                        key={fl.f}
                        type="button"
                        onClick={(e) => {
                          if (e.altKey) applyFilterToken(tok, 'exclude');
                          else if (e.shiftKey || e.ctrlKey || e.metaKey) applyFilterToken(tok, 'append');
                          else applyFilterToken(tok, 'replace');
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setCardCtxMenu(null);
                          setSidebarCtxMenu({
                            kind: 'query_item',
                            x: e.clientX,
                            y: e.clientY,
                            label: `Bandeira ${fl.name}`,
                            token: tok,
                          });
                        }}
                        className="w-full flex items-center gap-2 px-2 py-1 min-h-[26px] rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                        style={{
                          background: query.trim() === tok ? 'var(--highlight-bg)' : 'transparent',
                        }}
                      >
                        <Flag className="w-3 h-3 shrink-0" style={{ color: fl.col }} />
                        <span>Bandeira {fl.name}</span>
                      </button>
                    );
                  })}
              </div>

              {/* Section: Modelos de Nota */}
              <div className="space-y-0.5 pt-1 border-t" style={{ borderColor: 'var(--surface-divider)' }}>
                <button
                  type="button"
                  onClick={() => toggleSection('notetypes')}
                  className="w-full flex items-center gap-1 px-1 py-1 oni-eyebrow hover:opacity-100 cursor-pointer"
                >
                  {collapsedSections.notetypes ? (
                    <ChevronRight className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                  <span>{langBr.noteTypes}</span>
                </button>
                {!collapsedSections.notetypes &&
                  notetypes.map((nt) => {
                    const tok = `note:"${nt.name}"`;
                    return (
                      <button
                        key={nt.id}
                        type="button"
                        onClick={(e) => {
                          if (e.altKey) applyFilterToken(tok, 'exclude');
                          else if (e.shiftKey || e.ctrlKey || e.metaKey) applyFilterToken(tok, 'append');
                          else applyFilterToken(tok, 'replace');
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setCardCtxMenu(null);
                          setSidebarCtxMenu({
                            kind: 'query_item',
                            x: e.clientX,
                            y: e.clientY,
                            label: nt.name,
                            token: tok,
                          });
                        }}
                        className="w-full text-left px-2 py-1 min-h-[26px] rounded-lg hover:bg-[var(--highlight-bg)] truncate cursor-pointer"
                        style={{
                          background: query.trim() === tok ? 'var(--highlight-bg)' : 'transparent',
                        }}
                      >
                        {nt.name}
                      </button>
                    );
                  })}
              </div>

              {/* Section: Tags */}
              {allTags.length > 0 && (
                <div className="space-y-0.5 pt-1 border-t" style={{ borderColor: 'var(--surface-divider)' }}>
                  <button
                    type="button"
                    onClick={() => toggleSection('tags')}
                    className="w-full flex items-center gap-1 px-1 py-1 oni-eyebrow hover:opacity-100 cursor-pointer"
                  >
                    {collapsedSections.tags ? (
                      <ChevronRight className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                    <span>{langBr.tags} ({allTags.length})</span>
                  </button>
                  {!collapsedSections.tags &&
                    allTags.map((t) => {
                      const tok = `tag:${t}`;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={(e) => {
                            if (e.altKey) applyFilterToken(tok, 'exclude');
                            else if (e.shiftKey || e.ctrlKey || e.metaKey) applyFilterToken(tok, 'append');
                            else applyFilterToken(tok, 'replace');
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setCardCtxMenu(null);
                            setSidebarCtxMenu({
                              kind: 'query_item',
                              x: e.clientX,
                              y: e.clientY,
                              label: `#${t}`,
                              token: tok,
                            });
                          }}
                          className="w-full text-left px-2 py-1 min-h-[26px] rounded-lg hover:bg-[var(--highlight-bg)] truncate cursor-pointer"
                          style={{
                            background: query.trim() === tok ? 'var(--highlight-bg)' : 'transparent',
                          }}
                        >
                          #{t}
                        </button>
                      );
                    })}
                </div>
              )}
            </aside>

            {/* Draggable Vertical Resize Divider (Desktop) */}
            <div
              onPointerDown={startBrowserSidebarResize}
              className="hidden lg:flex items-center justify-center w-3 shrink-0 cursor-col-resize group"
              title="Arrastar para ajustar a largura da barra lateral do Navegador"
            >
              <div
                className="w-[3px] h-14 rounded-full transition-all group-hover:h-28"
                style={{
                  background: isResizingSidebar ? 'var(--accent-color)' : 'var(--border)',
                }}
              />
            </div>
          </>
        )}

        {/* Right Pane: Results Table + Optional Live Preview */}
        <div className="flex-1 min-w-0 flex flex-col gap-3 min-h-0">
          <div className="onigiri-card flex-1 min-h-0 overflow-hidden flex flex-col">
            <div
              ref={tableScrollRef}
              onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
              className="overflow-auto flex-1"
            >
              <table className="w-full text-left text-xs border-collapse">
                <thead
                  className="sticky top-0 z-10 backdrop-blur-md"
                  style={{ background: 'var(--surface-elevated, var(--bg))' }}
                >
                  <tr className="border-b" style={{ borderColor: 'var(--surface-divider)' }}>
                    <th className="p-2.5 w-10">
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedIds.size > 0) setSelectedIds(new Set());
                          else setSelectedIds(new Set(filteredCards.map((c) => c.id)));
                        }}
                        className="opacity-75 hover:opacity-100 cursor-pointer"
                        title="Selecionar todos visíveis (Ctrl+A)"
                      >
                        <CheckSquare className="w-3.5 h-3.5" />
                      </button>
                    </th>
                    <BrowserSortHeader col="front" label={langBr.colSortField} sortBy={sortBy} sortDir={sortDir} onSort={handleSortClick} />
                    <BrowserSortHeader col="deck" label={langBr.colDeck} sortBy={sortBy} sortDir={sortDir} onSort={handleSortClick} />
                    <BrowserSortHeader col="due" label={langBr.colDue} sortBy={sortBy} sortDir={sortDir} onSort={handleSortClick} />
                    <BrowserSortHeader col="state" label={langBr.colState} sortBy={sortBy} sortDir={sortDir} onSort={handleSortClick} />
                    <BrowserSortHeader col="ivl" label={langBr.colIvlStab} sortBy={sortBy} sortDir={sortDir} onSort={handleSortClick} />
                    <th className="p-2.5 oni-eyebrow">R%</th>
                    <th className="p-2.5 w-16 text-right oni-eyebrow">{langBr.colActions}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCards.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center opacity-60">
                        {langBr.emptyResults}
                      </td>
                    </tr>
                  ) : (
                    <>
                      {topSpacerPx > 0 && (
                        <tr aria-hidden="true">
                          <td colSpan={8} style={{ height: topSpacerPx, padding: 0, border: 0 }} />
                        </tr>
                      )}
                      {virtualSlice.map((card, localIdx) => {
                        const idx = startIdx + localIdx;
                        const note = noteById.get(card.noteId);
                        const deck = deckById.get(card.deckId);
                        const nt = note ? ntById.get(note.notetypeId) : undefined;
                        if (!note) return null;
                        const cleanFront =
                          nt?.kind === 'image_occlusion'
                            ? `Oclusão #${card.ord + 1} ${note.fields[2] || ''}`
                            : (note.fields[0] || '')
                                .replace(/\[sound:[^\]]+\]/gi, ' 🔊')
                                .replace(/<[^>]*>/g, ' ')
                                .replace(/\s+/g, ' ')
                                .trim()
                                .slice(0, 95);
                        const stateLabels = ['Novo', 'Aprend.', 'Revisão', 'Reaprend.'];
                        const rVal =
                          card.state === 0 ? '—' : `${Math.round(computeCardRetrievability(card) * 100)}%`;
                        const isSel = selectedIds.has(card.id);
                        const isActiveRow = activeCard?.id === card.id;
                        const flagColor = card.flags ? FLAG_COLOR_BY_NUM[card.flags] : undefined;

                        return (
                          <tr
                            key={card.id}
                            draggable
                            onDragStart={(e) => {
                              const idsToDrag = isSel && selectedArray.length > 0 ? selectedArray : [card.id];
                              setDraggingCardIds(idsToDrag);
                              setDraggingDeckId(null);
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', `cards:${JSON.stringify(idsToDrag)}`);
                            }}
                            onDragEnd={() => {
                              setDraggingCardIds(null);
                              setCardDropDeckId(null);
                            }}
                            onClick={(e) => handleRowClick(e, card, idx)}
                            onDoubleClick={() => onEditNote(note)}
                            onContextMenu={(e) => openCardMenuAt(e, card, note, idx)}
                            className="group h-[42px] border-b last:border-0 hover:bg-[var(--surface-subtle)] cursor-pointer select-none"
                            style={{
                              borderColor: 'var(--surface-divider)',
                              background: isSel
                                ? 'var(--highlight-bg)'
                                : card.suspended
                                ? 'rgba(245, 158, 11, 0.08)'
                                : undefined,
                              boxShadow:
                                isActiveRow && previewOpen
                                  ? 'inset 2px 0 0 var(--accent-color)'
                                  : undefined,
                            }}
                          >
                            <td className="p-2.5" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="checkbox"
                                  checked={isSel}
                                  onChange={() => toggleCheckbox(card.id, idx)}
                                  className="cursor-pointer"
                                />
                                {flagColor && (
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ background: flagColor }}
                                    title={`Bandeira ${card.flags}`}
                                  />
                                )}
                              </div>
                            </td>
                            <td className="p-2.5 font-medium max-w-xs truncate">
                              <div className="truncate">{cleanFront || '(Sem texto)'}</div>
                              {note.tags.length > 0 && (
                                <div className="text-[10px] opacity-60 truncate">
                                  {note.tags.map((t) => `#${t}`).join(' ')}
                                </div>
                              )}
                            </td>
                            <td className="p-2.5 opacity-80 max-w-[180px] truncate" title={deck?.name}>
                              {deck?.name || '—'}
                            </td>
                            <td className="p-2.5 opacity-80 tabular-nums whitespace-nowrap">
                              {formatDueDate(card)}
                            </td>
                            <td className="p-2.5">
                              <span
                                className="px-2 py-0.5 rounded-full text-[10.5px] whitespace-nowrap"
                                style={{
                                  background: card.suspended
                                    ? 'rgba(245, 158, 11, 0.2)'
                                    : 'var(--surface-input)',
                                  color: card.suspended ? '#fbbf24' : undefined,
                                }}
                              >
                                {card.suspended
                                  ? 'Suspenso'
                                  : card.buried
                                  ? 'Enterrado'
                                  : stateLabels[card.state] || 'Novo'}
                              </span>
                            </td>
                            <td className="p-2.5 opacity-85 tabular-nums whitespace-nowrap">
                              {card.scheduledDays > 0 ? `${card.scheduledDays}d` : '—'} /{' '}
                              {card.stability > 0 ? `${card.stability.toFixed(1)}d` : '—'}
                            </td>
                            <td className="p-2.5 opacity-85 tabular-nums">{rVal}</td>
                            <td className="p-2.5" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-end gap-0.5 opacity-75 group-hover:opacity-100">
                                <button
                                  type="button"
                                  onClick={() => onEditNote(note)}
                                  className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                                  title="Editar nota (duplo clique)"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    const r = e.currentTarget.getBoundingClientRect();
                                    openCardMenuAt(
                                      {
                                        ...e,
                                        clientX: r.right - 220,
                                        clientY: r.bottom + 4,
                                      } as React.MouseEvent,
                                      card,
                                      note,
                                      idx
                                    );
                                  }}
                                  className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                                  title="Mais ações (botão direito)"
                                >
                                  <MoreHorizontal className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {bottomSpacerPx > 0 && (
                        <tr aria-hidden="true">
                          <td colSpan={8} style={{ height: bottomSpacerPx, padding: 0, border: 0 }} />
                        </tr>
                      )}
                    </>
                  )}
                </tbody>
              </table>
            </div>

            <div
              className="px-3 py-1.5 border-t flex items-center justify-between text-[11px] opacity-65 shrink-0"
              style={{ borderColor: 'var(--surface-divider)' }}
            >
              <span>
                Clique direito em qualquer cartão ou baralho para abrir o menu completo · Arraste cartões para um baralho na esquerda para mover
              </span>
              <span>Exibindo {filteredCards.length} resultados (lista virtualizada)</span>
            </div>
          </div>

          {/* Live Anki Card Preview Panel */}
          {previewOpen && activePreview && (
            <div className="onigiri-card p-3.5 shrink-0 max-h-[34vh] overflow-y-auto space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Eye className="w-3.5 h-3.5 text-[var(--accent-color)] shrink-0" />
                  <span className="font-bold text-xs truncate">
                    Pré-visualização · {activePreview.deck?.name || 'Sem baralho'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onEditNote(activePreview.note)}
                    className="px-2.5 py-1 rounded-lg border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1 cursor-pointer"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Editar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewOpen(false)}
                    className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
                    title="Fechar pré-visualização"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div
                  className="p-3 rounded-xl border space-y-2"
                  style={{ borderColor: 'var(--surface-divider)', background: 'var(--surface-subtle)' }}
                >
                  <div className="oni-eyebrow">{langBr.front}</div>
                  <div
                    className="relative overflow-hidden isolate [contain:layout_style] prose prose-invert max-w-none text-xs leading-relaxed break-words [&_img]:max-h-36 [&_img]:rounded-lg"
                    dangerouslySetInnerHTML={{ __html: sanitizeCardHtml(activePreview.rendered.questionHtml) }}
                  />
                  {activePreview.rendered.audioFilesFront.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {activePreview.rendered.audioFilesFront.map((f, i) => (
                        <button
                          key={`${f}-${i}`}
                          type="button"
                          onClick={() => playAudioFile(f)}
                          className="px-2 py-1 rounded-lg border text-[11px] inline-flex items-center gap-1 hover:bg-[var(--highlight-bg)] cursor-pointer"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <Volume2 className="w-3 h-3" />
                          <span className="truncate max-w-[160px]">{f}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div
                  className="p-3 rounded-xl border space-y-2"
                  style={{ borderColor: 'var(--surface-divider)', background: 'var(--surface-subtle)' }}
                >
                  <div className="oni-eyebrow">{langBr.backSide}</div>
                  <div
                    className="relative overflow-hidden isolate [contain:layout_style] prose prose-invert max-w-none text-xs leading-relaxed break-words [&_img]:max-h-36 [&_img]:rounded-lg"
                    dangerouslySetInnerHTML={{ __html: sanitizeCardHtml(activePreview.rendered.answerHtml) }}
                  />
                  {activePreview.rendered.audioFilesBack.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {activePreview.rendered.audioFilesBack.map((f, i) => (
                        <button
                          key={`${f}-${i}`}
                          type="button"
                          onClick={() => playAudioFile(f)}
                          className="px-2 py-1 rounded-lg border text-[11px] inline-flex items-center gap-1 hover:bg-[var(--highlight-bg)] cursor-pointer"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <Volume2 className="w-3 h-3" />
                          <span className="truncate max-w-[160px]">{f}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right-Click Context Menu for Card Row(s) */}
      {cardCtxMenu &&
        (() => {
          const { card, note, targetCardIds } = cardCtxMenu;
          const pos = clampMenuPosition(cardCtxMenu.x, cardCtxMenu.y, 240, 440);
          const count = targetCardIds.length;
          const allSusp = targetCardIds.every(
            (id) => cards.find((c) => c.id === id)?.suspended
          );
          const allBuried = targetCardIds.every(
            (id) => cards.find((c) => c.id === id)?.buried
          );
          return (
            <div
              ref={cardMenuRef}
              className="oni-modal-card fixed z-[80] w-[238px] p-1.5 text-xs space-y-0.5 shadow-2xl"
              style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="px-2.5 py-1 text-[10.5px] font-semibold opacity-65 border-b mb-1 flex items-center justify-between"
                style={{ borderColor: 'var(--surface-divider)' }}
              >
                <span>{count > 1 ? `${count} cartões selecionados` : 'Ações do Cartão'}</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  onEditNote(note);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left font-semibold cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Editar Nota</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  setActiveCardId(card.id);
                  setPreviewOpen(true);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Pré-visualizar Cartão</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  openMoveDeckDialog(targetCardIds);
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <FolderInput className="w-3.5 h-3.5" />
                  <span>Alterar Baralho...</span>
                </span>
                <span className="text-[10px] opacity-50">Ctrl+D</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  setDialogTagInput('');
                  setDialog({ type: 'add_tag', cardIds: targetCardIds });
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Tag className="w-3.5 h-3.5" />
                <span>Adicionar Tag...</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  setDialogTagInput('');
                  setDialog({ type: 'remove_tag', cardIds: targetCardIds });
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Remover Tag...</span>
              </button>

              {/* Inline Flag Picker (0..7) */}
              <div className="px-2.5 py-1.5 space-y-1">
                <div className="text-[10px] uppercase opacity-55">Bandeira</div>
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setCardCtxMenu(null);
                      void onBatchAction(targetCardIds, { type: 'flag', flag: 0 });
                    }}
                    className="w-5 h-5 rounded-full border flex items-center justify-center text-[10px] hover:bg-[var(--highlight-bg)] cursor-pointer"
                    style={{ borderColor: 'var(--border)' }}
                    title="Sem bandeira"
                  >
                    ✕
                  </button>
                  {FLAG_DEFS.map((fl) => (
                    <button
                      key={fl.f}
                      type="button"
                      onClick={() => {
                        setCardCtxMenu(null);
                        void onBatchAction(targetCardIds, { type: 'flag', flag: fl.f });
                      }}
                      className="w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-transform hover:scale-110"
                      style={{
                        background: fl.col,
                        outline: card.flags === fl.f ? '2px solid #fff' : undefined,
                      }}
                      title={`Bandeira ${fl.name}`}
                    />
                  ))}
                </div>
              </div>

              <hr className="my-1 border-0 h-px" style={{ background: 'var(--surface-divider)' }} />

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  if (count === 1) onToggleSuspendCard(card);
                  else void onBatchAction(targetCardIds, { type: 'suspend', value: !allSusp });
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  {allSusp ? (
                    <PlayCircle className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <PauseCircle className="w-3.5 h-3.5" />
                  )}
                  <span>{allSusp ? 'Reativar Cartão' : 'Suspender Cartão'}</span>
                </span>
                <span className="text-[10px] opacity-50">Ctrl+J</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  void onBatchAction(targetCardIds, { type: 'bury', value: !allBuried });
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>{allBuried ? 'Desenterrar' : 'Enterrar'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  setDialogDueSpec('0');
                  setDialog({ type: 'set_due', cardIds: targetCardIds });
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Definir Vencimento...</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  setDialogRepoStart(1);
                  setDialogRepoStep(1);
                  setDialogRepoRandom(false);
                  setDialog({ type: 'reposition', cardIds: targetCardIds });
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Reposicionar Novos...</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  if (count === 1) onResetCard(card);
                  else void onBatchAction(targetCardIds, { type: 'reset' });
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Esquecer (Zerar FSRS)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  setSelectedIds(new Set(targetCardIds));
                  setFindReplaceOpen(true);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Replace className="w-3.5 h-3.5" />
                <span>Localizar & Substituir...</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  onOpenCardInfo(card);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <Info className="w-3.5 h-3.5" />
                <span>Informações do Cartão</span>
              </button>

              <hr className="my-1 border-0 h-px" style={{ background: 'var(--surface-divider)' }} />

              <button
                type="button"
                onClick={() => {
                  setCardCtxMenu(null);
                  openDeleteConfirmForCards(targetCardIds);
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-red-500/15 text-red-400 text-left cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{count > 1 ? `Excluir Notas (${count})` : 'Excluir Nota'}</span>
                </span>
                <span className="text-[10px] opacity-60">Del</span>
              </button>
            </div>
          );
        })()}

      {/* Right-Click Context Menu for Browser Sidebar Items (Decks, Filters, Tags) */}
      {sidebarCtxMenu &&
        (() => {
          const pos = clampMenuPosition(sidebarCtxMenu.x, sidebarCtxMenu.y, 232, 340);
          if (sidebarCtxMenu.kind === 'query_item') {
            return (
              <div
                ref={sidebarMenuRef}
                className="oni-modal-card fixed z-[80] w-[224px] p-1.5 text-xs space-y-0.5 shadow-2xl"
                style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
              >
                <div
                  className="px-2.5 py-1 text-[10.5px] font-semibold truncate opacity-65 border-b mb-1"
                  style={{ borderColor: 'var(--surface-divider)' }}
                >
                  {sidebarCtxMenu.label}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    applyFilterToken(sidebarCtxMenu.token, 'replace');
                    setSidebarCtxMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Filtrar por este item</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyFilterToken(sidebarCtxMenu.token, 'append');
                    setSidebarCtxMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar à busca atual</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyFilterToken(sidebarCtxMenu.token, 'exclude');
                    setSidebarCtxMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Excluir da busca (−)</span>
                </button>
              </div>
            );
          }

          const { node } = sidebarCtxMenu;
          const deckToken = `deck:"${node.deck.name}"`;
          return (
            <div
              ref={sidebarMenuRef}
              className="oni-modal-card fixed z-[80] w-[232px] p-1.5 text-xs space-y-0.5 shadow-2xl"
              style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
            >
              <div
                className="px-2.5 py-1 text-[10.5px] font-semibold truncate opacity-65 border-b mb-1"
                style={{ borderColor: 'var(--surface-divider)' }}
              >
                {node.deck.name}
              </div>
              <button
                type="button"
                onClick={() => {
                  applyFilterToken(deckToken, 'replace');
                  setSidebarCtxMenu(null);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left font-semibold cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Filtrar por este Baralho</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  applyFilterToken(deckToken, 'exclude');
                  setSidebarCtxMenu(null);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Excluir da busca (−)</span>
              </button>
              {onOpenAddCard && (
                <button
                  type="button"
                  onClick={() => {
                    setSidebarCtxMenu(null);
                    onOpenAddCard(node.deck.id);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar Cartão aqui</span>
                </button>
              )}
              {onCreateSubdeck && !node.deck.isFiltered && (
                <button
                  type="button"
                  onClick={() => {
                    setSidebarCtxMenu(null);
                    onCreateSubdeck(node.deck.name);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>Criar Sub-baralho</span>
                </button>
              )}
              {onRenameDeck && (
                <button
                  type="button"
                  onClick={() => {
                    setSidebarCtxMenu(null);
                    onRenameDeck(node.deck);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Renomear Baralho</span>
                </button>
              )}
              {onReparentDeck && node.depth > 0 && !node.deck.isFiltered && (
                <button
                  type="button"
                  onClick={() => {
                    setSidebarCtxMenu(null);
                    onReparentDeck(node.deck.id, null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <CornerLeftUp className="w-3.5 h-3.5" />
                  <span>Mover para a Raiz</span>
                </button>
              )}
              {onOpenDeckOptions && (
                <button
                  type="button"
                  onClick={() => {
                    setSidebarCtxMenu(null);
                    onOpenDeckOptions(node.deck);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Opções do Baralho (FSRS)</span>
                </button>
              )}
              {onOpenShareDeck && !node.deck.isFiltered && (
                <button
                  type="button"
                  onClick={() => {
                    setSidebarCtxMenu(null);
                    onOpenShareDeck(node.deck);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--highlight-bg)] text-left cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Compartilhar Link</span>
                </button>
              )}
              {onDeleteDeck && (
                <>
                  <hr className="my-1 border-0 h-px" style={{ background: 'var(--surface-divider)' }} />
                  <button
                    type="button"
                    onClick={() => {
                      setSidebarCtxMenu(null);
                      onDeleteDeck(node.deck);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-red-500/15 text-red-400 text-left cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Excluir Baralho</span>
                  </button>
                </>
              )}
            </div>
          );
        })()}

      {/* Themed Modals for Browser Actions (Replaces native window.prompt) */}
      {dialog && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!dialogBusy) setDialog(null);
          }}
        >
          <div
            className="oni-modal-card w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {dialog.type === 'move_deck' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!dialogDeckId) return;
                  setDialogBusy(true);
                  try {
                    await onBatchAction(dialog.cardIds, { type: 'move_deck', deckId: dialogDeckId });
                    setDialog(null);
                  } finally {
                    setDialogBusy(false);
                  }
                }}
              >
                <div
                  className="px-5 py-3.5 border-b flex items-center justify-between"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <div className="flex items-center gap-2 font-bold text-sm">
                    <FolderInput className="w-4 h-4 text-[var(--accent-color)]" />
                    <span>Alterar Baralho ({dialog.cardIds.length} cartão{dialog.cardIds.length > 1 ? 'ões' : ''})</span>
                  </div>
                  <button type="button" onClick={() => setDialog(null)} className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-5 space-y-3">
                  <input
                    type="text"
                    autoFocus
                    value={dialogDeckFilter}
                    onChange={(e) => setDialogDeckFilter(e.target.value)}
                    placeholder="Filtrar baralhos..."
                    className="oni-input w-full px-3 py-2 text-xs"
                  />
                  <div
                    className="max-h-60 overflow-y-auto rounded-xl border p-1.5 space-y-0.5"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    {nonFilteredDecksSorted
                      .filter((d) =>
                        !dialogDeckFilter.trim()
                          ? true
                          : d.name.toLowerCase().includes(dialogDeckFilter.trim().toLowerCase())
                      )
                      .map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setDialogDeckId(d.id)}
                          className="w-full text-left px-2.5 py-2 rounded-lg text-xs truncate cursor-pointer"
                          style={{
                            background: dialogDeckId === d.id ? 'var(--accent-color)' : 'transparent',
                            color: dialogDeckId === d.id ? 'var(--accent-fg, #fff)' : undefined,
                            fontWeight: dialogDeckId === d.id ? 600 : 400,
                          }}
                        >
                          {d.icon ? `${d.icon} ${d.name}` : d.name}
                        </button>
                      ))}
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setDialog(null)}
                      className="px-4 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] cursor-pointer"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={dialogBusy || !dialogDeckId}
                      className="onigiri-btn-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {dialogBusy ? 'Movendo...' : 'Mover Cartões'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {(dialog.type === 'add_tag' || dialog.type === 'remove_tag') && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const clean = dialogTagInput.trim();
                  if (!clean) return;
                  setDialogBusy(true);
                  try {
                    await onBatchAction(dialog.cardIds, {
                      type: dialog.type === 'add_tag' ? 'add_tag' : 'remove_tag',
                      tag: clean,
                    });
                    setDialog(null);
                  } finally {
                    setDialogBusy(false);
                  }
                }}
              >
                <div
                  className="px-5 py-3.5 border-b flex items-center justify-between"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <div className="flex items-center gap-2 font-bold text-sm">
                    <Tag className="w-4 h-4 text-[var(--accent-color)]" />
                    <span>
                      {dialog.type === 'add_tag' ? 'Adicionar Tag' : 'Remover Tag'} ({dialog.cardIds.length})
                    </span>
                  </div>
                  <button type="button" onClick={() => setDialog(null)} className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-5 space-y-3">
                  <input
                    type="text"
                    autoFocus
                    value={dialogTagInput}
                    onChange={(e) => setDialogTagInput(e.target.value)}
                    placeholder="Ex: aula_01"
                    className="oni-input w-full px-3 py-2 text-xs"
                  />
                  {allTags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                      {allTags.slice(0, 30).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setDialogTagInput(t)}
                          className="px-2 py-0.5 rounded-full text-[11px] border hover:bg-[var(--highlight-bg)] cursor-pointer"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          #{t}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setDialog(null)}
                      className="px-4 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] cursor-pointer"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={dialogBusy || !dialogTagInput.trim()}
                      className="onigiri-btn-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {dialogBusy ? 'Aplicando...' : 'Aplicar'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {dialog.type === 'set_due' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setDialogBusy(true);
                  try {
                    await onBatchAction(dialog.cardIds, {
                      type: 'set_due_days',
                      spec: dialogDueSpec.trim() || '0',
                    });
                    setDialog(null);
                  } finally {
                    setDialogBusy(false);
                  }
                }}
              >
                <div
                  className="px-5 py-3.5 border-b flex items-center justify-between"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <div className="flex items-center gap-2 font-bold text-sm">
                    <Clock className="w-4 h-4 text-[var(--accent-color)]" />
                    <span>Definir Data de Vencimento ({dialog.cardIds.length})</span>
                  </div>
                  <button type="button" onClick={() => setDialog(null)} className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-5 space-y-3">
                  <input
                    type="text"
                    autoFocus
                    value={dialogDueSpec}
                    onChange={(e) => setDialogDueSpec(e.target.value)}
                    placeholder='Ex: "0" para hoje, "1" amanhã, ou intervalo "3-7"'
                    className="oni-input w-full px-3 py-2 text-xs"
                  />
                  <p className="text-[11px] opacity-70 leading-relaxed">
                    Informe dias a partir de hoje (<code>0</code> = hoje, <code>3-7</code> = distribuir aleatoriamente entre 3 e 7 dias).
                  </p>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setDialog(null)}
                      className="px-4 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] cursor-pointer"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={dialogBusy}
                      className="onigiri-btn-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {dialogBusy ? 'Aplicando...' : 'Definir'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {dialog.type === 'reposition' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setDialogBusy(true);
                  try {
                    await onBatchAction(dialog.cardIds, {
                      type: 'reposition',
                      start: Math.max(0, dialogRepoStart),
                      step: Math.max(1, dialogRepoStep),
                      randomize: dialogRepoRandom,
                    });
                    setDialog(null);
                  } finally {
                    setDialogBusy(false);
                  }
                }}
              >
                <div
                  className="px-5 py-3.5 border-b flex items-center justify-between"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <div className="flex items-center gap-2 font-bold text-sm">
                    <Sparkles className="w-4 h-4 text-[var(--accent-color)]" />
                    <span>Reposicionar Novos Cartões ({dialog.cardIds.length})</span>
                  </div>
                  <button type="button" onClick={() => setDialog(null)} className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-5 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase opacity-70 mb-1">
                        Posição inicial
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={dialogRepoStart}
                        onChange={(e) => setDialogRepoStart(Number(e.target.value))}
                        className="oni-input w-full px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase opacity-70 mb-1">
                        Passo (Step)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={dialogRepoStep}
                        onChange={(e) => setDialogRepoStep(Number(e.target.value))}
                        className="oni-input w-full px-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={dialogRepoRandom}
                      onChange={(e) => setDialogRepoRandom(e.target.checked)}
                    />
                    <span>Embaralhar ordem aleatoriamente</span>
                  </label>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setDialog(null)}
                      className="px-4 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] cursor-pointer"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={dialogBusy}
                      className="onigiri-btn-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {dialogBusy ? 'Aplicando...' : 'Reposicionar'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {dialog.type === 'confirm_delete' && (
              <div>
                <div
                  className="px-5 py-3.5 border-b flex items-center justify-between"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <div className="flex items-center gap-2 font-bold text-sm text-red-400">
                    <Trash2 className="w-4 h-4" />
                    <span>Excluir Nota{dialog.noteIds.length > 1 ? 's' : ''}</span>
                  </div>
                  <button type="button" onClick={() => setDialog(null)} className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-5 space-y-4">
                  <p className="text-xs leading-relaxed">
                    Tem certeza que deseja excluir{' '}
                    <b>
                      {dialog.noteIds.length} nota{dialog.noteIds.length > 1 ? 's' : ''}
                    </b>{' '}
                    ({dialog.cardCount} cartão{dialog.cardCount > 1 ? 'ões' : ''} selecionado{dialog.cardCount > 1 ? 's' : ''})?
                    Essa ação removerá os cartões do baralho e da sua coleção.
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={dialogBusy}
                      onClick={() => setDialog(null)}
                      className="px-4 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] cursor-pointer"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={dialogBusy}
                      onClick={async () => {
                        setDialogBusy(true);
                        try {
                          if (onDeleteNotes) {
                            await onDeleteNotes(dialog.noteIds);
                          } else {
                            for (const nid of dialog.noteIds) {
                              onDeleteNote(nid);
                            }
                          }
                          setSelectedIds(new Set());
                          setDialog(null);
                        } finally {
                          setDialogBusy(false);
                        }
                      }}
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-500 text-white cursor-pointer disabled:opacity-50"
                    >
                      {dialogBusy ? 'Excluindo...' : 'Excluir definitivamente'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
