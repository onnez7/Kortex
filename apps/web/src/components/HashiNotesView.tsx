import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  Folder,
  FolderPlus,
  Pin,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  Deck,
  HashiNote,
  HashiPriority,
  UserSettings,
} from '@kortex/shared';
import { sanitizeCardCss } from '../lib/sanitizeHtml.js';

interface HashiNotesViewProps {
  decks: Deck[];
  hashiNotes: HashiNote[];
  settings: UserSettings;
  onSaveHashiNote: (item: Partial<HashiNote> & { title: string; content: string }) => Promise<void>;
  onDeleteHashiNote: (item: HashiNote, permanent?: boolean) => Promise<void>;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
}

const PAPER_TINTS = [
  { label: 'Padrão', value: '' },
  { label: 'Amarelo', value: 'rgba(253, 224, 71, 0.16)' },
  { label: 'Sakura', value: 'rgba(249, 168, 212, 0.16)' },
  { label: 'Matcha', value: 'rgba(134, 239, 172, 0.16)' },
  { label: 'Céu', value: 'rgba(125, 211, 252, 0.16)' },
  { label: 'Lavanda', value: 'rgba(216, 180, 254, 0.16)' },
];

const PRIORITY_META: Record<HashiPriority, { label: string; color: string; rank: number }> = {
  high: { label: 'Alta', color: '#f87171', rank: 3 },
  medium: { label: 'Média', color: '#fbbf24', rank: 2 },
  low: { label: 'Baixa', color: '#38bdf8', rank: 1 },
  none: { label: 'Nenhuma', color: '#94a3b8', rank: 0 },
};

export const HashiNotesView: React.FC<HashiNotesViewProps> = ({
  decks,
  hashiNotes,
  settings,
  onSaveHashiNote,
  onDeleteHashiNote,
  onUpdateSettings,
}) => {
  const st = settings.studyTools;
  const folders = useMemo(() => {
    const base = new Set(st?.hashiFolders || ['Geral', 'Resumos', 'Mnemônicos', 'Erros Recorrentes']);
    for (const n of hashiNotes) {
      if (n.folder) base.add(n.folder);
    }
    return Array.from(base);
  }, [st?.hashiFolders, hashiNotes]);

  const [selectedFolder, setSelectedFolder] = useState<string>('__all__');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'manual' | 'date' | 'tags' | 'priority' | 'title'>(
    st?.hashiSortBy || 'date'
  );
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);

  // Composer state
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [folder, setFolder] = useState('Geral');
  const [priority, setPriority] = useState<HashiPriority>('none');
  const [tagsInput, setTagsInput] = useState('');
  const [linkedDeckId, setLinkedDeckId] = useState<string>('');
  const [expiryOpt, setExpiryOpt] = useState<'never' | '7d' | '30d'>(
    st?.hashiDefaultExpiry || 'never'
  );
  const [colorTint, setColorTint] = useState('');

  const resetComposer = () => {
    setEditingNoteId(null);
    setTitle('');
    setContent('');
    setFolder(selectedFolder !== '__all__' && selectedFolder !== '__pinned__' && selectedFolder !== '__trash__' ? selectedFolder : 'Geral');
    setPriority('none');
    setTagsInput('');
    setLinkedDeckId('');
    setExpiryOpt(st?.hashiDefaultExpiry || 'never');
    setColorTint('');
  };

  const loadIntoComposer = (hn: HashiNote) => {
    setEditingNoteId(hn.id);
    setTitle(hn.title);
    setContent(hn.content);
    setFolder(hn.folder || 'Geral');
    setPriority(hn.priority || 'none');
    setTagsInput((hn.tags || []).join(', '));
    setLinkedDeckId(hn.deckId || '');
    setColorTint(hn.color || '');
    setExpiryOpt('never');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() && !title.trim()) return;
    const parsedTags = tagsInput
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean);
    const now = Date.now();
    const expiresAt =
      expiryOpt === '7d'
        ? now + 7 * 86_400_000
        : expiryOpt === '30d'
          ? now + 30 * 86_400_000
          : null;

    await onSaveHashiNote({
      id: editingNoteId || undefined,
      title: title.trim() || 'Nota Hashi',
      content,
      folder: folder || 'Geral',
      priority,
      tags: parsedTags,
      deckId: linkedDeckId || null,
      color: colorTint,
      expiresAt,
    });
    resetComposer();
  };

  const createNewFolder = async () => {
    const name = window.prompt('Nome do novo grupo / pasta de Notas Hashi:');
    if (!name || !name.trim()) return;
    const clean = name.trim();
    if (!folders.includes(clean)) {
      await onUpdateSettings({
        ...settings,
        studyTools: {
          ...settings.studyTools!,
          hashiFolders: [...folders, clean],
        },
      });
    }
    setSelectedFolder(clean);
    setFolder(clean);
  };

  const visibleNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = hashiNotes.filter((hn) => {
      if (selectedFolder === '__trash__') return Boolean(hn.trashedAt);
      if (hn.trashedAt) return false;
      if (selectedFolder === '__pinned__' && !hn.pinned) return false;
      if (
        selectedFolder !== '__all__' &&
        selectedFolder !== '__pinned__' &&
        (hn.folder || 'Geral') !== selectedFolder
      ) {
        return false;
      }
      if (!q) return true;
      return (
        hn.title.toLowerCase().includes(q) ||
        hn.content.toLowerCase().includes(q) ||
        (hn.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });

    return [...filtered].sort((a, b) => {
      if (a.pinned !== b.pinned && selectedFolder !== '__trash__') {
        return a.pinned ? -1 : 1;
      }
      if (sortBy === 'manual') return (a.sortIndex ?? 0) - (b.sortIndex ?? 0);
      if (sortBy === 'priority') {
        const pa = PRIORITY_META[a.priority || 'none'].rank;
        const pb = PRIORITY_META[b.priority || 'none'].rank;
        return pb - pa || b.updatedAt - a.updatedAt;
      }
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'tags') {
        const ta = (a.tags || [])[0] || 'zzz';
        const tb = (b.tags || [])[0] || 'zzz';
        return ta.localeCompare(tb);
      }
      return b.updatedAt - a.updatedAt;
    });
  }, [hashiNotes, selectedFolder, searchQuery, sortBy]);

  const moveManualOrder = async (idx: number, dir: -1 | 1) => {
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= visibleNotes.length) return;
    const list = [...visibleNotes];
    [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
    for (let i = 0; i < list.length; i++) {
      await onSaveHashiNote({ ...list[i], sortIndex: i });
    }
  };

  // Visual Paper CSS (`plain` | `lined` | `dotted` | `grid`)
  const paperStyle = st?.hashiPaperStyle || 'plain';
  const fontSizePx = st?.hashiFontSizePx || 14;
  const paperPatternBg = (() => {
    if (paperStyle === 'lined') {
      return {
        backgroundImage: 'repeating-linear-gradient(transparent, transparent 25px, rgba(148,163,184,0.16) 26px)',
      };
    }
    if (paperStyle === 'dotted') {
      return {
        backgroundImage: 'radial-gradient(rgba(148,163,184,0.28) 1.1px, transparent 1.1px)',
        backgroundSize: '16px 16px',
      };
    }
    if (paperStyle === 'grid') {
      return {
        backgroundImage:
          'linear-gradient(to right, rgba(148,163,184,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.12) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      };
    }
    return {};
  })();

  const deckById = useMemo(() => new Map(decks.map((d) => [d.id, d])), [decks]);
  const graceDays = st?.hashiTrashGraceDays ?? 14;

  return (
    <div className="max-w-6xl mx-auto py-5 px-4 sm:px-6 pb-24 md:pb-10 text-xs space-y-4">
      {st?.hashiCustomCss && (
        <style>{`.oni-hashi-note-card { ${sanitizeCardCss(st.hashiCustomCss).replace(/[{}]/g, '')} }`}</style>
      )}

      {/* Top Bar */}
      <div className="onigiri-card px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold">Notas Hashi · Caderno de Estudo</h1>
          <p className="text-[11px] opacity-65">
            Pastas, prioridades, tags, vínculo com baralhos e auto-expiração (Lixeira: {graceDays}d)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 opacity-55" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar nota ou #tag..."
              className="oni-input pl-8 pr-3 py-1.5 w-48"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => {
              const next = e.target.value as typeof sortBy;
              setSortBy(next);
              void onUpdateSettings({
                ...settings,
                studyTools: { ...settings.studyTools!, hashiSortBy: next },
              });
            }}
            className="oni-input px-3 py-1.5"
          >
            <option value="date">Ordenar: Data</option>
            <option value="priority">Ordenar: Prioridade</option>
            <option value="title">Ordenar: Título</option>
            <option value="tags">Ordenar: Tags</option>
            <option value="manual">Ordenar: Manual</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-4 items-start">
        {/* Left Folders Rail */}
        <aside className="onigiri-card p-3.5 space-y-1.5">
          <div className="flex items-center justify-between px-2 pb-1">
            <span className="oni-eyebrow">GRUPOS / PASTAS</span>
            <button
              type="button"
              onClick={() => void createNewFolder()}
              className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
              title="Nova pasta"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>

          {[
            { id: '__all__', label: 'Todas as Notas' },
            { id: '__pinned__', label: 'Fixadas no Painel' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedFolder(item.id)}
              className="w-full px-3 py-2 rounded-xl text-left font-medium transition-colors cursor-pointer"
              style={{
                background: selectedFolder === item.id ? 'var(--highlight-bg)' : 'transparent',
              }}
            >
              {item.label}
            </button>
          ))}

          <hr className="border-0 h-px my-1" style={{ background: 'var(--surface-divider)' }} />

          {folders.map((f) => {
            const cnt = hashiNotes.filter((h) => !h.trashedAt && (h.folder || 'Geral') === f).length;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setSelectedFolder(f)}
                className="w-full px-3 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left cursor-pointer"
                style={{
                  background: selectedFolder === f ? 'var(--highlight-bg)' : 'transparent',
                }}
              >
                <span className="flex items-center gap-2 truncate">
                  <Folder className="w-3.5 h-3.5 opacity-70 shrink-0" />
                  <span className="truncate">{f}</span>
                </span>
                <span className="opacity-60 text-[10.5px] tabular-nums">{cnt}</span>
              </button>
            );
          })}

          <hr className="border-0 h-px my-1" style={{ background: 'var(--surface-divider)' }} />

          <button
            type="button"
            onClick={() => setSelectedFolder('__trash__')}
            className="w-full px-3 py-2 rounded-xl flex items-center justify-between text-left text-rose-400 cursor-pointer"
            style={{
              background: selectedFolder === '__trash__' ? 'var(--highlight-bg)' : 'transparent',
            }}
          >
            <span className="flex items-center gap-2">
              <Trash2 className="w-3.5 h-3.5" />
              <span>Lixeira</span>
            </span>
            <span className="text-[10.5px] tabular-nums">
              {hashiNotes.filter((h) => Boolean(h.trashedAt)).length}
            </span>
          </button>
        </aside>

        {/* Right Composer + Notes Grid */}
        <div className="space-y-4">
          {selectedFolder !== '__trash__' && (
            <form onSubmit={handleSave} className="onigiri-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="oni-eyebrow">
                  {editingNoteId ? 'EDITANDO NOTA HASHI' : 'NOVA NOTA HASHI'}
                </span>
                {editingNoteId && (
                  <button
                    type="button"
                    onClick={resetComposer}
                    className="text-[11px] underline opacity-75 cursor-pointer"
                  >
                    Cancelar edição
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Título da nota..."
                  className="oni-input sm:col-span-2 px-3 py-2 font-semibold"
                />
                <select
                  value={folder}
                  onChange={(e) => setFolder(e.target.value)}
                  className="oni-input px-3 py-2"
                >
                  {folders.map((f) => (
                    <option key={f} value={f}>
                      Pasta: {f}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={3}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Escreva resumos, regras gramaticais, fórmulas ou lembretes..."
                className="oni-input w-full p-3"
                style={{ fontSize: `${fontSizePx}px` }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as HashiPriority)}
                  className="oni-input px-2.5 py-1.5"
                >
                  <option value="none">Prioridade: Nenhuma</option>
                  <option value="high">Prioridade: Alta</option>
                  <option value="medium">Prioridade: Média</option>
                  <option value="low">Prioridade: Baixa</option>
                </select>

                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="Tags: gramatica, prova"
                  className="oni-input px-2.5 py-1.5"
                />

                <select
                  value={linkedDeckId}
                  onChange={(e) => setLinkedDeckId(e.target.value)}
                  className="oni-input px-2.5 py-1.5"
                >
                  <option value="">Sem vínculo de baralho</option>
                  {decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>

                <select
                  value={expiryOpt}
                  onChange={(e) => setExpiryOpt(e.target.value as typeof expiryOpt)}
                  className="oni-input px-2.5 py-1.5"
                >
                  <option value="never">Expiração: Nunca</option>
                  <option value="7d">Expirar em 7 dias</option>
                  <option value="30d">Expirar em 30 dias</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  {PAPER_TINTS.map((c) => (
                    <button
                      key={c.label}
                      type="button"
                      onClick={() => setColorTint(c.value)}
                      className="px-2.5 py-1 rounded-full border text-[11px] cursor-pointer"
                      style={{
                        borderColor: colorTint === c.value ? 'var(--accent-color)' : 'var(--border)',
                        background: c.value || 'transparent',
                      }}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  className="onigiri-btn-primary px-4 py-2 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{editingNoteId ? 'Atualizar Nota' : 'Salvar Nota Hashi'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Notes Cards Grid */}
          {visibleNotes.length === 0 ? (
            <div className="onigiri-card p-8 text-center opacity-60">
              Nenhuma nota encontrada nesta visualização.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {visibleNotes.map((hn, idx) => {
                const prio = PRIORITY_META[hn.priority || 'none'];
                const linkedDeck = hn.deckId ? deckById.get(hn.deckId) : undefined;
                const daysLeftInTrash = hn.trashedAt
                  ? Math.max(
                      0,
                      graceDays - Math.floor((Date.now() - hn.trashedAt) / 86_400_000)
                    )
                  : null;

                return (
                  <div
                    key={hn.id}
                    className="oni-hashi-note-card onigiri-card p-4 space-y-3 flex flex-col justify-between"
                    style={{
                      ...paperPatternBg,
                      backgroundColor: hn.color || st?.hashiPaperBg || undefined,
                      color: st?.hashiPaperFg || undefined,
                    }}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {hn.pinned && <Pin className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-black/20">
                              {hn.folder || 'Geral'}
                            </span>
                            {hn.priority && hn.priority !== 'none' && (
                              <span
                                className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                                style={{ background: `${prio.color}24`, color: prio.color }}
                              >
                                {prio.label}
                              </span>
                            )}
                          </div>
                          <h3 className="font-bold text-sm leading-snug">{hn.title}</h3>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {!hn.trashedAt ? (
                            <>
                              {sortBy === 'manual' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void moveManualOrder(idx, -1)}
                                    className="p-1 rounded hover:bg-[var(--highlight-bg)] cursor-pointer"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void moveManualOrder(idx, 1)}
                                    className="p-1 rounded hover:bg-[var(--highlight-bg)] cursor-pointer"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => loadIntoComposer(hn)}
                                className="p-1 rounded hover:bg-[var(--highlight-bg)] cursor-pointer"
                                title="Editar nota"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void onSaveHashiNote({ ...hn, pinned: !hn.pinned })}
                                className="p-1 rounded hover:bg-[var(--highlight-bg)] cursor-pointer"
                                title="Fixar"
                              >
                                <Pin className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void onDeleteHashiNote(hn, false)}
                                className="p-1 rounded hover:bg-red-500/20 text-red-400 cursor-pointer"
                                title="Mover para lixeira"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => void onSaveHashiNote({ ...hn, trashedAt: null })}
                                className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[11px] cursor-pointer"
                              >
                                Restaurar
                              </button>
                              <button
                                type="button"
                                onClick={() => void onDeleteHashiNote(hn, true)}
                                className="px-2 py-0.5 rounded bg-red-500/20 text-red-400 text-[11px] cursor-pointer"
                              >
                                Excluir
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <p
                        className="whitespace-pre-wrap leading-relaxed opacity-92"
                        style={{ fontSize: `${fontSizePx}px` }}
                      >
                        {hn.content}
                      </p>
                    </div>

                    <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] opacity-65">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(hn.tags || []).map((t) => (
                          <span key={t} className="px-1.5 py-0.5 rounded bg-black/15">
                            #{t}
                          </span>
                        ))}
                        {linkedDeck && <span>📚 {linkedDeck.name.split('::').pop()}</span>}
                      </div>
                      <span>
                        {daysLeftInTrash !== null
                          ? `Expira da lixeira em ${daysLeftInTrash}d`
                          : hn.expiresAt
                            ? `Auto-expira em ${new Date(hn.expiresAt).toLocaleDateString('pt-BR')}`
                            : new Date(hn.updatedAt).toLocaleDateString('pt-BR')}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
