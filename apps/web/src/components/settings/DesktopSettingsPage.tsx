import React from 'react';
import { Download, Monitor } from 'lucide-react';
import {
  createDefaultDesktopSettings,
  type DesktopAppSettings,
  type UserSettings,
} from '@kortex/shared';

interface DesktopSettingsPageProps {
  settings: UserSettings;
  onCommit: (next: UserSettings) => void;
}

const DESKTOP_TOGGLES: ReadonlyArray<{
  key:
    | 'minimizeToTray'
    | 'launchAtStartup'
    | 'autoSyncOnLaunch'
    | 'autoSyncOnClose'
    | 'localBackupBeforeSync';
  title: string;
  desc: string;
}> = [
  {
    key: 'minimizeToTray',
    title: 'Minimizar para a Bandeja do Sistema (System Tray)',
    desc: 'Mantém o Kortex pronto em segundo plano ao fechar a janela.',
  },
  {
    key: 'launchAtStartup',
    title: 'Iniciar com o Sistema Operacional',
    desc: 'Abre silenciosamente na bandeja quando você liga o computador.',
  },
  {
    key: 'autoSyncOnLaunch',
    title: 'Sincronizar Automaticamente ao Abrir',
    desc: 'Baixa suas revisões feitas no celular assim que o app desktop inicia.',
  },
  {
    key: 'autoSyncOnClose',
    title: 'Sincronizar ao Fechar o App',
    desc: 'Envia todas as revisões pendentes antes de encerrar o aplicativo.',
  },
  {
    key: 'localBackupBeforeSync',
    title: 'Backup Automático Antes de Sincronização Completa',
    desc: 'Cria ponto de restauração seguro antes de sobrescrever coleções.',
  },
];

export const DesktopSettingsPage: React.FC<DesktopSettingsPageProps> = ({
  settings,
  onCommit,
}) => {
  const desk: DesktopAppSettings = {
    ...createDefaultDesktopSettings(),
    ...(settings.desktopSettings || {}),
  };

  const patchDesk = (p: Partial<DesktopAppSettings>) =>
    onCommit({ ...settings, desktopSettings: { ...desk, ...p } });

  return (
    <div className="space-y-4 pb-10">
      <div
        className="p-5 rounded-[18px] space-y-4"
        style={{
          background: 'var(--osw-surface)',
          border: '1px solid var(--osw-hairline)',
        }}
      >
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-2xl flex items-center justify-center"
              style={{ background: 'var(--osw-accent)', color: 'var(--osw-accent-fg)' }}
            >
              <Monitor className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-sm">
                App para Computador (Windows, macOS &amp; Linux)
              </div>
              <div className="text-[11.5px]" style={{ color: 'var(--osw-fg-muted)' }}>
                Aplicativo desktop Electron (Windows, macOS &amp; Linux) com bandeja do sistema, atalho global, offline total e suporte a arquivos .apkg.
              </div>
            </div>
          </div>
          <a
            href="/downloads"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
            style={{ background: 'var(--osw-accent)', color: 'var(--osw-accent-fg)' }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Central de Downloads</span>
          </a>
        </div>

        <div className="space-y-2.5">
          {DESKTOP_TOGGLES.map((row) => (
            <div
              key={row.key}
              className="p-3.5 rounded-[14px] flex items-center justify-between gap-3"
              style={{ background: 'var(--osw-panel)' }}
            >
              <div>
                <div className="font-semibold text-[13px]">{row.title}</div>
                <div className="text-[11.5px]" style={{ color: 'var(--osw-fg-muted)' }}>
                  {row.desc}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(desk[row.key])}
                aria-label={row.title}
                onClick={() => patchDesk({ [row.key]: !desk[row.key] })}
                className={`osw-sq-switch ${desk[row.key] ? 'is-on' : ''}`}
              />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div className="p-3.5 rounded-[14px] space-y-1.5" style={{ background: 'var(--osw-panel)' }}>
            <label htmlFor="desktop-quick-add-shortcut" className="block text-xs font-semibold">
              Atalho Global (Adicionar Cartão Rápido)
            </label>
            <input
              id="desktop-quick-add-shortcut"
              type="text"
              value={desk.globalQuickAddShortcut}
              onChange={(e) => patchDesk({ globalQuickAddShortcut: e.target.value })}
              className="oni-input w-full px-3 py-2 text-xs font-mono"
              placeholder="Ctrl+Shift+A"
            />
          </div>
          <div className="p-3.5 rounded-[14px] space-y-2" style={{ background: 'var(--osw-panel)' }}>
            <div className="flex items-center justify-between text-xs font-semibold">
              <label htmlFor="desktop-window-zoom">Zoom da Janela Desktop</label>
              <span>{desk.windowZoomPct}%</span>
            </div>
            <input
              id="desktop-window-zoom"
              type="range"
              min={80}
              max={130}
              step={5}
              value={desk.windowZoomPct}
              onChange={(e) => patchDesk({ windowZoomPct: Number(e.target.value) })}
              className="w-full accent-[var(--osw-accent)] cursor-pointer"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
