import React, { useEffect, useState } from 'react';
import { Image as ImageIcon, Smile, Trash2, Upload, X } from 'lucide-react';
import type { Deck } from '@kortex/shared';
import { getAuthToken, resolveMediaUrl, uploadMediaFileApi } from '../lib/apiClient.js';

interface DeckIconPickerModalProps {
  deck: Deck | null;
  onClose: () => void;
  onSaveIcon: (deck: Deck, icon: string) => Promise<void>;
}

const QUICK_EMOJIS = [
  '📘', '🇬🇧', '🇯🇵', '🇪🇸', '🇫🇷', '🇩🇪',
  '🧬', '⚕️', '💻', '📐', '🎨', '🏛️',
  '⚡', '🌸', '⛩️', '🎯', '🔥', '🧠',
  '🎵', '⚖️', '🌍', '🍙', '📚', '🧪',
];

export const DeckIconPickerModal: React.FC<DeckIconPickerModalProps> = ({
  deck,
  onClose,
  onSaveIcon,
}) => {
  const [draftIcon, setDraftIcon] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraftIcon(deck?.icon || '');
  }, [deck]);

  if (!deck) return null;

  const isImageIcon =
    draftIcon.startsWith('/') ||
    draftIcon.startsWith('http') ||
    draftIcon.startsWith('data:');

  const handleUploadImage = async (file: File) => {
    setSaving(true);
    try {
      if (getAuthToken()) {
        const up = await uploadMediaFileApi(file);
        // Never persist `?token=<JWT>` inside `deck.icon`; `resolveMediaUrl()` runs at render time
        setDraftIcon(`/api/media/${encodeURIComponent(up.filename)}`);
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = reject;
          r.readAsDataURL(file);
        });
        setDraftIcon(dataUrl);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveIcon(deck, draftIcon.trim());
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="oni-modal-card w-full max-w-md p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-bold text-sm truncate">Ícone / Emoji do Baralho</h3>
            <p className="text-[11px] opacity-65 truncate">{deck.name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Active Icon Preview & Manual Emoji Input */}
        <div
          className="p-3 rounded-2xl border flex items-center justify-between gap-3"
          style={{ background: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 text-xl"
              style={{ background: 'var(--canvas-inset)', borderColor: 'var(--border)' }}
            >
              {!draftIcon ? (
                <Smile className="w-4 h-4 opacity-40" />
              ) : isImageIcon ? (
                <img
                  src={resolveMediaUrl(draftIcon)}
                  alt=""
                  className="w-full h-full rounded-xl object-cover"
                />
              ) : (
                <span>{draftIcon}</span>
              )}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold">
                {draftIcon ? 'Ícone selecionado' : 'Sem ícone (padrão limpo)'}
              </div>
              <div className="text-[11px] opacity-65">Escolha um emoji, digite ou envie uma imagem</div>
            </div>
          </div>

          {draftIcon && (
            <button
              type="button"
              onClick={() => setDraftIcon('')}
              className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-red-400 border border-red-500/35 hover:bg-red-500/15 inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Trash2 className="w-3 h-3" />
              <span>Remover</span>
            </button>
          )}
        </div>

        <div className="space-y-2">
          <div className="oni-eyebrow">DIGITAR EMOJI OU ENVIAR IMAGEM</div>
          <div className="flex gap-2">
            <input
              type="text"
              value={isImageIcon ? '' : draftIcon}
              onChange={(e) => setDraftIcon(e.target.value)}
              placeholder="Cole ou digite um emoji (opcional)"
              maxLength={8}
              className="oni-input flex-1 px-3 py-2 text-sm"
            />
            <label
              className="px-3.5 py-2 rounded-xl border hover:bg-[var(--highlight-bg)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Imagem</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUploadImage(f);
                  e.currentTarget.value = '';
                }}
              />
            </label>
          </div>
        </div>

        <div className="space-y-2">
          <div className="oni-eyebrow">EMOJIS RÁPIDOS</div>
          <div className="grid grid-cols-6 sm:grid-cols-8 gap-1.5">
            {QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => setDraftIcon(em)}
                className={`h-9 rounded-xl text-base flex items-center justify-center border cursor-pointer transition-transform hover:scale-105 ${
                  draftIcon === em ? 'ring-2 ring-[var(--accent-color)]' : ''
                }`}
                style={{
                  background: 'var(--surface-subtle)',
                  borderColor: 'var(--border)',
                }}
              >
                {em}
              </button>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="onigiri-btn-primary px-4 py-2 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>{saving ? 'Salvando...' : 'Salvar Ícone'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
