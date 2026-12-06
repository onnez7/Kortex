import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderInput,
  Layers,
  Loader2,
  Music,
  Play,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type { SharedDeckImportResult, SharedDeckSummary } from '@kortex/shared';
import { importSharedDeckApi } from '../lib/apiClient.js';

interface SharedDeckImportModalProps {
  open: boolean;
  share: SharedDeckSummary | null;
  loadingPreview?: boolean;
  previewError?: string | null;
  onSyncAfterImport: () => Promise<void>;
  onOpenDeck: (deckId: string) => void;
  onStartStudy: (deckId: string) => void;
  onClose: () => void;
}

export const SharedDeckImportModal: React.FC<SharedDeckImportModalProps> = ({
  open,
  share,
  loadingPreview = false,
  previewError = null,
  onSyncAfterImport,
  onOpenDeck,
  onStartStudy,
  onClose,
}) => {
  const [parentPrefix, setParentPrefix] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [result, setResult] = useState<SharedDeckImportResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setParentPrefix(share?.defaultParentPrefix || '');
    setImportError(null);
    setResult(null);
  }, [open, share?.code, share?.defaultParentPrefix]);

  if (!open) return null;

  const handleImport = async () => {
    if (!share) return;
    setImporting(true);
    setImportError(null);
    try {
      const res = await importSharedDeckApi(share.code, parentPrefix.trim());
      setResult(res);
      await onSyncAfterImport();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Erro ao adicionar baralho.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
      <div className="oni-modal-card w-full max-w-lg overflow-hidden">
        <div
          className="px-5 py-4 border-b flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-color)', color: 'var(--accent-fg)' }}
            >
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold">Baralho Compartilhado</h2>
              <p className="text-xs" style={{ color: 'var(--fg-subtle)' }}>
                Adicione diretamente na sua conta para estudar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--highlight-bg)] cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loadingPreview ? (
            <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--accent-color)]" />
              <span style={{ color: 'var(--fg-subtle)' }}>Carregando informações do baralho...</span>
            </div>
          ) : previewError ? (
            <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-400">
              {previewError}
            </div>
          ) : share && !result ? (
            <>
              <div
                className="p-4 rounded-xl border space-y-2.5"
                style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold leading-snug">{share.title}</h3>
                    <div
                      className="text-xs flex items-center gap-1.5 mt-0.5"
                      style={{ color: 'var(--fg-subtle)' }}
                    >
                      <User className="w-3.5 h-3.5" />
                      <span>Compartilhado por {share.ownerName}</span>
                    </div>
                  </div>
                </div>

                {share.description && (
                  <p className="text-xs leading-relaxed opacity-85">{share.description}</p>
                )}

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div
                    className="px-3 py-2 rounded-lg border text-center"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="text-sm font-bold">{share.cardCount}</div>
                    <div className="text-[11px] opacity-70">Cartões</div>
                  </div>
                  <div
                    className="px-3 py-2 rounded-lg border text-center"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="text-sm font-bold flex items-center justify-center gap-1">
                      <Layers className="w-3.5 h-3.5 opacity-75" />
                      {share.deckCount}
                    </div>
                    <div className="text-[11px] opacity-70">Baralhos</div>
                  </div>
                  <div
                    className="px-3 py-2 rounded-lg border text-center"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="text-sm font-bold flex items-center justify-center gap-1">
                      <Music className="w-3.5 h-3.5 opacity-75" />
                      {share.mediaCount}
                    </div>
                    <div className="text-[11px] opacity-70">Mídias</div>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider mb-1 opacity-70">
                  Pasta de destino na sua conta (opcional)
                </label>
                <div className="relative">
                  <FolderInput className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                  <input
                    type="text"
                    value={parentPrefix}
                    onChange={(e) => setParentPrefix(e.target.value)}
                    placeholder="Deixe vazio para adicionar na raiz"
                    className="oni-input w-full pl-9 pr-3 py-2 text-xs"
                  />
                </div>
              </div>

              {importError && (
                <div className="px-3.5 py-2.5 rounded-xl text-xs bg-red-500/10 text-red-400 border border-red-500/20">
                  {importError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleImport()}
                  className="onigiri-btn-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {importing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {importing ? 'Adicionando...' : 'Adicionar Baralho na Minha Conta'}
                  </span>
                </button>
              </div>
            </>
          ) : result ? (
            <div className="space-y-4">
              <div
                className="p-4 rounded-xl border space-y-2"
                style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
              >
                <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Baralho adicionado com sucesso!</span>
                </div>
                <p className="text-xs font-semibold">{result.primaryDeckName}</p>
                <p className="text-xs" style={{ color: 'var(--fg-subtle)' }}>
                  {result.importedCards} novos cartões adicionados ({result.importedNotes} notas) •{' '}
                  {result.linkedMediaFiles} arquivos de áudio/imagem vinculados.
                  {result.skippedDuplicateNotes > 0 &&
                    ` ${result.skippedDuplicateNotes} notas que você já tinha foram preservadas sem perder seu progresso.`}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onOpenDeck(result.primaryDeckId);
                    onClose();
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                >
                  Abrir Baralho
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onStartStudy(result.primaryDeckId);
                    onClose();
                  }}
                  className="onigiri-btn-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Estudar Agora</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
