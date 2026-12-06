import type React from 'react';
import { useMemo, useState } from 'react';
import {
  Download,
  Edit3,
  Filter,
  Folder,
  FolderPlus,
  HardDriveDownload,
  Layers,
  Play,
  Plus,
  RotateCcw,
  Share2,
  Sliders,
  Smile,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  createDefaultMobileSettings,
  type Card,
  type Deck,
  type DeckTreeNode,
  type Note,
  type UserSettings,
} from '@kortex/shared';
import { downloadApkgExportApi, resolveMediaUrl } from '../lib/apiClient.js';
import { triggerHaptic } from '../lib/nativeBridge.js';
import {
  cacheMediaFilesOffline,
  extractDeckMediaFilenames,
} from '../lib/offlineMediaCache.js';

interface MobileDeckActionSheetProps {
  node: DeckTreeNode | null;
  allDecks: Deck[];
  cards: Card[];
  notes: Note[];
  settings: UserSettings;
  isAuthenticated: boolean;
  onClose: () => void;
  onStartStudy: (deckId: string) => void;
  onOpenQuickAdd: (deckId: string) => void;
  onOpenCustomStudy: (deck: Deck) => void;
  onOpenDeckOptions: (deck: Deck) => void;
  onOpenShareDeck: (deck: Deck) => void;
  onToggleFavorite: (deck: Deck) => Promise<void>;
  onRenameDeck: (deck: Deck) => void;
  onCreateSubdeck: (parentName: string) => void;
  onOpenIconPicker: (deck: Deck) => void;
  onUnburyDeck: (deckId: string) => Promise<void>;
  onDeleteDeck: (deck: Deck) => void;
  onToast: (msg: string) => void;
}

export const MobileDeckActionSheet: React.FC<MobileDeckActionSheetProps> = ({
  node,
  allDecks,
  cards,
  notes,
  settings,
  isAuthenticated,
  onClose,
  onStartStudy,
  onOpenQuickAdd,
  onOpenCustomStudy,
  onOpenDeckOptions,
  onOpenShareDeck,
  onToggleFavorite,
  onRenameDeck,
  onCreateSubdeck,
  onOpenIconPicker,
  onUnburyDeck,
  onDeleteDeck,
  onToast,
}) => {
  const mobile = useMemo(
    () => ({ ...createDefaultMobileSettings(), ...(settings.mobileSettings || {}) }),
    [settings.mobileSettings]
  );

  const mediaFilenames = useMemo(() => {
    if (!node) return [];
    return extractDeckMediaFilenames(node.deck, allDecks, cards, notes);
  }, [node, allDecks, cards, notes]);

  const [downloadingMedia, setDownloadingMedia] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<'favorite' | 'unbury' | 'export' | null>(null);

  if (!node) return null;

  const { deck, counts, shortName } = node;
  const totalDue = counts.newCount + counts.learningCount + counts.reviewCount;
  const hasImageIcon =
    Boolean(deck.icon) &&
    (deck.icon!.startsWith('/') || deck.icon!.startsWith('http') || deck.icon!.startsWith('data:'));

  const handleDownloadDeckMedia = async () => {
    if (downloadingMedia) return;
    setDownloadingMedia(true);
    setDownloadProgress({ done: 0, total: mediaFilenames.length });
    try {
      const res = await cacheMediaFilesOffline(mediaFilenames, {
        wifiOnly: mobile.downloadMediaWifiOnly,
        maxCacheMb: mobile.maxMediaCacheMb,
        onProgress: (done, total) => setDownloadProgress({ done, total }),
      });
      void triggerHaptic(res.ok ? 'success' : 'warning', mobile.hapticsIntensity);
      onToast(res.message);
    } finally {
      setDownloadingMedia(false);
      setDownloadProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Opções do baralho ${deck.name}`}
        className="kortex-sheet-enter kortex-mobile-sheet-safe w-full max-w-lg rounded-t-[28px] border-t px-4 pt-3 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto"
        style={{
          background: 'var(--modal-glass)',
          borderColor: 'var(--border-glass)',
          color: 'var(--fg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full mx-auto opacity-30" style={{ background: 'var(--fg)' }} />

        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border"
              style={{
                background: 'var(--surface-glass)',
                borderColor: 'var(--border-glass)',
              }}
            >
              {hasImageIcon ? (
                <img
                  src={resolveMediaUrl(deck.icon!)}
                  alt=""
                  className="w-7 h-7 rounded-lg object-cover"
                />
              ) : deck.icon ? (
                <span className="text-xl leading-none">{deck.icon}</span>
              ) : deck.isFiltered ? (
                <Layers className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
              ) : (
                <Folder className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold truncate">{shortName}</h2>
              {deck.name !== shortName && (
                <p className="text-[11px] truncate" style={{ color: 'var(--fg-subtle)' }}>
                  {deck.name}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
            style={{ background: 'var(--surface-input)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Stat Badges */}
        <div className="grid grid-cols-4 gap-2">
          <div
            className="p-2.5 rounded-2xl text-center"
            style={{ background: 'var(--new-bubble-bg)', color: 'var(--new-bubble-fg)' }}
          >
            <div className="text-sm font-extrabold tabular-nums">{counts.newCount}</div>
            <div className="text-[10px] font-semibold opacity-80">Novos</div>
          </div>
          <div
            className="p-2.5 rounded-2xl text-center"
            style={{ background: 'var(--learn-bubble-bg)', color: 'var(--learn-bubble-fg)' }}
          >
            <div className="text-sm font-extrabold tabular-nums">{counts.learningCount}</div>
            <div className="text-[10px] font-semibold opacity-80">Aprend.</div>
          </div>
          <div
            className="p-2.5 rounded-2xl text-center"
            style={{ background: 'var(--review-bubble-bg)', color: 'var(--review-bubble-fg)' }}
          >
            <div className="text-sm font-extrabold tabular-nums">{counts.reviewCount}</div>
            <div className="text-[10px] font-semibold opacity-80">Revisar</div>
          </div>
          <div
            className="p-2.5 rounded-2xl text-center border"
            style={{
              background: 'var(--surface-subtle)',
              borderColor: 'var(--border-glass)',
            }}
          >
            <div className="text-sm font-extrabold tabular-nums">{counts.totalCards}</div>
            <div className="text-[10px] font-semibold opacity-70">Total</div>
          </div>
        </div>

        {/* Primary CTA */}
        <button
          type="button"
          onClick={() => {
            void triggerHaptic('medium', mobile.hapticsIntensity);
            onClose();
            if (totalDue > 0) onStartStudy(deck.id);
            else onOpenCustomStudy(deck);
          }}
          className="w-full min-h-[50px] rounded-2xl text-sm font-bold flex items-center justify-center gap-2 shadow-lg cursor-pointer"
          style={{ background: 'var(--accent-color)', color: 'var(--accent-fg)' }}
        >
          {totalDue > 0 ? <Play className="w-4 h-4 fill-current" /> : <Filter className="w-4 h-4" />}
          <span>
            {totalDue > 0
              ? `Estudar Agora (${totalDue})`
              : 'Tudo em dia · Estudo Personalizado'}
          </span>
        </button>

        {/* Per-Deck Offline Media Cache */}
        {mediaFilenames.length > 0 && isAuthenticated && (
          <div
            className="p-3.5 rounded-2xl border space-y-2.5"
            style={{
              background: 'var(--surface-glass)',
              borderColor: 'var(--border-glass)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold">Mídias Offline do Baralho</div>
                <div className="text-[11px]" style={{ color: 'var(--fg-subtle)' }}>
                  {mediaFilenames.length} arquivos (áudio / imagens) referenciados
                </div>
              </div>
              <button
                type="button"
                disabled={downloadingMedia}
                onClick={() => void handleDownloadDeckMedia()}
                className="px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                style={{
                  background: 'color-mix(in srgb, var(--accent-color) 18%, transparent)',
                  color: 'var(--accent-color)',
                }}
              >
                <HardDriveDownload className="w-3.5 h-3.5" />
                <span>{downloadingMedia ? 'Baixando...' : 'Baixar Offline'}</span>
              </button>
            </div>
            {downloadProgress && downloadProgress.total > 0 && (
              <div className="space-y-1">
                <div className="h-1.5 rounded-full overflow-hidden bg-black/25">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.round((downloadProgress.done / downloadProgress.total) * 100)}%`,
                      background: 'var(--accent-color)',
                    }}
                  />
                </div>
                <div className="text-[10.5px] opacity-75">
                  {downloadProgress.done}/{downloadProgress.total} arquivos verificados
                </div>
              </div>
            )}
          </div>
        )}

        {/* Action Grid */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenQuickAdd(deck.id);
            }}
            className="min-h-[48px] px-3 rounded-2xl border flex items-center gap-2.5 text-xs font-semibold text-left cursor-pointer"
            style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
          >
            <Plus className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-color)' }} />
            <span>Adicionar Cartão</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCustomStudy(deck);
            }}
            className="min-h-[48px] px-3 rounded-2xl border flex items-center gap-2.5 text-xs font-semibold text-left cursor-pointer"
            style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
          >
            <Filter className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-color)' }} />
            <span>Estudo Customizado</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenDeckOptions(deck);
            }}
            className="min-h-[48px] px-3 rounded-2xl border flex items-center gap-2.5 text-xs font-semibold text-left cursor-pointer"
            style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
          >
            <Sliders className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-color)' }} />
            <span>Opções & FSRS</span>
          </button>

          {!deck.isFiltered && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenShareDeck(deck);
              }}
              className="min-h-[48px] px-3 rounded-2xl border flex items-center gap-2.5 text-xs font-semibold text-left cursor-pointer"
              style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
            >
              <Share2 className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-color)' }} />
              <span>Compartilhar Link</span>
            </button>
          )}

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void triggerHaptic('light', mobile.hapticsIntensity);
              setBusyAction('favorite');
              void onToggleFavorite(deck)
                .then(() => {
                  onToast(deck.favorite ? 'Removido dos favoritos' : 'Adicionado aos favoritos');
                  onClose();
                })
                .catch((err) =>
                  onToast(err instanceof Error ? err.message : 'Erro ao atualizar favorito.')
                )
                .finally(() => setBusyAction(null));
            }}
            className="min-h-[48px] px-3 rounded-2xl border flex items-center gap-2.5 text-xs font-semibold text-left cursor-pointer disabled:opacity-50"
            style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
          >
            <Star
              className="w-4 h-4 shrink-0"
              style={{ color: 'var(--star-color)' }}
            />
            <span>{deck.favorite ? 'Desfavoritar' : 'Favoritar'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onRenameDeck(deck);
            }}
            className="min-h-[48px] px-3 rounded-2xl border flex items-center gap-2.5 text-xs font-semibold text-left cursor-pointer"
            style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
          >
            <Edit3 className="w-4 h-4 shrink-0" />
            <span>Renomear</span>
          </button>

          {!deck.isFiltered && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onCreateSubdeck(deck.name);
              }}
              className="min-h-[48px] px-3 rounded-2xl border flex items-center gap-2.5 text-xs font-semibold text-left cursor-pointer"
              style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
            >
              <FolderPlus className="w-4 h-4 shrink-0" />
              <span>Novo Sub-baralho</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenIconPicker(deck);
            }}
            className="min-h-[48px] px-3 rounded-2xl border flex items-center gap-2.5 text-xs font-semibold text-left cursor-pointer"
            style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
          >
            <Smile className="w-4 h-4 shrink-0" />
            <span>Ícone / Emoji</span>
          </button>

          {(counts.buriedCount || 0) > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => {
                setBusyAction('unbury');
                void onUnburyDeck(deck.id)
                  .then(() => {
                    onToast(`${counts.buriedCount} cartões desenterrados`);
                    onClose();
                  })
                  .catch((err) =>
                    onToast(err instanceof Error ? err.message : 'Erro ao desenterrar cartões.')
                  )
                  .finally(() => setBusyAction(null));
              }}
              className="min-h-[48px] px-3 rounded-2xl border flex items-center gap-2.5 text-xs font-semibold text-left cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>Desenterrar ({counts.buriedCount})</span>
            </button>
          )}

          {isAuthenticated && !deck.isFiltered && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => {
                setBusyAction('export');
                void downloadApkgExportApi(deck.id)
                  .then(() => {
                    onToast('Exportação .apkg iniciada!');
                    onClose();
                  })
                  .catch((err) =>
                    onToast(err instanceof Error ? err.message : 'Erro ao exportar .apkg.')
                  )
                  .finally(() => setBusyAction(null));
              }}
              className="min-h-[48px] px-3 rounded-2xl border flex items-center gap-2.5 text-xs font-semibold text-left cursor-pointer disabled:opacity-50"
              style={{ background: 'var(--surface-glass)', borderColor: 'var(--border-glass)' }}
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Exportar .apkg</span>
            </button>
          )}
        </div>

        {/* Delete Deck */}
        <button
          type="button"
          onClick={() => {
            onClose();
            onDeleteDeck(deck);
          }}
          className="w-full min-h-[46px] rounded-2xl border border-red-500/30 bg-red-500/10 text-red-400 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
        >
          <Trash2 className="w-4 h-4" />
          <span>Excluir Baralho</span>
        </button>
      </div>
    </div>
  );
};
