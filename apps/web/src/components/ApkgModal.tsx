import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  FileArchive,
  FileSpreadsheet,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { ApkgImportResult, Deck, Notetype } from '@kortex/shared';
import {
  checkServerDbApi,
  checkServerMediaApi,
  cleanServerMediaApi,
  downloadApkgExportApi,
  getAuthToken,
  uploadApkgChunkedApi,
} from '../lib/apiClient.js';
import {
  cleanupEmptyCardsLocal,
  exportDeckNotesToCsvString,
  importCsvNotesLocal,
} from '../lib/offlineStore.js';

interface ApkgModalProps {
  isOpen: boolean;
  onClose: () => void;
  decks: Deck[];
  notetypes: Notetype[];
  onBeforeImport?: () => Promise<void>;
  onImportComplete: () => Promise<void>;
  onRequireAuth: () => void;
  pendingDesktopFile?: File | null;
  onClearPendingDesktopFile?: () => void;
}

function parseDelimitedText(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || (ch === '\r' && next === '\n')) {
      if (ch === '\r') i++;
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((c) => c.trim().length > 0)) rows.push(row);
  }
  return rows;
}

export const ApkgModal: React.FC<ApkgModalProps> = ({
  isOpen,
  onClose,
  decks,
  notetypes,
  onBeforeImport,
  onImportComplete,
  onRequireAuth,
  pendingDesktopFile,
  onClearPendingDesktopFile,
}) => {
  const [tab, setTab] = useState<'apkg' | 'csv' | 'maintenance'>('apkg');
  const [preserveScheduling, setPreserveScheduling] = useState(true);
  const [deckPrefix, setDeckPrefix] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressPhase, setProgressPhase] = useState('');
  const [result, setResult] = useState<ApkgImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportDeckId, setExportDeckId] = useState<string>('');
  const [exportingFormat, setExportingFormat] = useState<'apkg' | 'colpkg' | null>(null);

  const handleExportDownload = async (deckId: string | undefined, format: 'apkg' | 'colpkg') => {
    if (exportingFormat) return;
    setExportingFormat(format);
    setError(null);
    try {
      await downloadApkgExportApi(deckId, format);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao exportar pacote.');
    } finally {
      setExportingFormat(null);
    }
  };

  // CSV state
  const [csvRaw, setCsvRaw] = useState('');
  const [csvDelimiter, setCsvDelimiter] = useState<string>('\t');
  const [csvDeckId, setCsvDeckId] = useState<string>(decks[0]?.id || 'deck-welcome');
  const [csvNotetypeId, setCsvNotetypeId] = useState<string>(notetypes[0]?.id || 'nt-basic');
  const [csvStatus, setCsvStatus] = useState<string | null>(null);

  // Maintenance state
  const [mediaReport, setMediaReport] = useState<{
    totalStored: number;
    unusedFiles: string[];
    missingFiles: string[];
  } | null>(null);
  const [maintMsg, setMaintMsg] = useState<string | null>(null);

  const parsedCsvRows = useMemo(
    () => (csvRaw.trim() ? parseDelimitedText(csvRaw, csvDelimiter) : []),
    [csvRaw, csvDelimiter]
  );

  useEffect(() => {
    if (!isOpen || !pendingDesktopFile) return;
    const f = pendingDesktopFile;
    onClearPendingDesktopFile?.();
    void handleFileSelect(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, pendingDesktopFile]);

  if (!isOpen) return null;

  const isAuth = Boolean(getAuthToken());
  const selectedNt = notetypes.find((n) => n.id === csvNotetypeId) || notetypes[0];

  const handleFileSelect = async (file: File) => {
    if (!isAuth) {
      onRequireAuth();
      return;
    }
    setUploading(true);
    setError(null);
    setResult(null);
    try {
      if (onBeforeImport) {
        setProgressPct(1);
        setProgressPhase('Sincronizando alterações pendentes antes de importar...');
        await onBeforeImport();
      }
      const importRes = await uploadApkgChunkedApi(file, {
        preserveScheduling,
        deckPrefix: deckPrefix.trim() || undefined,
        onProgress: (pct, phase) => {
          setProgressPct(pct);
          setProgressPhase(phase);
        },
      });
      setProgressPct(99);
      setProgressPhase('Sincronizando baralhos importados no navegador...');
      await onImportComplete();
      setProgressPct(100);
      setResult(importRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar arquivo .apkg');
    } finally {
      setUploading(false);
    }
  };

  const handleCsvFileLoad = async (file: File) => {
    const text = await file.text();
    setCsvRaw(text);
    const firstLine = text.split(/\r?\n/)[0] || '';
    if (firstLine.includes('\t')) setCsvDelimiter('\t');
    else if (firstLine.includes(';')) setCsvDelimiter(';');
    else setCsvDelimiter(',');
  };

  const handleImportCsv = async () => {
    if (!selectedNt || parsedCsvRows.length === 0) return;
    const fieldCount = selectedNt.fields.length;
    const mapped = parsedCsvRows.map((cols) => ({
      fields: Array.from({ length: fieldCount }, (_, i) => cols[i] ?? ''),
      tags: (cols[fieldCount] || '').trim().split(/\s+/).filter(Boolean),
    }));
    const res = await importCsvNotesLocal({
      deckId: csvDeckId || decks[0]?.id || 'deck-welcome',
      notetypeId: selectedNt.id,
      rows: mapped,
    });
    setCsvStatus(`✅ ${res.importedNotes} notas importadas com sucesso via CSV/TSV!`);
    setCsvRaw('');
    await onImportComplete();
  };

  const handleDownloadCsv = async () => {
    const content = await exportDeckNotesToCsvString(exportDeckId || undefined, '\t');
    const blob = new Blob([content], { type: 'text/tab-separated-values;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kortex-notas-${Date.now()}.tsv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
      <div className="oni-modal-card w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5 text-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileArchive className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
            <h2 className="text-base sm:text-lg font-bold">
              Central de Importação, Exportação & Manutenção
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          className="flex p-1 rounded-xl font-semibold"
          style={{ background: 'var(--surface-input)' }}
        >
          {[
            { id: 'apkg', label: 'Pacotes .apkg / .colpkg', icon: <FileArchive className="w-3.5 h-3.5" /> },
            { id: 'csv', label: 'Planilhas CSV / TSV', icon: <FileSpreadsheet className="w-3.5 h-3.5" /> },
            { id: 'maintenance', label: 'Mídia & Banco SQLite', icon: <Database className="w-3.5 h-3.5" /> },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className="flex-1 py-2 px-2 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
              style={{
                background: tab === t.id ? 'var(--accent-color)' : 'transparent',
                color: tab === t.id ? 'var(--accent-fg)' : 'var(--fg)',
              }}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {tab === 'apkg' && (
          <>
            {!isAuth && (
              <div className="p-3.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 space-y-2">
                <p>
                  Conecte-se à sua conta do Homelab para importar e sincronizar pacotes{' '}
                  <code>.apkg</code> e <code>.colpkg</code>.
                </p>
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="onigiri-btn-primary px-3.5 py-1.5 rounded-xl cursor-pointer"
                >
                  Entrar na Conta Agora
                </button>
              </div>
            )}

            <div className="space-y-3">
              <div className="oni-eyebrow">IMPORTAR BARALHO (.APKG) OU COLEÇÃO (.COLPKG)</div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preserveScheduling}
                  onChange={(e) => setPreserveScheduling(e.target.checked)}
                />
                <span>Preservar histórico de revisões e converter automaticamente para FSRS</span>
              </label>

              <div>
                <label className="block font-semibold opacity-75 mb-1">
                  Agrupar dentro de um baralho pai (opcional)
                </label>
                <input
                  type="text"
                  value={deckPrefix}
                  onChange={(e) => setDeckPrefix(e.target.value)}
                  placeholder="ex: Idiomas::Japonês"
                  className="oni-input w-full px-3 py-2"
                />
              </div>

              <label
                className="flex flex-col items-center justify-center gap-2 p-6 rounded-2xl border-2 border-dashed hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer text-center"
                style={{ borderColor: 'var(--accent-color)' }}
              >
                <Upload className="w-7 h-7" style={{ color: 'var(--accent-color)' }} />
                <span className="text-sm font-semibold">
                  {uploading ? 'Importando pacote...' : 'Selecionar arquivo .apkg ou .colpkg'}
                </span>
                <span className="text-[11px] opacity-65">
                  Suporta formatos legados (anki2/21) e modernos (anki21b / zstd) em blocos de 20 MB
                </span>
                <input
                  type="file"
                  accept=".apkg,.colpkg,application/zip,application/octet-stream"
                  disabled={uploading}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFileSelect(file);
                  }}
                />
              </label>

              {uploading && (
                <div className="space-y-1.5">
                  <div className="flex justify-between">
                    <span>{progressPhase}</span>
                    <span className="font-bold">{progressPct}%</span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--surface-input)' }}>
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{ width: `${progressPct}%`, background: 'var(--accent-color)' }}
                    />
                  </div>
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-400">
                  {error}
                </div>
              )}

              {result && (
                <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 space-y-1">
                  <div className="font-bold flex items-center gap-1.5 text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Pacote ({result.packageVersion}) importado com sucesso!</span>
                  </div>
                  <div>
                    • <b>{result.importedDecks}</b> baralhos · <b>{result.importedNotes}</b> notas ·{' '}
                    <b>{result.importedCards}</b> cartões · <b>{result.importedMedia}</b> mídias
                  </div>
                </div>
              )}
            </div>

            {isAuth && (
              <div className="pt-4 border-t space-y-3" style={{ borderColor: 'var(--surface-divider)' }}>
                <div className="oni-eyebrow">EXPORTAR PACOTE (.APKG OU BACKUP .COLPKG)</div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={exportDeckId}
                    onChange={(e) => setExportDeckId(e.target.value)}
                    className="oni-input flex-1 px-3 py-2"
                  >
                    <option value="">Toda a Coleção</option>
                    {decks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={exportingFormat !== null}
                    onClick={() => void handleExportDownload(exportDeckId || undefined, 'apkg')}
                    className="onigiri-btn-primary px-4 py-2 rounded-xl inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{exportingFormat === 'apkg' ? 'Exportando...' : 'Exportar .apkg'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={exportingFormat !== null}
                    onClick={() => void handleExportDownload(undefined, 'colpkg')}
                    className="px-3.5 py-2 rounded-xl border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{exportingFormat === 'colpkg' ? 'Exportando...' : 'Backup .colpkg'}</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'csv' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold mb-1">Baralho Destino</label>
                <select
                  value={csvDeckId}
                  onChange={(e) => setCsvDeckId(e.target.value)}
                  className="oni-input w-full px-2.5 py-2"
                >
                  {decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Modelo de Nota</label>
                <select
                  value={csvNotetypeId}
                  onChange={(e) => setCsvNotetypeId(e.target.value)}
                  className="oni-input w-full px-2.5 py-2"
                >
                  {notetypes
                    .filter((nt) => nt.kind !== 'image_occlusion')
                    .map((nt) => (
                      <option key={nt.id} value={nt.id}>
                        {nt.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Delimitador</label>
                <select
                  value={csvDelimiter}
                  onChange={(e) => setCsvDelimiter(e.target.value)}
                  className="oni-input w-full px-2.5 py-2"
                >
                  <option value={'\t'}>Tabulação (TSV)</option>
                  <option value=",">Vírgula (,)</option>
                  <option value=";">Ponto e Vírgula (;)</option>
                  <option value="|">Pipe (|)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <label className="px-3 py-1.5 rounded-xl border hover:bg-[var(--highlight-bg)] cursor-pointer inline-flex items-center gap-1.5" style={{ borderColor: 'var(--border)' }}>
                <Upload className="w-3.5 h-3.5" />
                <span>Carregar arquivo .csv / .tsv / .txt</span>
                <input
                  type="file"
                  accept=".csv,.tsv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleCsvFileLoad(f);
                  }}
                />
              </label>

              <button
                type="button"
                onClick={() => void handleDownloadCsv()}
                className="px-3 py-1.5 rounded-xl border hover:bg-[var(--highlight-bg)] inline-flex items-center gap-1.5 cursor-pointer"
                style={{ borderColor: 'var(--border)' }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar Coleção em TSV</span>
              </button>
            </div>

            <textarea
              rows={5}
              value={csvRaw}
              onChange={(e) => setCsvRaw(e.target.value)}
              placeholder={`Cole aqui suas linhas (${
                selectedNt?.fields.map((f) => f.name).join(' | ') || 'Frente | Verso'
              } | Tags)...`}
              className="oni-input w-full p-3 font-mono text-[11px]"
            />

            {parsedCsvRows.length > 0 && (
              <div className="p-3 rounded-xl space-y-2" style={{ background: 'var(--surface-subtle)' }}>
                <div className="font-bold">
                  Pré-visualização ({parsedCsvRows.length} linhas detectadas):
                </div>
                {parsedCsvRows.slice(0, 3).map((r, i) => (
                  <div key={i} className="truncate opacity-80 font-mono">
                    #{i + 1}: {r.join(' → ')}
                  </div>
                ))}
              </div>
            )}

            {csvStatus && (
              <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                {csvStatus}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={parsedCsvRows.length === 0}
                onClick={() => void handleImportCsv()}
                className="onigiri-btn-primary px-5 py-2 rounded-xl disabled:opacity-40 cursor-pointer"
              >
                Importar {parsedCsvRows.length} Notas
              </button>
            </div>
          </div>
        )}

        {tab === 'maintenance' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={async () => {
                  const removed = await cleanupEmptyCardsLocal();
                  setMaintMsg(`✨ Limpeza concluída: ${removed} cartão(ões) vazio(s) removido(s).`);
                  await onImportComplete();
                }}
                className="onigiri-card p-4 text-left space-y-1 hover:border-[var(--accent-color)] cursor-pointer"
              >
                <Sparkles className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
                <div className="font-bold">Cartões Vazios</div>
                <p className="text-[11px] opacity-70">
                  Remove cartões sem frente gerados por lacunas Cloze apagadas.
                </p>
              </button>

              <button
                type="button"
                onClick={async () => {
                  if (!isAuth) return onRequireAuth();
                  const rep = await checkServerMediaApi();
                  setMediaReport(rep);
                  setMaintMsg(
                    `Mídias verificadas: ${rep.totalStored} salvas, ${rep.unusedFiles.length} sem uso, ${rep.missingFiles.length} ausentes.`
                  );
                }}
                className="onigiri-card p-4 text-left space-y-1 hover:border-[var(--accent-color)] cursor-pointer"
              >
                <FileArchive className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
                <div className="font-bold">Verificar Mídia</div>
                <p className="text-[11px] opacity-70">
                  Encontra áudios/imagens órfãos no servidor Homelab.
                </p>
              </button>

              <button
                type="button"
                onClick={async () => {
                  if (!isAuth) return onRequireAuth();
                  const dbCheck = await checkServerDbApi();
                  setMaintMsg(
                    `Banco SQLite íntegro (${dbCheck.integrityOk ? 'OK' : 'Alerta'}) · ${dbCheck.activeNotes} notas · ${dbCheck.orphanedCardsCleaned} órfãos limpos.`
                  );
                }}
                className="onigiri-card p-4 text-left space-y-1 hover:border-[var(--accent-color)] cursor-pointer"
              >
                <Database className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
                <div className="font-bold">Verificar Banco SQLite</div>
                <p className="text-[11px] opacity-70">
                  Roda PRAGMA integrity_check e limpa referências órfãs.
                </p>
              </button>
            </div>

            {maintMsg && (
              <div className="p-3 rounded-xl bg-sky-500/15 border border-sky-500/40 text-sky-300">
                {maintMsg}
              </div>
            )}

            {mediaReport && mediaReport.unusedFiles.length > 0 && (
              <div className="p-3.5 rounded-xl space-y-2" style={{ background: 'var(--surface-subtle)' }}>
                <div className="font-bold">
                  {mediaReport.unusedFiles.length} arquivo(s) de mídia sem uso encontrado(s):
                </div>
                <div className="max-h-24 overflow-y-auto font-mono text-[11px] opacity-75">
                  {mediaReport.unusedFiles.join(', ')}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await cleanServerMediaApi(mediaReport.unusedFiles);
                    setMaintMsg(`🗑 ${res.removed} mídias órfãs apagadas do servidor.`);
                    setMediaReport(null);
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-red-500/20 text-red-300 font-semibold cursor-pointer"
                >
                  Apagar Mídias Órfãs
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
