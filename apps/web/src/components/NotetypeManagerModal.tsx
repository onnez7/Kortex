import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Layers, Plus, Sparkles, Trash2, X } from 'lucide-react';
import {
  DEFAULT_CARD_CSS,
  renderCardContent,
  type Notetype,
} from '@kortex/shared';
import { sanitizeCardHtml } from '../lib/sanitizeHtml.js';

interface NotetypeManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  notetypes: Notetype[];
  onSaveNotetype: (nt: Notetype) => Promise<void>;
  onDeleteNotetype: (id: string) => Promise<void>;
  onCleanupEmptyCards: () => Promise<number>;
}

export const NotetypeManagerModal: React.FC<NotetypeManagerModalProps> = ({
  isOpen,
  onClose,
  notetypes,
  onSaveNotetype,
  onDeleteNotetype,
  onCleanupEmptyCards,
}) => {
  const [selectedId, setSelectedId] = useState<string>('');
  const [draft, setDraft] = useState<Notetype | null>(null);
  const [activeTemplateOrd, setActiveTemplateOrd] = useState<number>(0);
  const [newFieldName, setNewFieldName] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || notetypes.length === 0) return;
    const target = notetypes.find((n) => n.id === selectedId) || notetypes[0];
    setSelectedId(target.id);
    setDraft(JSON.parse(JSON.stringify(target)) as Notetype);
    setActiveTemplateOrd(0);
    setStatusMsg(null);
  }, [isOpen, notetypes]);

  const selectModel = (nt: Notetype) => {
    setSelectedId(nt.id);
    setDraft(JSON.parse(JSON.stringify(nt)) as Notetype);
    setActiveTemplateOrd(0);
    setStatusMsg(null);
  };

  const samplePreview = useMemo(() => {
    if (!draft) return null;
    const sampleFields = draft.fields.map((f, idx) =>
      draft.kind === 'cloze' && idx === 0
        ? 'Exemplo com {{c1::lacuna oculta::dica}} para teste.'
        : `[Exemplo ${f.name}]`
    );
    return renderCardContent({
      notetype: draft,
      fields: sampleFields,
      tags: ['preview'],
      deckName: 'Baralho Exemplo',
      cardOrd: activeTemplateOrd,
    });
  }, [draft, activeTemplateOrd]);

  if (!isOpen || !draft) return null;

  const activeTpl =
    draft.templates.find((t) => t.ord === activeTemplateOrd) || draft.templates[0];

  const handleClone = async () => {
    const name = window.prompt('Nome do novo Tipo de Nota:', `${draft.name} (Personalizado)`);
    if (!name?.trim()) return;
    const cloned: Notetype = {
      ...draft,
      id: `nt_${crypto.randomUUID().slice(0, 10)}`,
      name: name.trim(),
      updatedAt: Date.now(),
      usn: 0,
    };
    await onSaveNotetype(cloned);
    selectModel(cloned);
  };

  const handleAddField = () => {
    const clean = newFieldName.trim();
    if (!clean) return;
    setDraft({
      ...draft,
      fields: [...draft.fields, { ord: draft.fields.length, name: clean }],
    });
    setNewFieldName('');
  };

  const moveField = (idx: number, dir: -1 | 1) => {
    const copy = [...draft.fields];
    const swap = idx + dir;
    if (swap < 0 || swap >= copy.length) return;
    [copy[idx], copy[swap]] = [copy[swap], copy[idx]];
    setDraft({
      ...draft,
      fields: copy.map((f, i) => ({ ...f, ord: i })),
    });
  };

  const handleAddTemplate = () => {
    if (draft.kind !== 'normal') return;
    const nextOrd = draft.templates.length;
    const f0 = draft.fields[0]?.name || 'Frente';
    const f1 = draft.fields[1]?.name || 'Verso';
    setDraft({
      ...draft,
      templates: [
        ...draft.templates,
        {
          ord: nextOrd,
          name: `Cartão ${nextOrd + 1}`,
          qfmt: `{{${f1}}}`,
          afmt: `{{FrontSide}}<hr id="answer">{{${f0}}}`,
        },
      ],
    });
    setActiveTemplateOrd(nextOrd);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-5 backdrop-blur-xs">
      <div className="oni-modal-card w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden text-xs">
        <div
          className="px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: 'var(--surface-divider)' }}
        >
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
            <div>
              <h2 className="text-base font-bold">Gerenciar Tipos de Nota & Modelos HTML/CSS</h2>
              <p className="text-[11px] opacity-65">
                Campos customizados, cartões condicionais, Cloze, TTS e CSS compartilhado
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const removed = await onCleanupEmptyCards();
                setStatusMsg(`${removed} cartão(ões) vazio(s) removido(s) da coleção.`);
              }}
              className="px-3 py-1.5 rounded-xl border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1.5 cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Limpar Cartões Vazios</span>
            </button>
            <button
              type="button"
              onClick={() => void handleClone()}
              className="onigiri-btn-primary px-3 py-1.5 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Clonar / Novo Modelo</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="mx-6 mt-3 p-2.5 rounded-xl bg-sky-500/15 border border-sky-500/40 text-sky-300">
            {statusMsg}
          </div>
        )}

        <div className="flex-1 grid grid-cols-1 lg:grid-cols-[220px_1fr_300px] overflow-hidden">
          {/* Left: Notetypes list */}
          <div
            className="border-r p-3 space-y-1 overflow-y-auto"
            style={{ borderColor: 'var(--surface-divider)' }}
          >
            <div className="oni-eyebrow px-2 pb-1">MODELOS</div>
            {notetypes.map((nt) => (
              <button
                key={nt.id}
                type="button"
                onClick={() => selectModel(nt)}
                className="w-full text-left px-3 py-2 rounded-xl transition-colors cursor-pointer"
                style={{
                  background: nt.id === selectedId ? 'var(--highlight-bg)' : 'transparent',
                  fontWeight: nt.id === selectedId ? 700 : 500,
                }}
              >
                <div className="truncate">{nt.name}</div>
                <div className="text-[10px] opacity-60">
                  {nt.fields.length} campos · {nt.kind}
                </div>
              </button>
            ))}
          </div>

          {/* Center: Fields & Templates Editor */}
          <div className="p-5 overflow-y-auto space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Nome do Modelo</label>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="oni-input w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Tipo</label>
                <select
                  value={draft.kind}
                  onChange={(e) =>
                    setDraft({ ...draft, kind: e.target.value as Notetype['kind'] })
                  }
                  className="oni-input w-full px-3 py-2"
                >
                  <option value="normal">Padrão / Invertido</option>
                  <option value="cloze">Omissão de Palavras (Cloze)</option>
                  <option value="image_occlusion">Oclusão de Imagem</option>
                </select>
              </div>
            </div>

            {/* Fields */}
            <div className="onigiri-card p-3.5 space-y-2.5">
              <span className="oni-eyebrow block">CAMPOS DA NOTA (FIELDS)</span>
              <div className="space-y-1.5">
                {draft.fields.map((f, idx) => (
                  <div
                    key={`${f.ord}-${idx}`}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg"
                    style={{ background: 'var(--surface-subtle)' }}
                  >
                    <span className="w-5 opacity-50">{idx + 1}.</span>
                    <input
                      type="text"
                      value={f.name}
                      onChange={(e) => {
                        const copy = [...draft.fields];
                        copy[idx] = { ...f, name: e.target.value };
                        setDraft({ ...draft, fields: copy });
                      }}
                      className="oni-input flex-1 px-2 py-1"
                    />
                    <label className="flex items-center gap-1 text-[10px] opacity-80 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(f.sticky)}
                        onChange={(e) => {
                          const copy = [...draft.fields];
                          copy[idx] = { ...f, sticky: e.target.checked };
                          setDraft({ ...draft, fields: copy });
                        }}
                      />
                      Fixar
                    </label>
                    <button
                      type="button"
                      onClick={() => moveField(idx, -1)}
                      className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveField(idx, 1)}
                      className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    {draft.fields.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const filtered = draft.fields
                            .filter((_, i) => i !== idx)
                            .map((item, i) => ({ ...item, ord: i }));
                          setDraft({ ...draft, fields: filtered });
                        }}
                        className="p-1 text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={newFieldName}
                  onChange={(e) => setNewFieldName(e.target.value)}
                  placeholder="Novo campo (ex: Áudio, Exemplo, Dica)..."
                  className="oni-input flex-1 px-3 py-1.5"
                />
                <button
                  type="button"
                  onClick={handleAddField}
                  className="px-3 py-1.5 rounded-lg border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1 cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Campo</span>
                </button>
              </div>
            </div>

            {/* Templates */}
            {activeTpl && (
              <div className="onigiri-card p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1">
                    {draft.templates.map((t) => (
                      <button
                        key={t.ord}
                        type="button"
                        onClick={() => setActiveTemplateOrd(t.ord)}
                        className="px-2.5 py-1 rounded-lg font-semibold cursor-pointer"
                        style={{
                          background:
                            t.ord === activeTemplateOrd ? 'var(--accent-color)' : 'var(--surface-subtle)',
                          color: t.ord === activeTemplateOrd ? 'var(--accent-fg)' : 'var(--fg)',
                        }}
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>
                  {draft.kind === 'normal' && (
                    <button
                      type="button"
                      onClick={handleAddTemplate}
                      className="px-2.5 py-1 rounded-lg border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1 cursor-pointer"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <Plus className="w-3 h-3" />
                      <span>Novo Cartão</span>
                    </button>
                  )}
                </div>

                <div>
                  <label className="block font-semibold mb-1">Template da Frente (HTML)</label>
                  <textarea
                    rows={3}
                    value={activeTpl.qfmt}
                    onChange={(e) => {
                      const next = draft.templates.map((t) =>
                        t.ord === activeTpl.ord ? { ...t, qfmt: e.target.value } : t
                      );
                      setDraft({ ...draft, templates: next });
                    }}
                    className="oni-input w-full p-2.5 font-mono text-[11px]"
                  />
                </div>

                <div>
                  <label className="block font-semibold mb-1">Template do Verso (HTML)</label>
                  <textarea
                    rows={4}
                    value={activeTpl.afmt}
                    onChange={(e) => {
                      const next = draft.templates.map((t) =>
                        t.ord === activeTpl.ord ? { ...t, afmt: e.target.value } : t
                      );
                      setDraft({ ...draft, templates: next });
                    }}
                    className="oni-input w-full p-2.5 font-mono text-[11px]"
                  />
                </div>

                <div>
                  <label className="block font-semibold mb-1">Estilo Compartilhado (CSS)</label>
                  <textarea
                    rows={5}
                    value={draft.css || DEFAULT_CARD_CSS}
                    onChange={(e) => setDraft({ ...draft, css: e.target.value })}
                    className="oni-input w-full p-2.5 font-mono text-[11px]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Right: Live Side-by-Side Preview */}
          <div
            className="border-l p-4 overflow-y-auto space-y-4"
            style={{ borderColor: 'var(--surface-divider)' }}
          >
            <span className="oni-eyebrow block">PREVIEW AO VIVO</span>
            {samplePreview && (
              <>
                <div className="onigiri-card p-4 space-y-2">
                  <div className="text-[10px] uppercase opacity-60 font-bold">Frente</div>
                  <div
                    className="relative overflow-hidden isolate [contain:layout_style] text-sm text-center py-4"
                    dangerouslySetInnerHTML={{ __html: sanitizeCardHtml(samplePreview.questionHtml) }}
                  />
                </div>
                <div className="onigiri-card p-4 space-y-2">
                  <div className="text-[10px] uppercase opacity-60 font-bold">Verso</div>
                  <div
                    className="relative overflow-hidden isolate [contain:layout_style] text-sm text-center py-4"
                    dangerouslySetInnerHTML={{ __html: sanitizeCardHtml(samplePreview.answerHtml) }}
                  />
                </div>
              </>
            )}
          </div>
        </div>

        <div
          className="px-6 py-3.5 border-t flex items-center justify-between"
          style={{ borderColor: 'var(--surface-divider)' }}
        >
          <div>
            {!draft.id.startsWith('nt-') && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await onDeleteNotetype(draft.id);
                    onClose();
                  } catch (err) {
                    setStatusMsg(err instanceof Error ? err.message : 'Erro ao excluir modelo');
                  }
                }}
                className="px-3 py-1.5 rounded-xl text-red-400 border border-red-500/40 hover:bg-red-500/15 cursor-pointer"
              >
                Excluir Modelo
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={async () => {
                await onSaveNotetype(draft);
                setStatusMsg('Modelo salvo com sucesso!');
              }}
              className="onigiri-btn-primary px-5 py-2 rounded-xl cursor-pointer"
            >
              Salvar Modelo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
