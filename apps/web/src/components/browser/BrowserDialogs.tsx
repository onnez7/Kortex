import React from 'react';
import { Clock, FolderInput, Sparkles, Tag, Trash2, X } from 'lucide-react';
import type { Deck } from '@kortex/shared';

export type ActiveBrowserDialog =
  | null
  | { type: 'move_deck'; cardIds: string[] }
  | { type: 'add_tag'; cardIds: string[] }
  | { type: 'remove_tag'; cardIds: string[] }
  | { type: 'set_due'; cardIds: string[] }
  | { type: 'reposition'; cardIds: string[] }
  | { type: 'confirm_delete'; noteIds: string[]; cardCount: number };

export type BrowserBatchOp =
  | { type: 'move_deck'; deckId: string }
  | { type: 'set_due_days'; spec: string }
  | { type: 'reposition'; start: number; step: number; randomize: boolean }
  | { type: 'add_tag'; tag: string }
  | { type: 'remove_tag'; tag: string };

interface BrowserDialogsProps {
  dialog: ActiveBrowserDialog;
  dialogBusy: boolean;
  setDialogBusy: (busy: boolean) => void;
  onClose: () => void;
  dialogDeckId: string;
  setDialogDeckId: (id: string) => void;
  dialogDeckFilter: string;
  setDialogDeckFilter: (filter: string) => void;
  nonFilteredDecksSorted: Deck[];
  dialogTagInput: string;
  setDialogTagInput: (val: string) => void;
  allTags: string[];
  dialogDueSpec: string;
  setDialogDueSpec: (val: string) => void;
  dialogRepoStart: number;
  setDialogRepoStart: (val: number) => void;
  dialogRepoStep: number;
  setDialogRepoStep: (val: number) => void;
  dialogRepoRandom: boolean;
  setDialogRepoRandom: (val: boolean) => void;
  onBatchAction: (cardIds: string[], op: BrowserBatchOp) => Promise<void>;
  onDeleteNote: (noteId: string) => void;
  onDeleteNotes?: (noteIds: string[]) => Promise<void>;
  onClearSelection: () => void;
}

export const BrowserDialogs: React.FC<BrowserDialogsProps> = ({
  dialog,
  dialogBusy,
  setDialogBusy,
  onClose,
  dialogDeckId,
  setDialogDeckId,
  dialogDeckFilter,
  setDialogDeckFilter,
  nonFilteredDecksSorted,
  dialogTagInput,
  setDialogTagInput,
  allTags,
  dialogDueSpec,
  setDialogDueSpec,
  dialogRepoStart,
  setDialogRepoStart,
  dialogRepoStep,
  setDialogRepoStep,
  dialogRepoRandom,
  setDialogRepoRandom,
  onBatchAction,
  onDeleteNote,
  onDeleteNotes,
  onClearSelection,
}) => {
  if (!dialog) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={() => {
        if (!dialogBusy) onClose();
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
                onClose();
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
                <span>
                  Alterar Baralho ({dialog.cardIds.length} cartão
                  {dialog.cardIds.length > 1 ? 'ões' : ''})
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
              >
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
                aria-label="Filtrar baralhos"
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
                  onClick={onClose}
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
                onClose();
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
                  {dialog.type === 'add_tag' ? 'Adicionar Tag' : 'Remover Tag'} (
                  {dialog.cardIds.length})
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
              >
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
                aria-label="Nome da tag"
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
                  onClick={onClose}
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
                onClose();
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
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
              >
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
                aria-label="Intervalo de vencimento em dias"
                className="oni-input w-full px-3 py-2 text-xs"
              />
              <p className="text-[11px] opacity-70 leading-relaxed">
                Informe dias a partir de hoje (<code>0</code> = hoje, <code>3-7</code> = distribuir
                aleatoriamente entre 3 e 7 dias).
              </p>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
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
                onClose();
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
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="repo-start-input"
                    className="block text-[11px] font-semibold uppercase opacity-70 mb-1"
                  >
                    Posição inicial
                  </label>
                  <input
                    id="repo-start-input"
                    type="number"
                    min={0}
                    value={dialogRepoStart}
                    onChange={(e) => setDialogRepoStart(Number(e.target.value))}
                    className="oni-input w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="repo-step-input"
                    className="block text-[11px] font-semibold uppercase opacity-70 mb-1"
                  >
                    Passo (Step)
                  </label>
                  <input
                    id="repo-step-input"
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
                  onClick={onClose}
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
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="p-1 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs leading-relaxed">
                Tem certeza que deseja excluir{' '}
                <b>
                  {dialog.noteIds.length} nota{dialog.noteIds.length > 1 ? 's' : ''}
                </b>{' '}
                ({dialog.cardCount} cartão{dialog.cardCount > 1 ? 'ões' : ''} selecionado
                {dialog.cardCount > 1 ? 's' : ''})? Essa ação removerá os cartões do baralho e da
                sua coleção.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={dialogBusy}
                  onClick={onClose}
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
                      onClearSelection();
                      onClose();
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
  );
};
