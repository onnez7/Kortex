import React, { useState } from 'react';
import { LogOut, Moon, RotateCcw, Sun, Type } from 'lucide-react';
import {
  createDefaultUserSettings,
  type ProfileSettings,
  type ThemeTokens,
  type UserSettings,
} from '@kortex/shared';
import { resolveMediaUrl } from '../../lib/apiClient.js';
import { OswSegmented, OswSlider } from './OswControls.js';

export type ProfileSubTab = 'picture' | 'sidebar' | 'level' | 'typography';
export type GamesSubTab = 'select' | 'notifications' | 'level' | 'typography';

type DrawerSectionId =
  | 'active_cards'
  | 'today_stats'
  | 'weekly_chart'
  | 'nook_level'
  | 'hexagon_land'
  | 'onigimon_hp';

const DRAWER_SECTION_TOGGLES: Array<{ id: DrawerSectionId; label: string }> = [
  { id: 'active_cards', label: 'Cartões ativos' },
  { id: 'today_stats', label: 'Estatísticas de estudo de hoje' },
  { id: 'weekly_chart', label: 'Gráfico de Estudo Semanal' },
  { id: 'nook_level', label: 'Progresso do Nook Level' },
  { id: 'hexagon_land', label: 'Contagem de Terrenos Hexagonais' },
  { id: 'onigimon_hp', label: 'HP do Onigimon' },
];

function extractCleanFilename(url: string, fallback: string): string {
  if (!url) return fallback;
  if (url.startsWith('data:')) return fallback;
  const noQuery = url.split('?')[0] || url;
  const raw = decodeURIComponent(noQuery.split('/').pop() || fallback);
  return raw || fallback;
}

function normalizeHexInput(v: string, fallback: string): string {
  const clean = v.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  return fallback.toUpperCase();
}

const DualColorPickerRow: React.FC<{
  label: string;
  lightValue: string;
  darkValue: string;
  lightFallback: string;
  darkFallback: string;
  onChangeLight: (hex: string) => void;
  onChangeDark: (hex: string) => void;
  inlineLabel?: boolean;
}> = ({
  label,
  lightValue,
  darkValue,
  lightFallback,
  darkFallback,
  onChangeLight,
  onChangeDark,
  inlineLabel = false,
}) => {
  const lHex = normalizeHexInput(lightValue || lightFallback, lightFallback);
  const dHex = normalizeHexInput(darkValue || darkFallback, darkFallback);

  const renderSlot = (mode: 'light' | 'dark', val: string, onChange: (h: string) => void) => (
    <label
      className="flex-1 min-w-[140px] h-10 px-3 rounded-[12px] flex items-center gap-2.5 cursor-pointer transition-colors hover:bg-[var(--osw-inset-hover)]"
      style={{
        background: 'var(--osw-inset)',
        border: '1px solid var(--osw-hairline)',
      }}
    >
      <span
        className="w-5 h-5 rounded-[6px] shrink-0 border border-white/15 shadow-xs"
        style={{ background: val }}
      />
      <input
        type="color"
        value={val}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        className="sr-only"
      />
      {mode === 'light' ? (
        <Sun className="w-3.5 h-3.5 opacity-60 shrink-0" />
      ) : (
        <Moon className="w-3.5 h-3.5 opacity-60 shrink-0" />
      )}
      <span className="font-mono text-[12px] tracking-wide uppercase select-all">{val}</span>
    </label>
  );

  if (inlineLabel) {
    return (
      <div
        className="p-3.5 rounded-[16px] flex flex-wrap items-center justify-between gap-3"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <span className="font-medium text-[12.5px] pl-1">{label}</span>
        <div className="flex flex-wrap items-center gap-2.5">
          {renderSlot('light', lHex, onChangeLight)}
          {renderSlot('dark', dHex, onChangeDark)}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="text-[12px] font-medium pl-0.5">{label}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {renderSlot('light', lHex, onChangeLight)}
        {renderSlot('dark', dHex, onChangeDark)}
      </div>
    </div>
  );
};

function computePreviewBackground(
  p: ProfileSettings,
  previewPalette: ThemeTokens,
  previewDark: boolean
): string {
  if (p.drawerBgDynamic !== false) {
    return previewPalette['--bg'];
  }
  const c1 = previewDark
    ? p.drawerBgColorDark || '#1E315A'
    : p.drawerBgColorLight || '#D5DBE8';
  if (p.drawerBgMode === 'gradient') {
    const c2 = previewDark
      ? p.drawerBgSecondColorDark || '#2A3C6A'
      : p.drawerBgSecondColorLight || '#C8CDD8';
    return `linear-gradient(135deg, ${c1} 0%, ${c2} 100%)`;
  }
  return c1;
}

const ProfilePreviewCard: React.FC<{
  settings: UserSettings;
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
  onReset: () => void;
  variant: 'appearance' | 'level';
}> = ({
  settings,
  previewPalette,
  previewDark,
  onTogglePreviewDark,
  onCommit,
  onReset,
  variant,
}) => {
  const p = settings.profile!;
  const avatarUrl = p.avatarUrl || '/assets/kortex/avatar.svg';
  const progressColor =
    p.dynamicMode !== false
      ? previewPalette['--accent-color']
      : previewDark
        ? p.progressColorDark || previewPalette['--accent-color']
        : p.progressColorLight || previewPalette['--accent-color'];

  const customFont =
    p.profileFont && p.profileFont !== 'sync' ? p.profileFont : undefined;
  const customSize = p.profileFontSizePx ? `${p.profileFontSizePx}px` : '14.5px';

  return (
    <div
      className="rounded-[18px] overflow-hidden"
      style={{
        background: 'var(--osw-surface)',
        border: '1px solid var(--osw-hairline)',
      }}
    >
      <div
        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
        style={{ borderBottom: '1px solid var(--osw-hairline)' }}
      >
        <span className="font-semibold text-[12.5px]">
          {variant === 'level' ? 'Nível do perfil' : 'Visualização'}
        </span>

        <div className="flex flex-wrap items-center gap-3.5">
          {variant === 'appearance' ? (
            <>
              <div className="flex items-center gap-2">
                <span
                  className="text-[10.5px] font-semibold tracking-wider uppercase"
                  style={{ color: 'var(--osw-fg-muted)' }}
                >
                  MODO DINÂMICO
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={p.dynamicMode !== false}
                  aria-label="Modo dinâmico do perfil"
                  onClick={() =>
                    onCommit({
                      ...settings,
                      profile: { ...p, dynamicMode: !(p.dynamicMode ?? true) },
                    })
                  }
                  className={`osw-sq-switch ${p.dynamicMode !== false ? 'is-on' : ''}`}
                />
              </div>

              <div className="flex items-center gap-2">
                <span
                  className="text-[10.5px] font-semibold tracking-wider uppercase"
                  style={{ color: 'var(--osw-fg-muted)' }}
                >
                  ESTILO DO PERFIL
                </span>
                <OswSegmented
                  compact
                  value={p.headerStyle || 'minimal'}
                  onChange={(v) =>
                    onCommit({
                      ...settings,
                      profile: { ...p, headerStyle: v },
                    })
                  }
                  options={[
                    { value: 'bar', label: 'Barra' },
                    { value: 'ring', label: 'Anel' },
                    { value: 'minimal', label: 'Minimalista' },
                  ]}
                />
              </div>
            </>
          ) : (
            <OswSegmented
              compact
              value={p.levelSource || 'nook'}
              onChange={(v) =>
                onCommit({
                  ...settings,
                  profile: { ...p, levelSource: v },
                })
              }
              options={[
                { value: 'nook', label: 'Nook' },
                { value: 'onigimon', label: 'XP do Onigimon' },
                { value: 'hexagon', label: 'Hexagon Land' },
              ]}
            />
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onTogglePreviewDark}
              className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
              style={{
                background: 'var(--osw-inset)',
                border: '1px solid var(--osw-hairline)',
              }}
              title="Alternar tema da pré-visualização"
            >
              {previewDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={onReset}
              className="px-3 h-8 rounded-lg text-[11.5px] font-medium cursor-pointer"
              style={{
                background: 'var(--osw-inset)',
                border: '1px solid var(--osw-hairline)',
              }}
            >
              Redefinir
            </button>
          </div>
        </div>
      </div>

      <div
        className="h-44 flex items-center justify-center p-6 transition-colors"
        style={{
          background: computePreviewBackground(p, previewPalette, previewDark),
          color: previewPalette['--fg'],
        }}
      >
        <div className="w-full max-w-[330px] flex items-center gap-3.5">
          {p.avatarMode === 'color' || p.avatarMode === 'accent' ? (
            <div
              className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-white shrink-0"
              style={{
                background:
                  p.avatarMode === 'accent'
                    ? progressColor
                    : p.avatarSolidColor || '#4c7bd9',
              }}
            >
              {(settings.userName || 'E').slice(0, 1).toUpperCase()}
            </div>
          ) : (
            <img
              src={resolveMediaUrl(avatarUrl)}
              alt="Preview Avatar"
              className={`w-11 h-11 rounded-full object-cover shrink-0 ${
                p.headerStyle === 'ring' ? 'ring-2 ring-offset-2 ring-offset-transparent' : ''
              }`}
              style={
                p.headerStyle === 'ring'
                  ? ({ '--tw-ring-color': progressColor } as React.CSSProperties)
                  : undefined
              }
            />
          )}
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center justify-between">
              <span
                className="font-semibold truncate"
                style={{ fontFamily: customFont, fontSize: customSize }}
              >
                {settings.userName || 'Estudante'}
              </span>
              {p.headerStyle === 'bar' && (
                <span className="text-[11px] opacity-70">
                  {p.levelSource === 'onigimon'
                    ? `Onigimon Nv. ${settings.gamification.companion.level}`
                    : p.levelSource === 'hexagon'
                      ? `${settings.gamification.hexTiles?.length || 0} hex`
                      : `Nv. ${settings.gamification.nookLevel}`}
                </span>
              )}
            </div>
            {p.headerStyle !== 'ring' && (
              <div
                className="h-[6px] rounded-full overflow-hidden"
                style={{ background: 'rgba(128,128,128,0.24)' }}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: '42%',
                    background: progressColor,
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const ProfileLevelPanel: React.FC<{
  settings: UserSettings;
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
  onToast: (msg: string) => void;
}> = ({
  settings,
  previewPalette,
  previewDark,
  onTogglePreviewDark,
  onCommit,
  onToast,
}) => {
  const p = settings.profile!;
  return (
    <div className="space-y-4">
      <ProfilePreviewCard
        variant="level"
        settings={settings}
        previewPalette={previewPalette}
        previewDark={previewDark}
        onTogglePreviewDark={onTogglePreviewDark}
        onCommit={onCommit}
        onReset={() => {
          const def = createDefaultUserSettings().profile!;
          onCommit({
            ...settings,
            profile: {
              ...p,
              levelSource: def.levelSource,
              progressColorLight: def.progressColorLight,
              progressColorDark: def.progressColorDark,
            },
          });
          onToast('Nível do perfil redefinido para o padrão');
        }}
      />

      <DualColorPickerRow
        inlineLabel
        label="Cor do progresso"
        lightValue={p.progressColorLight || ''}
        darkValue={p.progressColorDark || ''}
        lightFallback="#2F4B8A"
        darkFallback="#5F7BC2"
        onChangeLight={(hex) =>
          onCommit({
            ...settings,
            profile: { ...p, dynamicMode: false, progressColorLight: hex },
          })
        }
        onChangeDark={(hex) =>
          onCommit({
            ...settings,
            profile: { ...p, dynamicMode: false, progressColorDark: hex },
          })
        }
      />

      <div
        className="p-4 rounded-[18px] grid grid-cols-1 sm:grid-cols-2 gap-4"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <OswSlider
          label="Meta Diária de Cartões"
          value={settings.gamification.dailyTarget || 50}
          min={10}
          max={500}
          step={5}
          suffix=" cartões"
          onChange={(v) =>
            onCommit({
              ...settings,
              gamification: { ...settings.gamification, dailyTarget: v },
            })
          }
        />
        <OswSlider
          label="Hora de Virada do Dia (Anki Rollover)"
          value={settings.gamification.dayRolloverHour ?? 4}
          min={0}
          max={12}
          suffix="h"
          onChange={(v) =>
            onCommit({
              ...settings,
              gamification: { ...settings.gamification, dayRolloverHour: v },
            })
          }
        />
      </div>
    </div>
  );
};

export const ProfileTypographyPanel: React.FC<{
  settings: UserSettings;
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
  defaultScope?: 'profile' | 'notifications';
}> = ({
  settings,
  previewPalette,
  previewDark,
  onTogglePreviewDark,
  onCommit,
  defaultScope = 'profile',
}) => {
  const [scope, setScope] = useState<'profile' | 'notifications'>(defaultScope);
  const p = settings.profile!;
  const isNotif = scope === 'notifications';
  const currentFont = isNotif
    ? p.notificationFont || 'sync'
    : p.profileFont || 'sync';
  const currentSize = isNotif
    ? p.notificationFontSizePx ?? 14
    : p.profileFontSizePx ?? 14;

  const customGalleryFonts = (settings.galleryAssets || []).filter((a) => a.folder === 'fonts');

  const updateFont = (font: string) => {
    onCommit({
      ...settings,
      profile: isNotif
        ? { ...p, notificationFont: font }
        : { ...p, profileFont: font },
    });
  };

  const updateSize = (size: number) => {
    const clamped = Math.max(8, Math.min(28, Number.isFinite(size) ? size : 14));
    onCommit({
      ...settings,
      profile: isNotif
        ? { ...p, notificationFontSizePx: clamped }
        : { ...p, profileFontSizePx: clamped },
    });
  };

  const specimenFontFamily =
    currentFont === 'sync'
      ? settings.typography?.mainFont || "'Poppins', system-ui, sans-serif"
      : currentFont;

  return (
    <div className="space-y-4">
      {defaultScope === 'profile' && (
        <div
          className="p-3 rounded-[16px] flex flex-wrap items-center justify-between gap-3"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <span className="font-medium text-[12px] pl-1">Aplicar tipografia em</span>
          <OswSegmented
            compact
            value={scope}
            onChange={setScope}
            options={[
              { value: 'profile', label: 'Perfil & Barra Lateral' },
              { value: 'notifications', label: 'Notificações' },
            ]}
          />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* Left column: Fonte + Tamanho da Fonte */}
        <div className="space-y-2.5">
          <div
            className="text-[10.5px] font-semibold tracking-wider uppercase px-1"
            style={{ color: 'var(--osw-fg-faint)' }}
          >
            {isNotif ? 'NOTIFICAÇÕES' : 'TIPOGRAFIA DO PERFIL'}
          </div>

          <div
            className="p-3.5 rounded-[16px] flex items-center justify-between gap-3"
            style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
          >
            <span className="font-medium text-[12.5px] pl-1">Fonte</span>
            <select
              value={currentFont}
              onChange={(e) => updateFont(e.target.value)}
              className="h-9 px-3.5 rounded-full text-[12px] font-medium outline-none cursor-pointer max-w-[230px]"
              style={{
                background: 'var(--osw-inset)',
                border: '1px solid var(--osw-hairline)',
                color: 'var(--osw-fg)',
              }}
            >
              <option value="sync">Sincronizar com o tema</option>
              <option value="'Poppins', system-ui, sans-serif">Poppins</option>
              <option value="'Inter', system-ui, sans-serif">Inter</option>
              <option value="'Nunito', system-ui, sans-serif">Nunito</option>
              <option value="'JetBrains Mono', monospace">JetBrains Mono</option>
              <option value="Georgia, serif">Georgia Serif</option>
              {customGalleryFonts.map((fa) => (
                <option key={fa.id} value={`OnigiriCustom_${fa.id}`}>
                  {fa.name}
                </option>
              ))}
            </select>
          </div>

          <div
            className="p-3.5 rounded-[16px] flex items-center justify-between gap-3"
            style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
          >
            <span className="font-medium text-[12.5px] pl-1">Tamanho da Fonte</span>
            <div
              className="h-9 px-3 rounded-full inline-flex items-center gap-2"
              style={{
                background: 'var(--osw-inset)',
                border: '1px solid var(--osw-hairline)',
              }}
            >
              <input
                type="number"
                min={8}
                max={28}
                value={currentSize}
                onChange={(e) => updateSize(Number(e.target.value))}
                className="w-12 text-right bg-transparent outline-none text-[12.5px] font-semibold tabular-nums"
              />
              <span className="text-[11.5px] opacity-65">px</span>
              <button
                type="button"
                onClick={() => updateSize(14)}
                className="p-1 rounded-full hover:bg-white/10 opacity-70 hover:opacity-100 cursor-pointer"
                title="Redefinir para 14px"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Right column: PRÉ-VISUALIZAÇÃO (exact Screenshot 5 layout) */}
        <div
          className="p-4 rounded-[18px] space-y-4"
          style={{
            background: previewDark ? '#1c1d22' : '#f4f5f7',
            color: previewDark ? '#f1f3f8' : '#1f2329',
            border: '1px solid var(--osw-hairline)',
          }}
        >
          <div
            className="pb-3 flex flex-wrap items-center justify-between gap-2"
            style={{ borderBottom: '1px solid var(--osw-hairline)' }}
          >
            <span
              className="text-[10.5px] font-semibold tracking-wider uppercase"
              style={{ color: 'var(--osw-fg-muted)' }}
            >
              PRÉ-VISUALIZAÇÃO
            </span>
            <div
              className="inline-flex items-center p-1 rounded-full gap-0.5"
              style={{ background: 'var(--osw-inset)', border: '1px solid var(--osw-hairline)' }}
            >
              <button
                type="button"
                onClick={() => {
                  if (previewDark) onTogglePreviewDark();
                }}
                className="px-3 py-1 rounded-full text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer"
                style={{
                  background: !previewDark ? '#151515' : 'transparent',
                  color: !previewDark ? '#ffffff' : 'var(--osw-fg-muted)',
                  fontWeight: !previewDark ? 600 : 500,
                }}
              >
                <Sun className="w-3 h-3" />
                <span>Modo Claro</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!previewDark) onTogglePreviewDark();
                }}
                className="px-3 py-1 rounded-full text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer"
                style={{
                  background: previewDark ? '#151515' : 'transparent',
                  color: previewDark ? '#ffffff' : 'var(--osw-fg-muted)',
                  fontWeight: previewDark ? 600 : 500,
                }}
              >
                <Moon className="w-3 h-3" />
                <span>Modo Escuro</span>
              </button>
            </div>
          </div>

          <div
            className="min-h-[82px] flex items-center py-2 leading-relaxed font-medium"
            style={{
              fontFamily: specimenFontFamily,
              fontSize: `${currentSize}px`,
              color: previewDark ? previewPalette['--fg'] || '#f1f3f8' : '#1f2329',
            }}
          >
            A rápida raposa marrom salta sobre o cão preguiçoso. 1234567890
          </div>
        </div>
      </div>
    </div>
  );
};

export const ProfileSettingsPage: React.FC<{
  tab: ProfileSubTab;
  onSelectTab: (next: ProfileSubTab) => void;
  settings: UserSettings;
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
  onUploadAsset: (file: File, onUrl: (url: string) => void) => Promise<void>;
  onToast: (msg: string) => void;
  isAuthenticated: boolean;
  username: string;
  onLogout?: () => void;
}> = ({
  tab,
  onSelectTab,
  settings,
  previewPalette,
  previewDark,
  onTogglePreviewDark,
  onCommit,
  onUploadAsset,
  onToast,
  isAuthenticated,
  username,
  onLogout,
}) => {
  const p = settings.profile!;
  const avatarUrl = p.avatarUrl || '/assets/kortex/avatar.svg';
  const avatarFilename = extractCleanFilename(avatarUrl, 'avatar.svg');
  const bannerUrl = p.bannerUrl || '/assets/kortex/cover.svg';
  const bannerFilename = extractCleanFilename(bannerUrl, 'cover.svg');
  const visibleSections = new Set(p.visibleDrawerSections || []);

  const toggleDrawerSection = (id: DrawerSectionId) => {
    const nextSet = new Set(visibleSections);
    if (nextSet.has(id)) nextSet.delete(id);
    else nextSet.add(id);
    onCommit({
      ...settings,
      profile: {
        ...p,
        visibleDrawerSections: Array.from(nextSet),
      },
    });
  };

  if (tab === 'level') {
    return (
      <ProfileLevelPanel
        settings={settings}
        previewPalette={previewPalette}
        previewDark={previewDark}
        onTogglePreviewDark={onTogglePreviewDark}
        onCommit={onCommit}
        onToast={onToast}
      />
    );
  }

  if (tab === 'typography') {
    return (
      <ProfileTypographyPanel
        settings={settings}
        previewPalette={previewPalette}
        previewDark={previewDark}
        onTogglePreviewDark={onTogglePreviewDark}
        onCommit={onCommit}
        defaultScope="profile"
      />
    );
  }

  return (
    <div className="space-y-5">
      <ProfilePreviewCard
        variant="appearance"
        settings={settings}
        previewPalette={previewPalette}
        previewDark={previewDark}
        onTogglePreviewDark={onTogglePreviewDark}
        onCommit={onCommit}
        onReset={() => {
          const def = createDefaultUserSettings();
          onCommit({ ...settings, profile: def.profile });
          onToast('Perfil redefinido para o padrão');
        }}
      />

      {tab === 'picture' && (
        <>
          <div
            className="p-5 rounded-[18px] space-y-4"
            style={{
              background: 'var(--osw-surface)',
              border: '1px solid var(--osw-hairline)',
            }}
          >
            <div
              className="text-[10.5px] font-semibold tracking-wider uppercase"
              style={{ color: 'var(--osw-fg-faint)' }}
            >
              FOTO DE PERFIL
            </div>

            <div
              className="p-2.5 pl-4 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
              style={{ background: 'var(--osw-panel)' }}
            >
              <span className="font-medium">Modo de imagem</span>
              <OswSegmented
                value={p.avatarMode || 'image'}
                onChange={(m) =>
                  onCommit({
                    ...settings,
                    profile: { ...p, avatarMode: m },
                  })
                }
                options={[
                  { value: 'image', label: 'Imagem' },
                  { value: 'color', label: 'Somente cor' },
                  { value: 'accent', label: 'Cor de Destaque' },
                ]}
              />
            </div>

            {(p.avatarMode || 'image') === 'image' && (
              <div
                className="p-3.5 rounded-[14px] space-y-2.5"
                style={{ background: 'var(--osw-panel)' }}
              >
                <div className="text-[12px] font-medium opacity-85">Foto de Perfil</div>
                <label
                  className="p-2.5 rounded-[12px] flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--osw-inset)] transition-colors"
                  style={{
                    background: 'var(--osw-outer)',
                    border: '1px solid var(--osw-hairline)',
                  }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={resolveMediaUrl(avatarUrl)}
                      alt="Slot"
                      className="w-10 h-10 rounded-[10px] object-cover shrink-0"
                    />
                    <span className="text-[12.5px] font-medium truncate">{avatarFilename}</span>
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        void onUploadAsset(f, (url) =>
                          onCommit({
                            ...settings,
                            profile: { ...p, avatarUrl: url },
                          })
                        );
                      }
                    }}
                  />
                </label>
              </div>
            )}

            {p.avatarMode === 'color' && (
              <div
                className="p-3.5 rounded-[14px] flex items-center justify-between"
                style={{ background: 'var(--osw-panel)' }}
              >
                <span>Cor sólida do Avatar</span>
                <input
                  type="color"
                  value={p.avatarSolidColor || '#4c7bd9'}
                  onChange={(e) =>
                    onCommit({
                      ...settings,
                      profile: { ...p, avatarSolidColor: e.target.value },
                    })
                  }
                  className="w-9 h-8 rounded cursor-pointer bg-transparent border-0"
                />
              </div>
            )}

            <div>
              <button
                type="button"
                onClick={() => onSelectTab('typography')}
                className="inline-flex items-center gap-2 px-4 h-9 rounded-[11px] font-medium cursor-pointer hover:bg-[var(--osw-inset-hover)] transition-colors"
                style={{
                  background: 'var(--osw-inset)',
                  border: '1px solid var(--osw-hairline)',
                }}
              >
                <Type className="w-3.5 h-3.5" />
                <span>Fontes do perfil</span>
              </button>
            </div>
          </div>

          {isAuthenticated && onLogout && (
            <div
              className="p-5 rounded-[18px] flex flex-wrap items-center justify-between gap-4"
              style={{
                background: 'var(--osw-surface)',
                border: '1px solid var(--osw-hairline)',
              }}
            >
              <div>
                <div
                  className="text-[10.5px] font-semibold tracking-wider uppercase"
                  style={{ color: 'var(--osw-fg-faint)' }}
                >
                  CONTA E SESSÃO
                </div>
                <div className="text-[12.5px] font-medium mt-1">
                  Conectado como <span className="font-semibold">{username || settings.userName}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="px-4 h-9 rounded-full inline-flex items-center gap-2 font-semibold text-red-400 hover:bg-red-500/15 transition-colors cursor-pointer"
                style={{
                  background: 'rgba(239, 68, 68, 0.08)',
                  border: '1px solid rgba(239, 68, 68, 0.38)',
                }}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sair da conta</span>
              </button>
            </div>
          )}
        </>
      )}

      {tab === 'sidebar' && (
        <>
          {/* Card 1: INFORMAÇÕES DO PERFIL */}
          <div
            className="p-5 rounded-[18px] space-y-3"
            style={{
              background: 'var(--osw-surface)',
              border: '1px solid var(--osw-hairline)',
            }}
          >
            <div
              className="text-[10.5px] font-semibold tracking-wider uppercase"
              style={{ color: 'var(--osw-fg-faint)' }}
            >
              INFORMAÇÕES DO PERFIL
            </div>

            {[
              {
                label: 'Nome de Usuário:',
                value: settings.userName,
                placeholder: 'Seu nome de exibição',
                onChange: (val: string) => onCommit({ ...settings, userName: val }),
              },
              {
                label: 'Aniversário:',
                value: p.birthday || '',
                placeholder: '1999/01/27',
                onChange: (val: string) =>
                  onCommit({ ...settings, profile: { ...p, birthday: val } }),
              },
              {
                label: 'Link de música',
                value: p.musicEmbedUrl || '',
                placeholder: 'https://open.spotify.com/... | https://music.apple.com/...',
                onChange: (val: string) =>
                  onCommit({ ...settings, profile: { ...p, musicEmbedUrl: val } }),
              },
            ].map((row) => (
              <div
                key={row.label}
                className="p-2.5 pl-4 rounded-[14px] flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                style={{ background: 'var(--osw-panel)' }}
              >
                <label className="text-[12.5px] font-medium shrink-0 sm:w-52">{row.label}</label>
                <input
                  type="text"
                  value={row.value}
                  onChange={(e) => row.onChange(e.target.value)}
                  placeholder={row.placeholder}
                  className="flex-1 min-w-[200px] h-9 px-4 rounded-full text-[12.5px] outline-none"
                  style={{
                    background: 'var(--osw-inset)',
                    border: '1px solid var(--osw-hairline)',
                  }}
                />
              </div>
            ))}

            <div
              className="p-2.5 pl-4 rounded-[14px] flex flex-wrap sm:flex-nowrap items-start justify-between gap-3"
              style={{ background: 'var(--osw-panel)' }}
            >
              <label className="text-[12.5px] font-medium shrink-0 sm:w-52 pt-2">Bio</label>
              <textarea
                rows={3}
                value={p.bio || ''}
                onChange={(e) =>
                  onCommit({ ...settings, profile: { ...p, bio: e.target.value } })
                }
                placeholder="Sua frase de foco ou objetivos de estudo..."
                className="flex-1 min-w-[200px] px-4 py-2.5 rounded-[14px] text-[12.5px] outline-none resize-none"
                style={{
                  background: 'var(--osw-inset)',
                  border: '1px solid var(--osw-hairline)',
                }}
              />
            </div>
          </div>

          {/* Card 2: MOSTRAR NA BARRA LATERAL DE PERFIL */}
          <div
            className="p-5 rounded-[18px] space-y-3"
            style={{
              background: 'var(--osw-surface)',
              border: '1px solid var(--osw-hairline)',
            }}
          >
            <div
              className="text-[10.5px] font-semibold tracking-wider uppercase"
              style={{ color: 'var(--osw-fg-faint)' }}
            >
              MOSTRAR NA BARRA LATERAL DE PERFIL
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {DRAWER_SECTION_TOGGLES.map((sec) => {
                const enabled = visibleSections.has(sec.id);
                return (
                  <div
                    key={sec.id}
                    className="px-4 py-3 rounded-[14px] flex items-center justify-between gap-3"
                    style={{ background: 'var(--osw-panel)' }}
                  >
                    <span className="text-[12.5px] font-medium">{sec.label}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`Mostrar seção ${sec.label}`}
                      onClick={() => toggleDrawerSection(sec.id)}
                      className={`osw-sq-switch shrink-0 ${enabled ? 'is-on' : ''}`}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Card 3: FUNDO DO PERFIL */}
          <div
            className="p-5 rounded-[18px] space-y-3.5"
            style={{
              background: 'var(--osw-surface)',
              border: '1px solid var(--osw-hairline)',
            }}
          >
            <div
              className="text-[10.5px] font-semibold tracking-wider uppercase"
              style={{ color: 'var(--osw-fg-faint)' }}
            >
              FUNDO DO PERFIL
            </div>

            <div
              className="p-2.5 pl-4 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
              style={{ background: 'var(--osw-panel)' }}
            >
              <span className="font-medium">Modo de fundo</span>
              <OswSegmented
                value={p.drawerBgMode || 'color'}
                onChange={(m) =>
                  onCommit({
                    ...settings,
                    profile: { ...p, drawerBgMode: m },
                  })
                }
                options={[
                  { value: 'color', label: 'Somente cor' },
                  { value: 'gradient', label: 'Gradiente' },
                ]}
              />
            </div>

            <div
              className="p-3.5 pl-4 rounded-[14px] flex items-center justify-between gap-3"
              style={{ background: 'var(--osw-panel)' }}
            >
              <span className="font-medium">Modo dinâmico</span>
              <button
                type="button"
                role="switch"
                aria-checked={p.drawerBgDynamic !== false}
                aria-label="Modo dinâmico do fundo do perfil"
                onClick={() =>
                  onCommit({
                    ...settings,
                    profile: { ...p, drawerBgDynamic: !(p.drawerBgDynamic ?? true) },
                  })
                }
                className={`osw-sq-switch ${p.drawerBgDynamic !== false ? 'is-on' : ''}`}
              />
            </div>

            <DualColorPickerRow
              label="Cor"
              lightValue={p.drawerBgColorLight || ''}
              darkValue={p.drawerBgColorDark || ''}
              lightFallback="#D5DBE8"
              darkFallback="#1E315A"
              onChangeLight={(hex) =>
                onCommit({
                  ...settings,
                  profile: { ...p, drawerBgDynamic: false, drawerBgColorLight: hex },
                })
              }
              onChangeDark={(hex) =>
                onCommit({
                  ...settings,
                  profile: { ...p, drawerBgDynamic: false, drawerBgColorDark: hex },
                })
              }
            />

            <DualColorPickerRow
              label="Segunda cor"
              lightValue={p.drawerBgSecondColorLight || ''}
              darkValue={p.drawerBgSecondColorDark || ''}
              lightFallback="#C8CDD8"
              darkFallback="#2A3C6A"
              onChangeLight={(hex) =>
                onCommit({
                  ...settings,
                  profile: {
                    ...p,
                    drawerBgDynamic: false,
                    drawerBgMode: 'gradient',
                    drawerBgSecondColorLight: hex,
                  },
                })
              }
              onChangeDark={(hex) =>
                onCommit({
                  ...settings,
                  profile: {
                    ...p,
                    drawerBgDynamic: false,
                    drawerBgMode: 'gradient',
                    drawerBgSecondColorDark: hex,
                  },
                })
              }
            />

            <div
              className="p-3.5 rounded-[14px] space-y-2.5"
              style={{ background: 'var(--osw-panel)' }}
            >
              <div className="text-[12px] font-medium opacity-85">
                Capa do perfil na barra lateral
              </div>
              <label
                className="p-2.5 rounded-[12px] flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--osw-inset)] transition-colors"
                style={{
                  background: 'var(--osw-outer)',
                  border: '1px solid var(--osw-hairline)',
                }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={resolveMediaUrl(bannerUrl)}
                    alt="Capa"
                    className="w-10 h-10 rounded-[10px] object-cover shrink-0"
                  />
                  <span className="text-[12.5px] font-medium truncate">{bannerFilename}</span>
                </div>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      void onUploadAsset(f, (url) =>
                        onCommit({
                          ...settings,
                          profile: { ...p, bannerUrl: url },
                        })
                      );
                    }
                  }}
                />
              </label>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
