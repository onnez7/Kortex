import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FolderTree,
  Layers,
  Link2,
  Loader2,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Deck, SharedDeckSummary } from '@kortex/shared';
import {
  buildShareDeckUrl,
  createBulkSubdeckSharesApi,
  createDeckShareApi,
  deleteDeckShareApi,
  listMyDeckSharesApi,
  updateDeckShareApi,
} from '../lib/apiClient.js';

interface ShareDeckModalProps {
  open: boolean;
  deck: Deck | null;
  allDecks: Deck[];
  isAuthenticated: boolean;
  onSyncBeforeShare: () => Promise<void>;
  onOpenAuth: () => void;
  onClose: () => void;
}

export const ShareDeckModal: React.FC<ShareDeckModalProps> = ({
  open,
  deck,
  allDecks,
  isAuthenticated,
  onSyncBeforeShare,
  onOpenAuth,
  onClose,
}) => {
  const [tab, setTab] = useState<'create' | 'manage'>('create');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [defaultParentPrefix, setDefaultParentPrefix] = useState('');
  const [includeSubdecks, setIncludeSubdecks] = useState(true);
  const [loading, setLoading] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [shares, setShares] = useState<SharedDeckSummary[]>([]);
  const [activeShare, setActiveShare] = useState<SharedDeckSummary | null>(null);
  const [bulkResults, setBulkResults] = useState<SharedDeckSummary[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const directChildren = useMemo(() => {
    if (!deck) return [];
    const prefix = `${deck.name}::`;
    return allDecks
      .filter(
        (d) =>
          !d.deleted &&
          !d.isFiltered &&
          d.name.startsWith(prefix) &&
          !d.name.slice(prefix.length).includes('::')
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [deck, allDecks]);

  useEffect(() => {
    if (!open || !deck) return;
    const parts = deck.name.split('::');
    setTitle(parts[parts.length - 1] || deck.name);
    setDescription(deck.description || '');
    setDefaultParentPrefix(parts.length > 1 ? parts.slice(0, -1).join('::') : '');
    setIncludeSubdecks(true);
    setBulkResults([]);
    setError(null);
    setTab('create');
  }, [open, deck]);

  const loadMyShares = async () => {
    if (!isAuthenticated) return;
    try {
      const res = await listMyDeckSharesApi();
      setShares(res.shares || []);
      if (deck) {
        const found = (res.shares || []).find((s) => s.deckId === deck.id) || null;
        setActiveShare(found);
      }
    } catch {
      // Non-fatal
    }
  };

  useEffect(() => {
    if (open && isAuthenticated) {
      void loadMyShares();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isAuthenticated, deck?.id]);

  if (!open || !deck) return null;

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleGenerateShare = async () => {
    setError(null);
    setLoading(true);
    try {
      await onSyncBeforeShare();
      const res = await createDeckShareApi({
        deckId: deck.id,
        title: title.trim(),
        description: description.trim(),
        defaultParentPrefix: defaultParentPrefix.trim(),
        includeSubdecks,
      });
      setActiveShare(res.share);
      await loadMyShares();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar link compartilhável.');
    } finally {
      setLoading(false);
    }
  };

  const handleBulkSubdecks = async () => {
    setError(null);
    setBulkLoading(true);
    try {
      await onSyncBeforeShare();
      const res = await createBulkSubdeckSharesApi({
        parentDeckId: deck.id,
        defaultParentPrefix: defaultParentPrefix.trim() || deck.name,
        includeSubdecks: true,
      });
      setBulkResults(res.shares || []);
      await loadMyShares();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar links dos sub-baralhos.');
    } finally {
      setBulkLoading(false);
    }
  };

  const handleCopyAllBulkMarkdown = async () => {
    const lines = bulkResults.map(
      (s) => `- **${s.title}** (${s.cardCount} cartões): ${buildShareDeckUrl(s.code)}`
    );
    await copyText(lines.join('\n'), 'bulk-all');
  };

  const handleTogglePublic = async (share: SharedDeckSummary) => {
    try {
      await updateDeckShareApi(share.code, { isPublic: !share.isPublic });
      await loadMyShares();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao atualizar link.');
    }
  };

  const handleDeleteShare = async (share: SharedDeckSummary) => {
    try {
      await deleteDeckShareApi(share.code);
      if (activeShare?.code === share.code) setActiveShare(null);
      await loadMyShares();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao remover link.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="oni-modal-card w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div
          className="px-5 py-4 border-b flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-color)', color: 'var(--accent-fg)' }}
            >
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold truncate">Compartilhar Baralho por Link</h2>
              <p className="text-xs truncate" style={{ color: 'var(--fg-subtle)' }}>
                {deck.name}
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

        <div
          className="px-5 pt-3 pb-2 border-b flex items-center gap-2"
          style={{ borderColor: 'var(--border)' }}
        >
          <button
            type="button"
            onClick={() => setTab('create')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
              tab === 'create'
                ? 'bg-[var(--accent-color)] text-[var(--accent-fg)]'
                : 'hover:bg-[var(--highlight-bg)]'
            }`}
          >
            Configurar Link
          </button>
          <button
            type="button"
            onClick={() => setTab('manage')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
              tab === 'manage'
                ? 'bg-[var(--accent-color)] text-[var(--accent-fg)]'
                : 'hover:bg-[var(--highlight-bg)]'
            }`}
          >
            Meus Links ({shares.length})
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {!isAuthenticated && (
            <div
              className="p-4 rounded-xl border text-xs space-y-2"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
            >
              <p className="font-semibold">Conecte sua conta na nuvem para gerar links.</p>
              <p style={{ color: 'var(--fg-subtle)' }}>
                Seus alunos importam o baralho diretamente do servidor. Faça login para publicar links compartilháveis.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="onigiri-btn-primary px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Entrar / Sincronizar
              </button>
            </div>
          )}

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl text-xs font-medium bg-red-500/10 text-red-400 border border-red-500/20">
              {error}
            </div>
          )}

          {tab === 'create' && isAuthenticated && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider mb-1 opacity-70">
                    Título público da aula/baralho
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex: Aula 01 — Verbo To Be"
                    className="oni-input w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider mb-1 opacity-70">
                    Pasta padrão na conta do aluno
                  </label>
                  <input
                    type="text"
                    value={defaultParentPrefix}
                    onChange={(e) => setDefaultParentPrefix(e.target.value)}
                    placeholder="Ex: Curso Mairo Vergara (opcional)"
                    className="oni-input w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider mb-1 opacity-70">
                  Descrição para os alunos (opcional)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Explique o que o aluno vai praticar neste baralho..."
                  className="oni-input w-full px-3 py-2 text-xs resize-none"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeSubdecks}
                  onChange={(e) => setIncludeSubdecks(e.target.checked)}
                  className="rounded accent-[var(--accent-color)]"
                />
                <span>Incluir todos os sub-baralhos dentro deste baralho</span>
              </label>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleGenerateShare()}
                  className="onigiri-btn-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5" />
                  )}
                  <span>{activeShare ? 'Atualizar e Copiar Link' : 'Gerar Link Compartilhável'}</span>
                </button>

                {directChildren.length > 0 && (
                  <button
                    type="button"
                    disabled={bulkLoading}
                    onClick={() => void handleBulkSubdecks()}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    {bulkLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FolderTree className="w-3.5 h-3.5" />
                    )}
                    <span>Gerar 1 link por aula ({directChildren.length} sub-baralhos)</span>
                  </button>
                )}
              </div>

              {activeShare && (
                <div
                  className="p-4 rounded-xl border space-y-2.5"
                  style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--accent-color)]" />
                      Link ativo pronto para incorporar no curso
                    </span>
                    <span style={{ color: 'var(--fg-subtle)' }}>
                      {activeShare.cardCount} cartões • {activeShare.mediaCount} mídias • {activeShare.installCount} alunos
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={buildShareDeckUrl(activeShare.code)}
                      onFocus={(e) => e.currentTarget.select()}
                      className="oni-input flex-1 px-3 py-2 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => void copyText(buildShareDeckUrl(activeShare.code), 'main')}
                      className="px-3 py-2 rounded-xl text-xs font-semibold border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      {copiedKey === 'main' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {bulkResults.length > 0 && (
                <div
                  className="p-4 rounded-xl border space-y-2.5"
                  style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-[var(--accent-color)]" />
                      Links por aula gerados ({bulkResults.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyAllBulkMarkdown()}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1 cursor-pointer"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      {copiedKey === 'bulk-all' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>Lista copiada</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copiar todos</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                    {bulkResults.map((item) => {
                      const url = buildShareDeckUrl(item.code);
                      return (
                        <div
                          key={item.code}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{item.title}</div>
                            <div className="text-[11px] font-mono truncate opacity-70">{url}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void copyText(url, item.code)}
                            className="px-2 py-1 rounded-md border text-[11px] hover:bg-[var(--highlight-bg)] cursor-pointer shrink-0"
                            style={{ borderColor: 'var(--border)' }}
                          >
                            {copiedKey === item.code ? 'Copiado' : 'Copiar'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'manage' && isAuthenticated && (
            <div className="space-y-2.5">
              {shares.length === 0 ? (
                <p className="text-xs text-center py-8" style={{ color: 'var(--fg-subtle)' }}>
                  Você ainda não criou nenhum link compartilhado.
                </p>
              ) : (
                shares.map((s) => {
                  const url = buildShareDeckUrl(s.code);
                  return (
                    <div
                      key={s.code}
                      className="p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      style={{ borderColor: 'var(--border)', background: 'var(--surface-subtle)' }}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold truncate">{s.title}</span>
                          {!s.isPublic && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400">
                              Pausado
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] truncate opacity-75">
                          {s.deckName} • {s.cardCount} cartões • {s.installCount} adições
                        </div>
                        <div className="text-[11px] font-mono truncate opacity-60">{url}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void copyText(url, `list-${s.code}`)}
                          className="p-2 rounded-lg border hover:bg-[var(--highlight-bg)] cursor-pointer"
                          style={{ borderColor: 'var(--border)' }}
                          title="Copiar link"
                        >
                          {copiedKey === `list-${s.code}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTogglePublic(s)}
                          className="p-2 rounded-lg border hover:bg-[var(--highlight-bg)] cursor-pointer"
                          style={{ borderColor: 'var(--border)' }}
                          title={s.isPublic ? 'Pausar link' : 'Reativar link'}
                        >
                          {s.isPublic ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5 opacity-60" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteShare(s)}
                          className="p-2 rounded-lg border hover:bg-red-500/15 text-red-400 cursor-pointer"
                          style={{ borderColor: 'var(--border)' }}
                          title="Excluir link"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
