import React, { useCallback, useEffect, useState } from 'react';
import { Bug, CheckCircle2, Clock, Send, ShieldAlert, Trash2, X } from 'lucide-react';
import type { BugReportItem } from '@kortex/shared';
import {
  deleteBugReportApi,
  getAuthToken,
  listBugReportsApi,
  submitBugReportApi,
  updateBugReportStatusApi,
} from '../lib/apiClient.js';

interface BugReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

const CATEGORIES = [
  { id: 'bug', label: 'Bug / Erro na Interface' },
  { id: 'audio', label: 'Áudio / Mídia' },
  { id: 'sync', label: 'Sincronização / AnkiWeb' },
  { id: 'apkg', label: 'Importação / Exportação .apkg' },
  { id: 'other', label: 'Sugestão / Outro' },
];

export const BugReportModal: React.FC<BugReportModalProps> = ({ isOpen, onClose, onToast }) => {
  const [tab, setTab] = useState<'submit' | 'inbox'>('submit');
  const [category, setCategory] = useState('bug');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reports, setReports] = useState<BugReportItem[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loadingReports, setLoadingReports] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved'>('all');

  const isAuth = Boolean(getAuthToken());

  const loadReports = useCallback(async () => {
    if (!getAuthToken()) return;
    setLoadingReports(true);
    try {
      const res = await listBugReportsApi();
      setIsAdmin(res.isAdmin);
      setReports(res.reports);
    } catch {
      // Ignore transient load error
    } finally {
      setLoadingReports(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && isAuth) {
      void loadReports();
    }
  }, [isOpen, isAuth, loadReports]);

  if (!isOpen) return null;

  const openCount = reports.filter((r) => r.status === 'open').length;
  const visibleReports = reports.filter((r) =>
    statusFilter === 'all' ? true : r.status === statusFilter
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      setError('Preencha o título e a descrição do erro.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await submitBugReportApi({
        category,
        title: title.trim(),
        description: description.trim(),
        pageUrl: typeof window !== 'undefined' ? window.location.href : '',
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      });
      setTitle('');
      setDescription('');
      onToast?.('Relato enviado para o servidor!');
      await loadReports();
      setTab('inbox');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao enviar relato.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="oni-modal-card w-full max-w-2xl p-5 sm:p-6 space-y-4 max-h-[88vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ background: 'var(--highlight-bg)', color: 'var(--accent-color)' }}
            >
              <Bug className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">Central de Erros</h2>
              <p className="text-[11px] opacity-70">
                {isAdmin
                  ? 'Modo Administrador: visualizando todos os relatos enviados ao servidor'
                  : 'Envie problemas ou bugs diretamente para o administrador'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('submit')}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
              tab === 'submit' ? 'onigiri-btn-primary' : 'border hover:bg-[var(--highlight-bg)]'
            }`}
            style={tab === 'submit' ? undefined : { borderColor: 'var(--border)' }}
          >
            Enviar Relato
          </button>
          <button
            type="button"
            onClick={() => setTab('inbox')}
            className={`px-4 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              tab === 'inbox' ? 'onigiri-btn-primary' : 'border hover:bg-[var(--highlight-bg)]'
            }`}
            style={tab === 'inbox' ? undefined : { borderColor: 'var(--border)' }}
          >
            {isAdmin && <ShieldAlert className="w-3.5 h-3.5" />}
            <span>{isAdmin ? 'Painel de Erros (Admin)' : 'Meus Relatos'}</span>
            {openCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-red-500/20 text-red-300">
                {openCount}
              </span>
            )}
          </button>
        </div>

        {!isAuth ? (
          <div className="p-6 rounded-2xl border text-center text-xs opacity-80" style={{ borderColor: 'var(--border)' }}>
            Faça login na sua conta para enviar ou acompanhar relatos de erro no servidor.
          </div>
        ) : tab === 'submit' ? (
          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs overflow-y-auto pr-1">
            <div>
              <label className="oni-eyebrow block mb-1.5">CATEGORIA</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="oni-input w-full px-3 py-2"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="oni-eyebrow block mb-1.5">TÍTULO DO PROBLEMA</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Áudio não reproduz no card X / erro ao abrir baralho"
                className="oni-input w-full px-3 py-2"
              />
            </div>

            <div>
              <label className="oni-eyebrow block mb-1.5">DESCRIÇÃO DETALHADA</label>
              <textarea
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explique o que você clicou e o que aconteceu..."
                className="oni-input w-full px-3 py-2 resize-none"
              />
            </div>

            <div
              className="p-2.5 rounded-xl text-[11px] opacity-75 space-y-0.5"
              style={{ background: 'var(--surface-input)' }}
            >
              <div className="font-semibold">Diagnóstico anexado automaticamente:</div>
              <div className="truncate">URL: {typeof window !== 'undefined' ? window.location.href : ''}</div>
              <div className="truncate">Navegador: {typeof navigator !== 'undefined' ? navigator.userAgent : ''}</div>
            </div>

            {error && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-400">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border cursor-pointer"
                style={{ borderColor: 'var(--border)' }}
              >
                Fechar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="onigiri-btn-primary px-5 py-2 rounded-xl inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? 'Enviando...' : 'Enviar para o Servidor'}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col gap-3 text-xs">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5">
                {(['all', 'open', 'resolved'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setStatusFilter(f)}
                    className={`px-3 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
                      statusFilter === f
                        ? 'onigiri-btn-primary'
                        : 'border hover:bg-[var(--highlight-bg)]'
                    }`}
                    style={statusFilter === f ? undefined : { borderColor: 'var(--border)' }}
                  >
                    {f === 'all' ? 'Todos' : f === 'open' ? 'Abertos' : 'Resolvidos'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void loadReports()}
                className="px-3 py-1 rounded-full text-[11px] border hover:bg-[var(--highlight-bg)] cursor-pointer"
                style={{ borderColor: 'var(--border)' }}
              >
                Atualizar
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {loadingReports ? (
                <div className="py-8 text-center opacity-70">Carregando relatos...</div>
              ) : visibleReports.length === 0 ? (
                <div
                  className="py-8 text-center rounded-2xl border opacity-70"
                  style={{ borderColor: 'var(--border)' }}
                >
                  Nenhum relato encontrado neste filtro.
                </div>
              ) : (
                visibleReports.map((rep) => (
                  <div
                    key={rep.id}
                    className="p-3.5 rounded-2xl border space-y-2"
                    style={{
                      background: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-bold text-[13px] break-words">{rep.title}</div>
                        <div className="text-[11px] opacity-70 flex flex-wrap items-center gap-2">
                          <span>Por: <b>{rep.username}</b></span>
                          <span>·</span>
                          <span>{new Date(rep.createdAt).toLocaleString('pt-BR')}</span>
                          <span className="px-2 py-0.5 rounded-full bg-white/10 uppercase text-[10px]">
                            {rep.category}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold shrink-0 ${
                          rep.status === 'resolved'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {rep.status === 'resolved' ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" /> Resolvido
                          </>
                        ) : (
                          <>
                            <Clock className="w-3 h-3" /> Aberto
                          </>
                        )}
                      </span>
                    </div>

                    <p className="text-xs opacity-90 whitespace-pre-wrap leading-relaxed">
                      {rep.description}
                    </p>

                    {(rep.pageUrl || rep.userAgent) && (
                      <div className="text-[10px] opacity-55 space-y-0.5 truncate">
                        {rep.pageUrl && <div>URL: {rep.pageUrl}</div>}
                        {rep.userAgent && <div>UA: {rep.userAgent}</div>}
                      </div>
                    )}

                    {isAdmin && (
                      <div
                        className="pt-2 border-t flex flex-wrap justify-end gap-2"
                        style={{ borderColor: 'var(--surface-divider)' }}
                      >
                        <button
                          type="button"
                          onClick={async () => {
                            const nextStatus = rep.status === 'open' ? 'resolved' : 'open';
                            await updateBugReportStatusApi(rep.id, nextStatus);
                            await loadReports();
                          }}
                          className="px-3 py-1 rounded-lg border hover:bg-[var(--highlight-bg)] text-[11px] font-medium cursor-pointer"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          {rep.status === 'open' ? 'Marcar como Resolvido' : 'Reabrir'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteBugReportApi(rep.id);
                            await loadReports();
                          }}
                          className="px-3 py-1 rounded-lg border border-red-500/40 text-red-400 hover:bg-red-500/15 inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Excluir</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
