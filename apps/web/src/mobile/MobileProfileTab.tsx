import type React from 'react';
import {
  ChevronRight,
  Download,
  LogOut,
  Moon,
  Palette,
  RefreshCw,
  Sliders,
  Sun,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  createDefaultMobileSettings,
  KORTEX_THEMES,
  OFFICIAL_KORTEX_THEME_ORDER,
  type Note,
  type ThemeMode,
  type UserSettings,
} from '@kortex/shared';
import { resolveMediaUrl } from '../lib/apiClient.js';
import { getAppPlatform, triggerHaptic } from '../lib/nativeBridge.js';
import { MobileSettingsView } from '../components/MobileSettingsView.js';

interface MobileProfileTabProps {
  settings: UserSettings;
  notes: Note[];
  isDark: boolean;
  isAuthenticated: boolean;
  username: string;
  isSyncing: boolean;
  dirtyCount: number;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
  onTriggerSync: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
  onOpenFullSettings: () => void;
  onOpenSocial: () => void;
  onOpenDownloads: () => void;
  onSwitchToDesktopLayout: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const MobileProfileTab: React.FC<MobileProfileTabProps> = ({
  settings,
  notes,
  isDark,
  isAuthenticated,
  username,
  isSyncing,
  dirtyCount,
  onUpdateSettings,
  onTriggerSync,
  onOpenAuth,
  onLogout,
  onOpenFullSettings,
  onOpenSocial,
  onOpenDownloads,
  onSwitchToDesktopLayout,
  onToast,
}) => {
  const hapticsIntensity =
    settings.mobileSettings?.hapticsIntensity ?? createDefaultMobileSettings().hapticsIntensity;
  const avatarSrc = resolveMediaUrl(settings.profile?.avatarUrl || '/assets/kortex/avatar.svg');
  const displayName = username || settings.userName || 'Estudante';
  const platform = getAppPlatform();

  return (
    <div className="px-4 pt-2 pb-6 space-y-4">
      <header className="kortex-mobile-safe-top">
        <h1 className="text-xl font-extrabold tracking-tight">Perfil & Ajustes</h1>
      </header>

      {/* Account & Sync Card */}
      <section
        className="p-4 rounded-[24px] border space-y-3.5"
        style={{
          background: 'var(--surface-glass)',
          borderColor: 'var(--border-glass)',
        }}
      >
        <div className="flex items-center gap-3">
          <img
            src={avatarSrc}
            alt={displayName}
            className="w-12 h-12 rounded-2xl object-cover border shrink-0"
            style={{ borderColor: 'var(--border-glass)' }}
          />
          <div className="min-w-0 flex-1">
            <div className="text-base font-bold truncate">{displayName}</div>
            <div className="text-xs flex items-center gap-1.5" style={{ color: 'var(--fg-subtle)' }}>
              <UserCheck className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-color)' }} />
              <span className="truncate">
                {isAuthenticated
                  ? `@${username} · anki.orizn.digital`
                  : 'Modo Offline Local (sem conta conectada)'}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              if (isAuthenticated) onTriggerSync();
              else onOpenAuth();
            }}
            className="min-h-[44px] px-3 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            style={{ background: 'var(--accent-color)', color: 'var(--accent-fg)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>
              {isAuthenticated
                ? isSyncing
                  ? 'Sincronizando...'
                  : dirtyCount > 0
                    ? `Sincronizar (${dirtyCount})`
                    : 'Sincronizar'
                : 'Conectar Conta'}
            </span>
          </button>

          {isAuthenticated ? (
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[44px] px-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              style={{
                background: 'var(--surface-subtle)',
                borderColor: 'var(--border-glass)',
              }}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[44px] px-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              style={{
                background: 'var(--surface-subtle)',
                borderColor: 'var(--border-glass)',
              }}
            >
              <span>Entrar / Criar</span>
            </button>
          )}
        </div>
      </section>

      {/* Theme Mode & Quick 31-Theme Swatch Strip */}
      <section
        className="p-4 rounded-[22px] border space-y-3"
        style={{
          background: 'var(--surface-glass)',
          borderColor: 'var(--border-glass)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider opacity-75">
            <Palette className="w-3.5 h-3.5" style={{ color: 'var(--accent-color)' }} />
            <span>Aparência ({settings.themeName})</span>
          </div>
          <div
            className="flex items-center rounded-xl p-0.5 border"
            style={{
              background: 'var(--surface-subtle)',
              borderColor: 'var(--border-glass)',
            }}
          >
            {(
              [
                { mode: 'light', icon: <Sun className="w-3.5 h-3.5" />, label: 'Claro' },
                { mode: 'dark', icon: <Moon className="w-3.5 h-3.5" />, label: 'Escuro' },
                { mode: 'system', icon: null, label: 'Auto' },
              ] as Array<{ mode: ThemeMode; icon: React.ReactNode; label: string }>
            ).map((opt) => {
              const active = settings.themeMode === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => {
                    void triggerHaptic('light', hapticsIntensity);
                    void onUpdateSettings({ ...settings, themeMode: opt.mode });
                  }}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  style={
                    active
                      ? { background: 'var(--accent-color)', color: 'var(--accent-fg)' }
                      : { color: 'var(--fg-subtle)' }
                  }
                >
                  {opt.icon}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto kortex-no-scrollbar pb-1">
          {OFFICIAL_KORTEX_THEME_ORDER.map((themeName) => {
            const def = KORTEX_THEMES[themeName];
            if (!def) return null;
            const tokens = isDark ? def.dark : def.light;
            const active = settings.themeName === themeName;
            return (
              <button
                key={themeName}
                type="button"
                onClick={() => {
                  void triggerHaptic('light', hapticsIntensity);
                  void onUpdateSettings({ ...settings, themeName });
                }}
                className="shrink-0 px-2.5 py-2 rounded-2xl border flex items-center gap-2 cursor-pointer"
                style={{
                  background: active
                    ? 'color-mix(in srgb, var(--accent-color) 16%, var(--surface-subtle))'
                    : 'var(--surface-subtle)',
                  borderColor: active ? 'var(--accent-color)' : 'var(--border-glass)',
                }}
              >
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center border border-white/20 shrink-0"
                  style={{ background: tokens['--bg'] }}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ background: tokens['--accent-color'] }}
                  />
                </span>
                <span className="text-[11px] font-semibold whitespace-nowrap">{themeName}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Embedded Mobile Preferences */}
      <MobileSettingsView
        compactDrawer={true}
        settings={settings}
        notes={notes}
        onSave={(next) => void onUpdateSettings(next)}
        onToast={onToast}
      />

      {/* Quick Action Links */}
      <section
        className="rounded-[22px] border divide-y overflow-hidden"
        style={{
          background: 'var(--surface-glass)',
          borderColor: 'var(--border-glass)',
        }}
      >
        <button
          type="button"
          onClick={onOpenFullSettings}
          className="w-full px-4 py-3.5 flex items-center justify-between text-xs font-semibold text-left cursor-pointer"
          style={{ borderColor: 'var(--surface-divider)' }}
        >
          <span className="flex items-center gap-2.5">
            <Sliders className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
            <span>Configurações Avançadas do Estúdio</span>
          </span>
          <ChevronRight className="w-4 h-4 opacity-50" />
        </button>

        <button
          type="button"
          onClick={onOpenSocial}
          className="w-full px-4 py-3.5 flex items-center justify-between text-xs font-semibold text-left cursor-pointer"
          style={{ borderColor: 'var(--surface-divider)' }}
        >
          <span className="flex items-center gap-2.5">
            <Users className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
            <span>Perfil Social & Amigos</span>
          </span>
          <ChevronRight className="w-4 h-4 opacity-50" />
        </button>

        <button
          type="button"
          onClick={() => void onSwitchToDesktopLayout()}
          className="w-full px-4 py-3.5 flex items-center justify-between text-xs font-semibold text-left cursor-pointer"
          style={{ borderColor: 'var(--surface-divider)' }}
        >
          <span>Alternar para Layout Desktop Completo</span>
          <ChevronRight className="w-4 h-4 opacity-50" />
        </button>

        {platform === 'web' && (
          <button
            type="button"
            onClick={onOpenDownloads}
            className="w-full px-4 py-3.5 flex items-center justify-between text-xs font-semibold text-left cursor-pointer"
            style={{ borderColor: 'var(--surface-divider)' }}
          >
            <span className="flex items-center gap-2.5">
              <Download className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
              <span>Baixar App Android (.apk) & Desktop</span>
            </span>
            <ChevronRight className="w-4 h-4 opacity-50" />
          </button>
        )}
      </section>
    </div>
  );
};
