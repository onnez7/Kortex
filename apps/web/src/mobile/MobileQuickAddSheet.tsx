import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Braces, ExternalLink, Plus, Sparkles, X } from 'lucide-react';
import type { Deck, MobileHapticsIntensity, Notetype } from '@kortex/shared';
import { triggerHaptic } from '../lib/nativeBridge.js';

interface MobileQuickAddSheetProps {
  isOpen: boolean;
  decks: Deck[];
  notetypes: Notetype[];
  initialDeckId?: string;
  hapticsIntensity: MobileHapticsIntensity;
  onClose: () => void;
  onSaveNote: (payload: {
    deckId: string;
    notetypeId: string;
    fields: string[];
    tags: string[];
  }) => Promise<void>;
  onOpenFullEditor: (deckId?: string) => void;
  onToast: (msg: string) => void;
}

export const MobileQuickAddSheet: React.FC<MobileQuickAddSheetProps> = ({
  isOpen,
  decks,
  notetypes,
  initialDeckId,
  hapticsIntensity,
  onClose,
  onSaveNote,
  onOpenFullEditor,
  onToast,
}) => {
  const activeDecks = useMemo(
    () => decks.filter((d) => !d.deleted && !d.isFiltered),
    [decks]
  );

  const basicNt = useMemo(
    () =>
      notetypes.find((n) => n.id === 'nt-basic') ||
      notetypes.find((n) => n.kind !== 'cloze' && n.kind !== 'image_occlusion') ||
      notetypes[0],
    [notetypes]
  );

  const clozeNt = useMemo(
    () => notetypes.find((n) => n.id === 'nt-cloze') || notetypes.find((n) => n.kind === 'cloze'),
    [notetypes]
  );
  const hasClozeNotetype = Boolean(clozeNt);

  const [mode, setMode] = useState<'basic' | 'cloze'>('basic');
  const [deckId, setDeckId] = useState<string>('');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const frontRef = useRef<HTMLTextAreaElement | null>(null);
  const wasOpenRef = useRef(false);
  const focusTimerRef = useRef<number | null>(null);

  const scheduleFocusFront = (delayMs: number) => {
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
    }
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null;
      frontRef.current?.focus();
    }, delayMs);
  };

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      const validInitial = activeDecks.find((d) => d.id === initialDeckId)?.id;
      setDeckId(validInitial || activeDecks[0]?.id || '');
      if (!hasClozeNotetype) setMode('basic');
      setError(null);
      scheduleFocusFront(60);
    } else if (deckId && !activeDecks.some((d) => d.id === deckId)) {
      setDeckId(activeDecks[0]?.id || '');
    }
  }, [isOpen, initialDeckId, activeDecks, deckId, hasClozeNotetype]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, saving, onClose]);

  if (!isOpen) return null;

  const nextClozeIndex = () => {
    const matches = Array.from(front.matchAll(/\{\{c(\d+)::/gi)).map((m) => Number(m[1]));
    const valid = matches.filter((n) => n >= 1 && n <= 99);
    const maxNum = valid.length > 0 ? Math.max(...valid) : 0;
    return Math.min(99, maxNum + 1);
  };

  const plainTextToCardHtml = (raw: string): string =>
    raw
      .trim()
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\r?\n/g, '<br>');

  const insertCloze = () => {
    const num = nextClozeIndex();
    const el = frontRef.current;
    if (!el) {
      setFront((prev) => `${prev}${prev ? ' ' : ''}{{c${num}::resposta}}`);
      return;
    }
    const start = el.selectionStart ?? front.length;
    const end = el.selectionEnd ?? front.length;
    const selected = front.slice(start, end) || 'texto';
    const wrapped = `{{c${num}::${selected}}}`;
    const nextValue = front.slice(0, start) + wrapped + front.slice(end);
    setFront(nextValue);
    void triggerHaptic('light', hapticsIntensity);
    requestAnimationFrame(() => {
      el.focus();
      const innerStart = start + `{{c${num}::`.length;
      el.setSelectionRange(innerStart, innerStart + selected.length);
    });
  };

  const handleSave = async (keepOpen: boolean) => {
    if (!deckId) {
      setError('Escolha ou crie um baralho antes de salvar.');
      return;
    }
    if (!front.trim()) {
      setError(mode === 'cloze' ? 'Digite o texto do cartão.' : 'Preencha a frente do cartão.');
      return;
    }
    if (mode === 'cloze') {
      if (!clozeNt) {
        setError('Nenhum modelo Cloze disponível neste baralho.');
        return;
      }
      if (!/\{\{c([1-9]\d?)::/i.test(front)) {
        setError('Adicione pelo menos uma omissão {{c1::...}} antes de salvar.');
        return;
      }
    }
    const targetNt = mode === 'cloze' ? clozeNt : basicNt;
    if (!targetNt) {
      setError('Nenhum modelo de nota disponível.');
      return;
    }

    const fieldCount = Math.max(2, targetNt.fields?.length || 2);
    const frontHtml = plainTextToCardHtml(front);
    const backHtml = plainTextToCardHtml(back);
    const fields = Array.from({ length: fieldCount }, (_, idx) => {
      if (idx === 0) return frontHtml;
      if (idx === 1) return backHtml;
      return '';
    });

    const tags = tagsRaw
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    setSaving(true);
    setError(null);
    try {
      await onSaveNote({
        deckId,
        notetypeId: targetNt.id,
        fields,
        tags,
      });
      void triggerHaptic('success', hapticsIntensity);
      if (keepOpen) {
        setFront('');
        setBack('');
        onToast('Cartão adicionado!');
        scheduleFocusFront(40);
      } else {
        setFront('');
        setBack('');
        setTagsRaw('');
        onToast('Cartão salvo!');
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar cartão.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Adicionar cartão rápido"
        className="kortex-sheet-enter kortex-mobile-sheet-safe w-full max-w-lg rounded-t-[28px] border-t px-4 pt-3 shadow-2xl space-y-3.5 max-h-[92dvh] overflow-y-auto"
        style={{
          background: 'var(--modal-glass)',
          borderColor: 'var(--border-glass)',
          color: 'var(--fg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag Handle */}
        <div className="w-10 h-1 rounded-full mx-auto opacity-30" style={{ background: 'var(--fg)' }} />

        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-color)', color: 'var(--accent-fg)' }}
            >
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold leading-tight">Cartão Rápido</h2>
              <p className="text-[11px]" style={{ color: 'var(--fg-subtle)' }}>
                Salvo direto offline para revisão FSRS
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullEditor(deckId || undefined);
              }}
              className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border flex items-center gap-1 cursor-pointer"
              style={{ borderColor: 'var(--border-glass)', background: 'var(--surface-subtle)' }}
            >
              <ExternalLink className="w-3 h-3" />
              <span>Completo</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              style={{ background: 'var(--surface-input)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Deck + Mode Switcher */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold opacity-70">Baralho</span>
            <select
              value={deckId}
              onChange={(e) => setDeckId(e.target.value)}
              className="oni-input w-full px-3 py-2.5 text-xs font-semibold"
            >
              {activeDecks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-1">
            <span className="text-[11px] font-semibold opacity-70 block">Tipo Rápido</span>
            <div
              className="grid grid-cols-2 p-1 rounded-xl border"
              style={{
                background: 'var(--surface-subtle)',
                borderColor: 'var(--border-glass)',
              }}
            >
              <button
                type="button"
                onClick={() => setMode('basic')}
                className="py-2 rounded-lg text-xs font-bold transition-all cursor-pointer"
                style={
                  mode === 'basic'
                    ? { background: 'var(--accent-color)', color: 'var(--accent-fg)' }
                    : { color: 'var(--fg-subtle)' }
                }
              >
                Básico
              </button>
              <button
                type="button"
                disabled={!hasClozeNotetype}
                onClick={() => setMode('cloze')}
                className="py-2 rounded-lg text-xs font-bold transition-all cursor-pointer disabled:opacity-40"
                style={
                  mode === 'cloze'
                    ? { background: 'var(--accent-color)', color: 'var(--accent-fg)' }
                    : { color: 'var(--fg-subtle)' }
                }
              >
                Cloze (Omissão)
              </button>
            </div>
          </div>
        </div>

        {/* Front / Cloze Textarea */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="kortex-quick-front" className="text-xs font-semibold">
              {mode === 'cloze' ? 'Texto com omissões' : 'Frente (Pergunta)'}
            </label>
            {mode === 'cloze' && (
              <button
                type="button"
                onClick={insertCloze}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                style={{
                  background: 'color-mix(in srgb, var(--accent-color) 18%, transparent)',
                  color: 'var(--accent-color)',
                }}
              >
                <Braces className="w-3 h-3" />
                <span>+ Omissão c{nextClozeIndex()}</span>
              </button>
            )}
          </div>
          <textarea
            id="kortex-quick-front"
            ref={frontRef}
            value={front}
            onChange={(e) => setFront(e.target.value)}
            rows={3}
            placeholder={
              mode === 'cloze'
                ? 'Ex.: A capital do Japão é {{c1::Tóquio}}.'
                : 'Digite a pergunta ou termo...'
            }
            className="oni-input w-full px-3.5 py-2.5 text-sm leading-relaxed min-h-[86px] resize-y"
          />
        </div>

        {/* Back / Extra */}
        <div className="space-y-1.5">
          <label htmlFor="kortex-quick-back" className="text-xs font-semibold block">
            {mode === 'cloze' ? 'Nota Extra (opcional)' : 'Verso (Resposta)'}
          </label>
          <textarea
            id="kortex-quick-back"
            value={back}
            onChange={(e) => setBack(e.target.value)}
            rows={2}
            placeholder={
              mode === 'cloze' ? 'Dica, mnemônico ou tradução...' : 'Digite a resposta...'
            }
            className="oni-input w-full px-3.5 py-2.5 text-sm leading-relaxed min-h-[72px] resize-y"
          />
        </div>

        {/* Tags */}
        <div className="space-y-1">
          <label htmlFor="kortex-quick-tags" className="text-[11px] font-semibold opacity-70 block">
            Tags (separadas por espaço)
          </label>
          <input
            id="kortex-quick-tags"
            type="text"
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder="ex.: neuro anatomia prova1"
            className="oni-input w-full px-3.5 py-2 text-xs"
          />
        </div>

        {error && (
          <div className="text-xs text-red-400 font-semibold px-1">{error}</div>
        )}

        {/* Footer Buttons */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(true)}
            className="min-h-[48px] rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            style={{
              background: 'var(--surface-glass)',
              borderColor: 'var(--border-glass)',
            }}
          >
            <Plus className="w-4 h-4" />
            <span>Salvar + Novo</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(false)}
            className="min-h-[48px] rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-lg"
            style={{
              background: 'var(--accent-color)',
              color: 'var(--accent-fg)',
            }}
          >
            <span>{saving ? 'Salvando...' : 'Salvar Cartão'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
