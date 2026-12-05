import React, { useState } from 'react';
import { ArrowLeft, Pin, Plus, StickyNote, Trash2 } from 'lucide-react';
import type { HashiNote } from '@kortex/shared';

const PAPER_COLORS = [
  { label: 'Vidro Tema', value: '' },
  { label: 'Amarelo Post-it', value: 'rgba(253, 224, 71, 0.18)' },
  { label: 'Sakura Rosa', value: 'rgba(249, 168, 212, 0.18)' },
  { label: 'Matcha Verde', value: 'rgba(134, 239, 172, 0.18)' },
  { label: 'Céu Azul', value: 'rgba(125, 211, 252, 0.18)' },
  { label: 'Lavanda', value: 'rgba(216, 180, 254, 0.18)' },
];

interface HashiBrowserPanelProps {
  hashiNotes: HashiNote[];
  iconStyle?: 'minimal' | 'emoji';
  onSaveHashiNote: (item: Partial<HashiNote> & { title: string; content: string }) => void;
  onDeleteHashiNote: (item: HashiNote, permanent?: boolean) => void;
}

export const HashiBrowserPanel: React.FC<HashiBrowserPanelProps> = ({
  hashiNotes,
  iconStyle = 'minimal',
  onSaveHashiNote,
  onDeleteHashiNote,
}) => {
  const [hashiView, setHashiView] = useState<'active' | 'trash'>('active');
  const [hashiSearch, setHashiSearch] = useState('');
  const [newHashiTitle, setNewHashiTitle] = useState('');
  const [newHashiBody, setNewHashiBody] = useState('');
  const [newHashiColor, setNewHashiColor] = useState('');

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
          <h1 className="text-base font-bold">Hashi Notes · Caderno &amp; Post-its</h1>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <input
            type="text"
            value={hashiSearch}
            onChange={(e) => setHashiSearch(e.target.value)}
            placeholder="Buscar nas anotações..."
            aria-label="Buscar nas anotações"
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
                {iconStyle === 'emoji' ? (
                  <span>🗑</span>
                ) : (
                  <Trash2 className="w-3.5 h-3.5 opacity-75" />
                )}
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
              aria-label="Título da anotação"
              className="oni-input flex-1 px-3 py-2 text-sm"
            />
            <select
              value={newHashiColor}
              onChange={(e) => setNewHashiColor(e.target.value)}
              aria-label="Cor da anotação"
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
            aria-label="Conteúdo da anotação"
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
                        onClick={() => onSaveHashiNote({ ...hn, pinned: !hn.pinned })}
                        className="p-1 rounded hover:bg-[var(--highlight-bg)] cursor-pointer"
                        title="Fixar no Bento Dashboard"
                        aria-label={`Fixar nota ${hn.title}`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteHashiNote(hn, false)}
                        className="p-1 rounded hover:bg-red-500/20 text-red-400 cursor-pointer"
                        title="Mover para a lixeira"
                        aria-label={`Mover nota ${hn.title} para a lixeira`}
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
};
