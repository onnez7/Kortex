import React from 'react';
import { Pencil, X } from 'lucide-react';
import type { Deck } from '@kortex/shared';

interface CreateDeckModalProps {
  parentDeckName: string | null;
  newDeckName: string;
  newDeckIcon: string;
  onChangeName: (value: string) => void;
  onChangeIcon: (value: string) => void;
  onClose: () => void;
  onSubmit: () => Promise<void>;
}

export const CreateDeckModal: React.FC<CreateDeckModalProps> = ({
  parentDeckName,
  newDeckName,
  newDeckIcon,
  onChangeName,
  onChangeIcon,
  onClose,
  onSubmit,
}) => {
  if (parentDeckName === null) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={parentDeckName ? `Novo Sub-baralho em ${parentDeckName}` : 'Novo Baralho'}
    >
      <div className="oni-modal-card w-full max-w-sm p-5 space-y-4">
        <h3 className="font-bold text-base">
          {parentDeckName ? `Novo Sub-baralho em "${parentDeckName}"` : 'Novo Baralho'}
        </h3>
        <div className="flex gap-2">
          <input
            type="text"
            value={newDeckIcon}
            onChange={(e) => onChangeIcon(e.target.value)}
            placeholder="Sem"
            title="Emoji opcional do baralho"
            aria-label="Ícone opcional do baralho"
            className="oni-input w-16 text-center text-sm py-2"
            maxLength={8}
          />
          <input
            type="text"
            value={newDeckName}
            onChange={(e) => onChangeName(e.target.value)}
            placeholder="Nome (use :: para sub-baralho)"
            aria-label="Nome do baralho"
            autoFocus
            className="oni-input flex-1 px-3 py-2 text-sm"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChangeIcon('')}
            className={`px-2 py-1 rounded-lg text-[11px] border cursor-pointer ${
              newDeckIcon === '' ? 'ring-1 ring-[var(--accent-color)]' : ''
            }`}
            style={{ borderColor: 'var(--border)' }}
          >
            Sem ícone
          </button>
          {['📘', '🇬🇧', '🇯🇵', '🧬', '💻', '📐', '🎯'].map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => onChangeIcon(em)}
              aria-label={`Escolher ícone ${em}`}
              className={`w-7 h-7 rounded-lg text-sm border flex items-center justify-center cursor-pointer ${
                newDeckIcon === em ? 'ring-2 ring-[var(--accent-color)]' : ''
              }`}
              style={{ borderColor: 'var(--border)' }}
            >
              {em}
            </button>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void onSubmit()}
            className="onigiri-btn-primary px-4 py-1.5 rounded-xl text-xs cursor-pointer"
          >
            Criar
          </button>
        </div>
      </div>
    </div>
  );
};

interface RenameDeckModalProps {
  target: Deck | null;
  value: string;
  error: string | null;
  busy: boolean;
  onChangeValue: (next: string) => void;
  onClose: () => void;
  onSubmit: () => Promise<void>;
}

export const RenameDeckModal: React.FC<RenameDeckModalProps> = ({
  target,
  value,
  error,
  busy,
  onChangeValue,
  onClose,
  onSubmit,
}) => {
  if (target === null) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Renomear Baralho"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="oni-modal-card w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 border-b flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-color)', color: 'var(--accent-fg)' }}
            >
              <Pencil className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-base truncate">Renomear Baralho</h3>
              <p className="text-xs truncate" style={{ color: 'var(--fg-subtle)' }}>
                {target.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer disabled:opacity-50"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSubmit();
          }}
          className="p-5 space-y-4"
        >
          <div>
            <label
              htmlFor="rename-deck-input"
              className="block text-[11px] font-semibold uppercase tracking-wider mb-1.5 opacity-70"
            >
              Novo caminho / nome do baralho
            </label>
            <input
              id="rename-deck-input"
              type="text"
              autoFocus
              value={value}
              onChange={(e) => onChangeValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && !busy) {
                  onClose();
                }
              }}
              placeholder="Ex: Curso::Módulo 01::Aula 01"
              className="oni-input w-full px-3 py-2.5 text-sm"
            />
            <p className="text-[11px] mt-1.5 leading-relaxed" style={{ color: 'var(--fg-subtle)' }}>
              Use <code>::</code> para organizar em sub-baralhos. Todos os sub-baralhos filhos são atualizados juntos.
            </p>
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl text-xs bg-red-500/10 text-red-400 border border-red-500/20">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] cursor-pointer disabled:opacity-50"
              style={{ borderColor: 'var(--border)' }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy || !value.trim()}
              className="onigiri-btn-primary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Salvando...' : 'Salvar Nome'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface DeleteDeckConfirmModalProps {
  deck: Deck | null;
  onClose: () => void;
  onConfirmDelete: (deck: Deck) => Promise<void>;
}

export const DeleteDeckConfirmModal: React.FC<DeleteDeckConfirmModalProps> = ({
  deck,
  onClose,
  onConfirmDelete,
}) => {
  if (!deck) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Excluir baralho"
      onClick={onClose}
    >
      <div
        className="oni-modal-card w-full max-w-md p-5 sm:p-6 space-y-4 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-rose-400">Excluir baralho?</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="opacity-85 leading-relaxed">
          Tem certeza que deseja excluir o baralho <b>{deck.name}</b> e todos os seus subbaralhos e
          cartões? Esta ação será sincronizada com o servidor.
        </p>
        <div className="flex justify-end gap-2 pt-1">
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
            onClick={() => void onConfirmDelete(deck)}
            className="px-4 py-2 rounded-xl bg-rose-500 text-white font-semibold hover:bg-rose-600 cursor-pointer"
          >
            Excluir baralho
          </button>
        </div>
      </div>
    </div>
  );
};
