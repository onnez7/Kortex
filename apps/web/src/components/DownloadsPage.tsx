import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Globe,
  Laptop,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import type { DownloadArtifactItem } from '@kortex/shared';
import { getDownloadFileUrl, listDownloadsApi } from '../lib/apiClient.js';

interface DownloadsPageProps {
  onBackToApp: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const DownloadsPage: React.FC<DownloadsPageProps> = ({ onBackToApp }) => {
  const [files, setFiles] = useState<DownloadArtifactItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    listDownloadsApi()
      .then((res) => {
        if (!cancelled) setFiles(res.files || []);
      })
      .catch(() => {
        if (!cancelled) setFiles([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const androidFiles = files.filter((f) => f.platform === 'android');
  const desktopFiles = files.filter(
    (f) => f.platform === 'windows' || f.platform === 'macos' || f.platform === 'linux'
  );

  return (
    <div
      className="min-h-[100dvh] w-full px-4 py-8 sm:py-12"
      style={{ background: 'var(--bg, #171822)', color: 'var(--fg, #e6eaf6)' }}
    >
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Navigation */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToApp}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold border flex items-center gap-2 hover:bg-white/5 cursor-pointer"
            style={{ borderColor: 'var(--border, #34384c)' }}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar ao Kortex</span>
          </button>
          <span className="text-xs opacity-65 font-medium">kortex · orizn.digital/downloads</span>
        </div>

        {/* Hero Banner */}
        <div
          className="p-6 sm:p-8 rounded-[26px] border space-y-3 shadow-2xl"
          style={{
            background: 'var(--surface-glass, #1c1f2e)',
            borderColor: 'var(--border-glass, #2c3044)',
          }}
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold"
            style={{
              background: 'color-mix(in srgb, var(--accent-color, #89b4fa) 16%, transparent)',
              color: 'var(--accent-color, #89b4fa)',
            }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Aplicativos Oficiais Kortex</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Estude no Celular e no Computador — 100% Offline & Sincronizado
          </h1>
          <p className="text-sm opacity-75 max-w-2xl leading-relaxed">
            Baixe o aplicativo nativo para revisar seus cartões no ônibus, no avião ou no computador
            com algoritmo FSRS, cartões interativos em 3D, áudio offline e sincronização automática
            com sua conta da <b>Orizn Academy</b>.
          </p>
        </div>

        {/* Main Platform Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* ANDROID APK CARD */}
          <div
            className="p-6 rounded-[24px] border flex flex-col gap-4 shadow-xl"
            style={{
              background: 'var(--surface-glass, #1c1f2e)',
              borderColor: 'var(--border-glass, #2c3044)',
            }}
          >
            <div className="flex items-center gap-3">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
                style={{
                  background: 'rgba(34, 197, 94, 0.16)',
                  color: '#4ade80',
                }}
              >
                <Smartphone className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold">Android (APK Nativo)</h2>
                <p className="text-xs opacity-70">Revisor Mobile 3D, gestos, vibração e áudio offline</p>
              </div>
            </div>

            {loading ? (
              <div className="py-4 text-xs opacity-65">Verificando versões disponíveis...</div>
            ) : androidFiles.length > 0 ? (
              <div className="space-y-2.5">
                {androidFiles.map((file) => (
                  <a
                    key={file.filename}
                    href={getDownloadFileUrl(file.downloadUrl)}
                    download={file.filename}
                    className="onigiri-btn-primary w-full py-3.5 px-4 rounded-2xl text-sm flex items-center justify-between gap-3"
                  >
                    <span className="inline-flex items-center gap-2 font-bold">
                      <Download className="w-4 h-4" />
                      <span>Baixar {file.label}</span>
                    </span>
                    <span className="text-xs opacity-85 tabular-nums">
                      {formatBytes(file.sizeBytes)}
                    </span>
                  </a>
                ))}
              </div>
            ) : (
              <div
                className="p-3.5 rounded-xl text-xs opacity-80 border"
                style={{ borderColor: 'var(--border, #34384c)' }}
              >
                O arquivo APK ainda está sendo publicado no servidor. Você já pode instalar pelo
                navegador Chrome em <b>Menu ⋮ → Instalar aplicativo</b>.
              </div>
            )}

            <div className="space-y-1.5 text-xs opacity-80 pt-1">
              <div className="font-semibold opacity-100">Como instalar no Android:</div>
              <ol className="list-decimal pl-4 space-y-1 leading-relaxed">
                <li>Toque no botão acima para baixar o arquivo <code>.apk</code>.</li>
                <li>Abra o arquivo baixado e permita <b>Instalar apps desconhecidos</b> se solicitado.</li>
                <li>Entre com sua conta da Orizn Academy e ative o cache offline de áudios nas <b>Configurações → Celular</b>.</li>
              </ol>
            </div>
          </div>

          {/* DESKTOP CARD */}
          <div
            className="p-6 rounded-[24px] border flex flex-col gap-4 shadow-xl"
            style={{
              background: 'var(--surface-glass, #1c1f2e)',
              borderColor: 'var(--border-glass, #2c3044)',
            }}
          >
            <div className="flex items-center gap-3">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
                style={{
                  background: 'rgba(137, 180, 250, 0.16)',
                  color: '#89b4fa',
                }}
              >
                <Laptop className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold">Computador (Windows, macOS & Linux)</h2>
                <p className="text-xs opacity-70">App desktop Electron com bandeja do sistema, atalho global e modo 100% offline</p>
              </div>
            </div>

            {loading ? (
              <div className="py-4 text-xs opacity-65">Verificando instaladores disponíveis...</div>
            ) : desktopFiles.length > 0 ? (
              <div className="space-y-2.5">
                {desktopFiles.map((file) => (
                  <a
                    key={file.filename}
                    href={getDownloadFileUrl(file.downloadUrl)}
                    download={file.filename}
                    className="onigiri-btn-primary w-full py-3 px-4 rounded-2xl text-sm flex items-center justify-between gap-3"
                  >
                    <span className="inline-flex items-center gap-2 font-bold">
                      <Download className="w-4 h-4" />
                      <span>Baixar {file.label}</span>
                    </span>
                    <span className="text-xs opacity-85 tabular-nums">
                      {formatBytes(file.sizeBytes)}
                    </span>
                  </a>
                ))}
              </div>
            ) : (
              <div
                className="p-4 rounded-xl text-xs space-y-2 border"
                style={{
                  borderColor: 'var(--border, #34384c)',
                  background: 'var(--surface-subtle, rgba(255,255,255,0.03))',
                }}
              >
                <div className="font-semibold">Instalação Instantânea no PC (App Web / PWA):</div>
                <p className="opacity-80 leading-relaxed">
                  No <b>Google Chrome</b> ou <b>Microsoft Edge</b>, clique no ícone de computador
                  com seta na barra de endereço (<b>Instalar Kortex</b>) para usar em janela
                  própria no Windows/Mac com suporte offline imediato.
                </p>
                <p className="opacity-70 leading-relaxed">
                  Instaladores nativos <code>.exe</code> / <code>.dmg</code> / <code>.AppImage</code>{' '}
                  aparecem aqui automaticamente assim que publicados na pasta <code>/data/downloads</code>.
                </p>
              </div>
            )}

            <div className="space-y-1.5 text-xs opacity-80 pt-1">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Sincronização automática em tempo real entre PC e Celular</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Importação direta de baralhos <code>.apkg</code> e links compartilhados</span>
              </div>
            </div>
          </div>
        </div>

        {/* iOS & Web PWA Footer Card */}
        <div
          className="p-5 rounded-[22px] border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
          style={{
            background: 'var(--surface-glass, #1c1f2e)',
            borderColor: 'var(--border-glass, #2c3044)',
          }}
        >
          <div className="flex items-start gap-3">
            <Globe className="w-5 h-5 mt-0.5 shrink-0" style={{ color: 'var(--accent-color, #89b4fa)' }} />
            <div className="space-y-1">
              <div className="text-sm font-bold">iPhone & iPad (iOS)</div>
              <p className="text-xs opacity-75 leading-relaxed">
                Abra <b>anki.orizn.digital</b> no <b>Safari</b>, toque no botão <b>Compartilhar</b>{' '}
                e escolha <b>Adicionar à Tela de Início</b>. O Kortex abre em tela cheia com o
                mesmo Revisor Mobile 3D, botões de avaliação, gestos e áudio offline!
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-emerald-400 shrink-0">
            <ShieldCheck className="w-4 h-4" />
            <span className="font-semibold">Verificado • HTTPS</span>
          </div>
        </div>
      </div>
    </div>
  );
};
