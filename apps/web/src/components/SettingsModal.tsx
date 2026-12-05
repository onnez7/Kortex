import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart2,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Flag,
  Gamepad2,
  Image as ImageIcon,
  Info,
  Layers,
  Layout,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  Sidebar as SidebarIcon,
  Smartphone,
  Sparkles,
  Sun,
  Timer,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import {
  OFFICIAL_ONIGIRI_THEME_ORDER,
  ONIGIRI_LANGUAGES,
  ONIGIRI_THEMES,
  createDefaultDesktopSettings,
  createDefaultUserSettings,
  getLanguagePack,
  type AppLanguage,
  type Deck,
  type DesktopAppSettings,
  type Note,
  type ThemeDefinition,
  type ThemeMode,
  type ThemeTokens,
  type UIMode,
  type UserSettings,
} from '@kortex/shared';
import { MobileSettingsView } from './MobileSettingsView.js';
import { KomeThemePanel } from './settings/KomeThemePanel.js';
import {
  GALLERY_TAB_DEFS,
  GallerySettingsPage,
  type GalleryTabId,
} from './settings/GallerySettingsPage.js';
import { BugReportModal } from './BugReportModal.js';
import { MainMenuSettingsPage, type MainMenuSubTab } from './settings/MainMenuSettingsPage.js';
import { SidebarSettingsPage, type SidebarSubTab } from './settings/SidebarSettingsPage.js';
import {
  OverviewSettingsPage,
  ReviewerSettingsPage,
  type OverviewSubTab,
  type ReviewerSubTab,
} from './settings/OverviewReviewerSettingsPages.js';
import {
  HashiSettingsPage,
  MochiMessagesSettingsPage,
  PomodoroSettingsPage,
  PrepSettingsPage,
} from './settings/ToolsGamificationSettingsPages.js';
import {
  ProfileLevelPanel,
  ProfileSettingsPage,
  ProfileTypographyPanel,
  type GamesSubTab,
  type ProfileSubTab,
} from './settings/ProfileSettingsPage.js';
import {
  connectAnkiWebApi,
  disconnectAnkiWebApi,
  getAnkiWebStatusApi,
  getAuthToken,
  getServerBaseUrl,
  pullFromAnkiWebApi,
  pushToAnkiWebApi,
  resolveMediaUrl,
  setServerBaseUrl,
  triggerServerBackupApi,
  uploadMediaFileApi,
} from '../lib/apiClient.js';
import type { AnkiWebSyncStatus } from '@kortex/shared';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: UserSettings;
  decks?: Deck[];
  notes?: Note[];
  isAuthenticated?: boolean;
  username?: string;
  onLogout?: () => void;
  onSave: (next: UserSettings) => void;
  onUpdateDeckIcon?: (deck: Deck, icon: string) => void;
  onTriggerFullSync?: () => void;
  onBeforeAnkiWebPull?: () => Promise<void>;
}

type OswPageId =
  | 'profile'
  | 'sync'
  | 'mobile'
  | 'desktop'
  | 'modes'
  | 'languages'
  | 'themes'
  | 'gallery'
  | 'mainmenu'
  | 'sidebar'
  | 'overview'
  | 'reviewer'
  | 'prep'
  | 'hashi'
  | 'pomodoro'
  | 'games'
  | 'mochi';

/** Official Kortex Brandmark watermark vector */
const KortexWatermarkSvg: React.FC = () => (
  <svg viewBox="0 0 565.15 558.98" className="w-24 h-24">
    <path
      fill="currentColor"
      d="M518.74,165.89c-22.98-28.64-15.51-55.07-42.29-90.59-25.88-34.34-61.99-61.16-103.26-72.67-32.5-9.08-68.12,6.98-75.01,40.12-8.82,42.43,4.25,86.1,29.98,119.6,34.03,44.33,72.72,35.7,79.71,58.06-3.76,7.31-14.54,14.98-21.59,17.36-45.88,15.5-49.75,47.48-70.74,51.11-5.41.94-17.32-3.63-21.23-7.66l-40.02-41.2c-29.54-30.4-29.82-73.43-6.79-108.57,16.8-25.63,27.83-53.88,22.17-85.02C264.19,16.29,235.9-2.22,205.29.21c-54.43,4.32-122.04,61.55-129.58,118.97-2.49,18.97-6.46,27.72-20.47,40.19-63.35,56.4-77.62,166.84-14.23,232.51,8.55,8.85,9.49,20.04,11.73,31.85,12.99,68.33,80.71,123.23,146.46,134.42,39.37,6.7,66.63-28.35,71.33-67.28,4-33.07,3.26-67.27-7.16-99.52-14.53-44.98-38.42-88.15-74.22-118.36l-47.22-39.85c-44.26-41.45-50.81-105.22-14.34-154.16,23.9-32.06,78.58-61.44,103.48-37.04,22.54,22.08,5.7,54.49-12.35,82.93-23.03,36.28-23.02,78.59.96,114.47,33.9,50.72,90.02,75.51,108.69,152.86,18.41,76.3-32.71,111.46-15.02,143.48,28.19,51.01,134.32,8.14,179.98-64.3,21.98-34.87,10.13-57.24,29.14-77.61C584.54,327.24,575.1,236.16,518.74,165.89ZM239.72,487.94c-8.29,24.92-33.85,41.4-61.64,32.83-64.5-19.86-115.5-90.21-82.54-124.7,23.45-24.54,56.43-28.83,87.49-17.61C228.36,394.85,255.3,441.12,239.72,487.94ZM149.22,274.08c26.12,18.3,56.45,51.43,44.68,69.73-9.33,14.51-49.95-15.98-98.74,16.7-16.61,11.13-37.55,9.47-49.08-10.32-31.84-54.65-16.04-135.13,24.96-140.8C99.15,205.5,99.3,239.1,149.22,274.08ZM324.47,67.17c.7-10.51,8.34-22.85,14.69-27.31,41.32-29.02,151.56,57.3,125.69,123.69-5.43,13.95-23.12,21.83-37.46,20.95C366.53,180.75,320.43,127.79,324.47,67.17ZM477.89,437.8c-35.65,79.67-123.39,104.52-128.92,68.18-5.57-36.64,21.47-70.59,56.07-81.43l64.49-9.52C475.81,414.11,480.78,431.36,477.89,437.8ZM446.25,388.95l-47.73,7.64c-19.25,3.08-36.08-4.05-44.39-21.94-5.37-11.56-11.37-26.9-10.64-40.14,1.94-35.28,26.43-63.1,58.4-74.55,53.54-19.17,61.79-54.35,90.57-50.71,32.74,4.15,44.74,48.53,42.26,89.53C531.74,347.92,495.39,384.94,446.25,388.95Z"
    />
  </svg>
);

const HashiNavIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
    <line x1="6" y1="19" x2="15" y2="4" />
    <line x1="10" y1="20" x2="19" y2="5" />
  </svg>
);

const NAV_GROUPS: Array<{
  id: string;
  title: string;
  items: Array<{
    id: OswPageId;
    title: string;
    keywords: string;
    icon: React.ReactNode;
  }>;
}> = [
  {
    id: 'general',
    title: 'GERAL',
    items: [
      { id: 'profile', title: 'Perfil', keywords: 'foto perfil avatar bio nivel barra anel minimalista', icon: <User className="w-4 h-4" /> },
      { id: 'sync', title: 'Sincronizar', keywords: 'sincronizar homelab cloudflare servidor backup', icon: <RefreshCw className="w-4 h-4" /> },
      { id: 'mobile', title: 'Celular', keywords: 'celular mobile android ios gestos swipe botoes vibracao haptics audio offline cache lembrete notificacao uma mao apk', icon: <Smartphone className="w-4 h-4" /> },
      { id: 'desktop', title: 'Computador', keywords: 'computador desktop windows mac linux bandeja tray atalho zoom tauri instalador download', icon: <Monitor className="w-4 h-4" /> },
      { id: 'modes', title: 'Modos', keywords: 'focus flow zen tela cheia imersao', icon: <Layers className="w-4 h-4" /> },
      { id: 'languages', title: 'Idiomas', keywords: 'portugues english espanol japones idioma', icon: <Flag className="w-4 h-4" /> },
      { id: 'themes', title: 'Temas', keywords: 'onigiri kome shima catppuccin dracula tokyo drift claro escuro importar exportar', icon: <Palette className="w-4 h-4" /> },
      { id: 'gallery', title: 'Galeria', keywords: 'cores tokens papel de parede wallpaper fontes tipografia', icon: <ImageIcon className="w-4 h-4" /> },
    ],
  },
  {
    id: 'menu',
    title: 'MENU',
    items: [
      { id: 'mainmenu', title: 'Menu Principal', keywords: 'widgets bento estatisticas mapa de calor atividade saudacao plano de fundo', icon: <Layout className="w-4 h-4" /> },
      { id: 'sidebar', title: 'Barra Lateral', keywords: 'barra lateral pronto para estudar botoes casa ordenar baralhos', icon: <SidebarIcon className="w-4 h-4" /> },
    ],
  },
  {
    id: 'study_pages',
    title: 'PÁGINAS DE ESTUDO',
    items: [
      { id: 'overview', title: 'Visão Geral', keywords: 'visao geral overview botao estudar capa', icon: <BarChart2 className="w-4 h-4" /> },
      { id: 'reviewer', title: 'Revisor', keywords: 'revisor botoes resposta progresso dock bandeiras notificacoes', icon: <FileText className="w-4 h-4" /> },
    ],
  },
  {
    id: 'study_tools',
    title: 'FERRAMENTAS DE ESTUDO',
    items: [
      { id: 'prep', title: 'Central de Estudos', keywords: 'central de estudos prep provas metas citacoes projecao', icon: <CalendarClock className="w-4 h-4" /> },
      { id: 'hashi', title: 'Notas Hashi', keywords: 'notas hashi lixeira caderno papel pautado pontilhado', icon: <HashiNavIcon /> },
      { id: 'pomodoro', title: 'Pomodoro', keywords: 'pomodoro timer foco pausa som ambiente ilha cores ciclos', icon: <Timer className="w-4 h-4" /> },
    ],
  },
  {
    id: 'games',
    title: 'JOGOS',
    items: [
      { id: 'games', title: 'Jogos Kortex', keywords: 'kortex nook level onigimon hexagon land focus dango pin combo missoes ofensiva', icon: <Gamepad2 className="w-4 h-4" /> },
      { id: 'mochi', title: 'Mensagens do Mochi', keywords: 'mochi mascote frases notificacoes motivacao avatar', icon: <Sparkles className="w-4 h-4" /> },
    ],
  },
];

/** Reusable Segmented Pill Control matching `.osw-segmented-control` */
function OswSegmented<T extends string>({
  value,
  options,
  onChange,
  compact = false,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
  compact?: boolean;
}) {
  return (
    <div
      className="inline-flex items-center p-1 rounded-full gap-0.5 flex-wrap"
      style={{ background: 'var(--osw-inset)', border: '1px solid var(--osw-hairline-soft)' }}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`${
              compact ? 'px-3 py-1 text-[11.5px]' : 'px-4 py-1.5 text-[12px]'
            } rounded-full transition-all cursor-pointer whitespace-nowrap`}
            style={{
              background: active ? '#151515' : 'transparent',
              color: active ? '#ffffff' : 'var(--osw-fg-muted)',
              fontWeight: active ? 600 : 500,
              boxShadow: active ? '0 1px 3px rgba(0,0,0,0.35)' : undefined,
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/** Reusable Capsule Slider matching `.osw-slider-card` */
const OswSlider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, suffix = '', onChange }) => {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(1, max - min)) * 100));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[12.5px]">
        <span className="font-medium">{label}</span>
        <span className="font-semibold tabular-nums" style={{ color: 'var(--osw-fg-muted)' }}>
          {value}
          {suffix}
        </span>
      </div>
      <div
        className="relative h-9 rounded-[12px] overflow-hidden flex items-center px-3"
        style={{ background: 'var(--osw-inset)', border: '1px solid var(--osw-hairline)' }}
      >
        <div
          className="absolute inset-y-0 left-0 pointer-events-none transition-all duration-75"
          style={{ width: `${pct}%`, background: 'var(--osw-inset-hover)' }}
        />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="relative z-10 w-full accent-[var(--osw-accent)] cursor-pointer opacity-85"
        />
      </div>
    </div>
  );
};

const LANGUAGE_CARD_META: Record<
  AppLanguage,
  {
    short: string;
    badge: string;
    hello: string;
    native: string;
    save: string;
    search: string;
    modes: string;
    themes: string;
  }
> = {
  en: { short: 'US', badge: 'EN', hello: 'Hello', native: 'English', save: 'Save', search: 'Search', modes: 'Modes', themes: 'Themes' },
  'fr-FR': { short: 'FR', badge: 'FR-FR', hello: 'Bonjour', native: 'Français', save: 'Enregistrer', search: 'Rechercher', modes: 'Modes', themes: 'Thèmes' },
  'es-ES': { short: 'ES', badge: 'ES-ES', hello: '¡Hola!', native: 'Español', save: 'Guardar', search: 'Buscar', modes: 'Modos', themes: 'Temas' },
  'pt-BR': { short: 'BR', badge: 'PT-BR', hello: 'Olá', native: 'Português', save: 'Salvar', search: 'Buscar', modes: 'Modos', themes: 'Temas' },
  'de-DE': { short: 'DE', badge: 'DE-DE', hello: 'Hallo', native: 'Deutsch', save: 'Speichern', search: 'Suchen', modes: 'Modi', themes: 'Designs' },
  'zh-CN': { short: 'CN', badge: 'ZH-CN', hello: '你好', native: '简体中文', save: '保存', search: '搜索', modes: '模式', themes: '主题' },
  'ja-JP': { short: 'JP', badge: 'JA-JP', hello: 'こんにちは', native: '日本語', save: '保存', search: '検索', modes: 'モード', themes: 'テーマ' },
  'ko-KR': { short: 'KR', badge: 'KO-KR', hello: '안녕하세요', native: '한국어', save: '저장', search: '검색', modes: '모드', themes: '테마' },
};

const LANGUAGE_DISPLAY_ORDER: AppLanguage[] = [
  'en',
  'fr-FR',
  'es-ES',
  'pt-BR',
  'de-DE',
  'zh-CN',
  'ja-JP',
  'ko-KR',
];

const ThemeHoldCard: React.FC<{
  name: string;
  def: ThemeDefinition;
  active: boolean;
  holdLabel?: string;
  onApply: () => void;
  onRemove?: () => void;
}> = ({ name, def, active, holdLabel = 'Segure 3 s para aplicar', onApply, onRemove }) => {
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<number | null>(null);

  const cancelHold = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
  };

  useEffect(() => cancelHold, []);

  const startHold = (e: React.PointerEvent) => {
    if (e.button !== 0 || active) return;
    cancelHold();
    setHolding(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setHolding(false);
      onApply();
    }, 3000);
  };

  const lightBg = def.light['--bg'];
  const accent = def.light['--accent-color'] || def.dark['--accent-color'];
  const darkBg = def.dark['--bg'];

  return (
    <div className="relative group/tile select-none">
      <button
        type="button"
        onPointerDown={startHold}
        onPointerUp={cancelHold}
        onPointerLeave={cancelHold}
        onPointerCancel={cancelHold}
        onContextMenu={(e) => e.preventDefault()}
        className={`osw-theme-tile w-full text-left flex flex-col gap-2 cursor-pointer ${
          active ? 'is-active' : ''
        }`}
        title={active ? `Tema ativo: ${name}` : `Segure por 3 segundos para aplicar "${name}"`}
      >
        <span className="osw-theme-art-wrap relative">
          <span className="osw-theme-peek osw-theme-peek-a" style={{ background: lightBg }} />
          <span className="osw-theme-peek osw-theme-peek-b" style={{ background: accent }} />
          <span className="osw-theme-art">
            <span className="osw-theme-band" style={{ background: lightBg }} />
            <span className="osw-theme-band" style={{ background: accent }} />
            <span className="osw-theme-band" style={{ background: darkBg }} />
          </span>
          {!active && (
            <span
              className={`pointer-events-none absolute inset-x-1.5 bottom-2 z-20 flex justify-center transition-opacity duration-150 ${
                holding ? 'opacity-100' : 'opacity-0 group-hover/tile:opacity-100'
              }`}
            >
              <span className={`osw-theme-hold-pill ${holding ? 'is-holding' : ''}`}>
                <span className="osw-theme-hold-fill" />
                <span className="relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-semibold whitespace-nowrap">
                  <span className="w-2.5 h-2.5 rounded-full border border-current inline-flex items-center justify-center shrink-0">
                    <span className="w-1 h-1 rounded-full bg-current" />
                  </span>
                  <span>{holdLabel}</span>
                </span>
              </span>
            </span>
          )}
        </span>

        <span className="px-0.5">
          <span className="block font-semibold text-[12.5px] truncate">{name}</span>
          <span
            className="flex items-center gap-1.5 text-[10.5px]"
            style={{ color: 'var(--osw-fg-faint)' }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: def.light['--accent-color'] }}
            />
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: def.dark['--accent-color'] }}
            />
            <span>Claro · Escuro</span>
          </span>
        </span>
      </button>

      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="opacity-0 group-hover/tile:opacity-100 absolute top-2 right-2 z-30 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
          title="Remover tema personalizado"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      )}
    </div>
  );
};

const LanguageHoldCard: React.FC<{
  code: AppLanguage;
  meta: (typeof LANGUAGE_CARD_META)[AppLanguage];
  selected: boolean;
  holdLabel: string;
  activeLabel: string;
  onHover: (code: AppLanguage | null) => void;
  onApply: () => void;
}> = ({ code, meta, selected, holdLabel, activeLabel, onHover, onApply }) => {
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<number | null>(null);

  const cancelHold = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
  };

  useEffect(() => cancelHold, []);

  const startHold = (e: React.PointerEvent) => {
    if (e.button !== 0 || selected) return;
    cancelHold();
    onHover(code);
    setHolding(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setHolding(false);
      onApply();
    }, 3000);
  };

  return (
    <button
      type="button"
      onMouseEnter={() => onHover(code)}
      onMouseLeave={() => {
        cancelHold();
        onHover(null);
      }}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerCancel={cancelHold}
      onContextMenu={(e) => e.preventDefault()}
      className="group/lang p-4 rounded-[18px] text-left flex flex-col justify-between min-h-[144px] transition-all cursor-pointer relative overflow-hidden select-none hover:bg-[var(--osw-surface-alt)]"
      style={{
        background: selected ? 'var(--osw-accent-wash)' : 'var(--osw-surface)',
        border: `1px solid ${selected ? 'var(--osw-accent-line)' : 'var(--osw-hairline)'}`,
      }}
      title={selected ? `${activeLabel}: ${meta.native}` : `${holdLabel} (${meta.native})`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[14px] font-bold tracking-wide">{meta.short}</span>
        <span
          className="text-[10px] font-semibold uppercase tracking-wider"
          style={{ color: 'var(--osw-fg-faint)' }}
        >
          {meta.badge}
        </span>
      </div>

      <div className="text-[20px] font-semibold leading-snug my-2 truncate">{meta.hello}</div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px]" style={{ color: 'var(--osw-fg-muted)' }}>
          {meta.native}
        </span>
        {selected && (
          <span
            className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
            style={{ background: 'var(--osw-accent)', color: 'var(--osw-accent-fg)' }}
          >
            <Check className="w-3 h-3 stroke-[3]" />
          </span>
        )}
      </div>

      {!selected && (
        <span
          className={`pointer-events-none absolute inset-x-2 bottom-2.5 z-20 flex justify-center transition-opacity duration-150 ${
            holding ? 'opacity-100' : 'opacity-0 group-hover/lang:opacity-100'
          }`}
        >
          <span className={`osw-theme-hold-pill ${holding ? 'is-holding' : ''}`}>
            <span className="osw-theme-hold-fill" />
            <span className="relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-semibold whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full border border-current inline-flex items-center justify-center shrink-0">
                <span className="w-1 h-1 rounded-full bg-current" />
              </span>
              <span>{holdLabel}</span>
            </span>
          </span>
        </span>
      )}
    </button>
  );
};

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  decks = [],
  notes = [],
  isAuthenticated = false,
  username = '',
  onLogout,
  onSave,
  onUpdateDeckIcon,
  onTriggerFullSync,
  onBeforeAnkiWebPull,
}) => {
  const [page, setPage] = useState<OswPageId>('profile');
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [search, setSearch] = useState('');
  const [savePulse, setSavePulse] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Sub-tabs per page
  const [profileTab, setProfileTab] = useState<ProfileSubTab>('picture');
  const [galleryTab, setGalleryTab] = useState<GalleryTabId>('perfil');
  const [mainMenuTab, setMainMenuTab] = useState<MainMenuSubTab>('widgets');
  const [sidebarTab, setSidebarTab] = useState<SidebarSubTab>('actions');
  const [overviewTab, setOverviewTab] = useState<OverviewSubTab>('style');
  const [reviewerTab, setReviewerTab] = useState<ReviewerSubTab>('buttons');
  const [gamesTab, setGamesTab] = useState<GamesSubTab>('select');
  const [hoveredLang, setHoveredLang] = useState<AppLanguage | null>(null);
  const [bugReportOpen, setBugReportOpen] = useState(false);

  // Preview dark/light state inside `Visualização` cards
  const [previewDark, setPreviewDark] = useState(true);
  const [serverUrlDraft, setServerUrlDraft] = useState(() => getServerBaseUrl());

  // Manual AnkiWeb Sync Bridge state
  const [ankiWebStatus, setAnkiWebStatus] = useState<AnkiWebSyncStatus | null>(null);
  const [ankiWebUserDraft, setAnkiWebUserDraft] = useState('');
  const [ankiWebPassDraft, setAnkiWebPassDraft] = useState('');
  const [ankiWebBusy, setAnkiWebBusy] = useState<'' | 'connect' | 'pull' | 'push'>('');
  const [ankiWebProgress, setAnkiWebProgress] = useState('');

  useEffect(() => {
    if (!isOpen || page !== 'sync' || !getAuthToken()) return;
    let cancelled = false;
    void getAnkiWebStatusApi()
      .then((st) => {
        if (!cancelled) setAnkiWebStatus(st);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, page]);

  useEffect(() => {
    if (!ankiWebStatus || ankiWebStatus.cooldownRemainingSec <= 0) return;
    const timer = window.setInterval(() => {
      setAnkiWebStatus((prev) =>
        prev && prev.cooldownRemainingSec > 0
          ? { ...prev, cooldownRemainingSec: prev.cooldownRemainingSec - 1 }
          : prev
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [ankiWebStatus?.cooldownRemainingSec]);

  const themeImportRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 2400);
  };

  const commit = (next: UserSettings) => {
    setSavePulse(true);
    onSave(next);
    window.setTimeout(() => setSavePulse(false), 1200);
  };

  const isAdvanced = (settings.settingsComplexity || 'advanced') === 'advanced';
  const allThemes = useMemo(
    () => ({ ...ONIGIRI_THEMES, ...(settings.customThemes || {}) }),
    [settings.customThemes]
  );

  const officialThemesList = useMemo(
    () =>
      OFFICIAL_ONIGIRI_THEME_ORDER.filter((name) => Boolean(ONIGIRI_THEMES[name])).map((name) => ({
        name,
        def: ONIGIRI_THEMES[name],
      })),
    []
  );

  const userCustomThemesList = useMemo(
    () =>
      Object.entries(settings.customThemes || {}).map(([name, def]) => ({
        name,
        def,
      })),
    [settings.customThemes]
  );

  const searchMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const out: Array<{ id: OswPageId; group: string; title: string; keywords: string }> = [];
    for (const grp of NAV_GROUPS) {
      for (const item of grp.items) {
        if (
          item.title.toLowerCase().includes(q) ||
          item.keywords.toLowerCase().includes(q) ||
          grp.title.toLowerCase().includes(q)
        ) {
          out.push({ id: item.id, group: grp.title, title: item.title, keywords: item.keywords });
        }
      }
    }
    return out;
  }, [search]);

  if (!isOpen) return null;

  const uploadAsset = async (file: File, onUrl: (url: string) => void) => {
    if (getAuthToken()) {
      const up = await uploadMediaFileApi(file);
      onUrl(`/api/media/${encodeURIComponent(up.filename)}`);
    } else {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      onUrl(dataUrl);
    }
  };

  const handleImportThemeFile = async (file: File) => {
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText) as {
        name?: string;
        light?: ThemeTokens;
        dark?: ThemeTokens;
        theme?: ThemeDefinition;
      };
      const baseName =
        parsed.name || file.name.replace(/\.(onigiri|json)$/i, '').trim() || 'Tema Importado';
      const light = parsed.light || parsed.theme?.light;
      const dark = parsed.dark || parsed.theme?.dark;
      if (!light || !dark) {
        showToast('Arquivo de tema inválido (.onigiri / .json)');
        return;
      }
      const baseTheme = ONIGIRI_THEMES['Kortex'] || ONIGIRI_THEMES['Tokyo Drift'];
      const def: ThemeDefinition = {
        light: { ...baseTheme.light, ...light },
        dark: { ...baseTheme.dark, ...dark },
      };
      commit({
        ...settings,
        themeName: baseName,
        customThemes: { ...(settings.customThemes || {}), [baseName]: def },
      });
      showToast(`Tema importado: ${baseName}`);
    } catch {
      showToast('Não foi possível ler o arquivo de tema.');
    }
  };

  const handleExportCurrentTheme = () => {
    const activeDef =
      allThemes[settings.themeName] || ONIGIRI_THEMES['Kortex'] || ONIGIRI_THEMES['Tokyo Drift'];
    const payload = JSON.stringify(
      {
        name: settings.themeName,
        version: 1,
        light: activeDef.light,
        dark: activeDef.dark,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${settings.themeName.toLowerCase().replace(/\s+/g, '-')}.kortex.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Tema exportado: ${settings.themeName}`);
  };

  const activeThemeDef =
    allThemes[settings.themeName] || ONIGIRI_THEMES['Kortex'] || ONIGIRI_THEMES['Tokyo Drift'];
  const previewPalette = previewDark ? activeThemeDef.dark : activeThemeDef.light;
  const activeLangPack = getLanguagePack(settings.language);
  const langUi = activeLangPack.ui.settings;
  const getGroupTitle = (gid: string, fallback: string) =>
    langUi.groups[gid as keyof typeof langUi.groups] || fallback;
  const getPageTitle = (pid: OswPageId, fallback: string) =>
    langUi.pages[pid as keyof typeof langUi.pages] || fallback;
  const currentPageItem = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === page);
  const currentPageTitle = currentPageItem
    ? getPageTitle(currentPageItem.id, currentPageItem.title)
    : langUi.windowTitle;

  const isModalLight = settings.themeMode === 'light';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-0 sm:p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="osw-window w-full max-w-[1260px] h-[100dvh] sm:h-[92vh] rounded-none sm:rounded-[24px] flex flex-col overflow-hidden shadow-2xl border-0 sm:border sm:border-white/10"
        data-osw-light={isModalLight ? 'true' : 'false'}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Window Title Bar */}
        <div
          className="h-9 sm:h-8 px-4 flex items-center justify-between text-[12px] shrink-0 select-none"
          style={{ background: 'var(--osw-panel)', borderBottom: '1px solid var(--osw-hairline)' }}
        >
          <span className="font-medium opacity-90">{langUi.windowTitle}</span>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-6 sm:w-6 sm:h-5 rounded flex items-center justify-center hover:bg-red-500 hover:text-white transition-colors cursor-pointer"
            title="Esc"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Two-Island `.osw-shell` Body */}
        <div className="flex-1 min-h-0 p-2 sm:p-3.5 flex flex-col md:flex-row gap-2.5 sm:gap-3.5 overflow-hidden">
          {/* MOBILE TOP NAV STRIP (`< md`) */}
          <div className="md:hidden osw-island shrink-0 px-2.5 py-2 space-y-2">
            <div className="flex items-center gap-2">
              <div
                className="flex-1 h-8 px-3 rounded-full flex items-center gap-2"
                style={{ background: 'var(--osw-inset)' }}
              >
                <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--osw-fg-faint)' }} />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={langUi.searchSettings}
                  className="w-full bg-transparent border-0 outline-none text-[12px]"
                />
              </div>
              <button
                type="button"
                onClick={() => setBugReportOpen(true)}
                className="h-8 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 shrink-0"
                style={{ background: 'var(--osw-inset)', color: 'var(--osw-fg-muted)' }}
                title={langUi.reportBug}
              >
                <Info className="w-3.5 h-3.5" />
                <span>{langUi.bugsShort}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 rounded-full text-[11.5px] font-semibold shrink-0"
                style={{ background: 'var(--osw-accent)', color: 'var(--osw-accent-fg)' }}
              >
                {langUi.done}
              </button>
            </div>
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {NAV_GROUPS.flatMap((grp) => grp.items).map((item) => {
                const active = !search.trim() && page === item.id;
                const itemTitle = getPageTitle(item.id, item.title);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setPage(item.id);
                    }}
                    className="px-3 h-8 rounded-full text-[11.5px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    style={{
                      background: active ? 'var(--osw-accent-a14)' : 'var(--osw-inset)',
                      color: active ? '#ffffff' : 'var(--osw-fg-muted)',
                      fontWeight: active ? 600 : 500,
                      border: active ? '1px solid var(--osw-accent-line)' : '1px solid transparent',
                    }}
                  >
                    <span style={{ color: active ? 'var(--osw-accent)' : 'currentColor' }}>
                      {item.icon}
                    </span>
                    <span>{itemTitle}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* LEFT ISLAND: `.osw-rail` (Desktop `>= md`) */}
          <aside
            className={`hidden md:flex osw-island shrink-0 flex-col p-3.5 gap-3 transition-all duration-200 ${
              railCollapsed ? 'md:w-[70px]' : 'md:w-[244px]'
            }`}
          >
            {/* Top Search + Collapse Chevron */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRailCollapsed((v) => !v)}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--osw-inset)] transition-colors shrink-0 cursor-pointer"
                style={{ color: 'var(--osw-fg-muted)' }}
                title={railCollapsed ? 'Expand' : 'Collapse'}
              >
                {railCollapsed ? (
                  <ChevronRight className="w-4 h-4" />
                ) : (
                  <ChevronLeft className="w-4 h-4" />
                )}
              </button>

              {!railCollapsed && (
                <div
                  className="flex-1 h-8 px-3 rounded-full flex items-center gap-2"
                  style={{ background: 'var(--osw-inset)' }}
                >
                  <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--osw-fg-faint)' }} />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={langUi.search}
                    className="w-full bg-transparent border-0 outline-none text-[12px]"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      className="opacity-65 hover:opacity-100 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Simples | Avançado Segmented Switch */}
            {!railCollapsed && (
              <div
                className="grid grid-cols-2 p-1 rounded-full text-[12px]"
                style={{ background: 'var(--osw-inset)' }}
              >
                <button
                  type="button"
                  onClick={() => commit({ ...settings, settingsComplexity: 'simple' })}
                  className="py-1.5 rounded-full transition-all cursor-pointer"
                  style={{
                    background: !isAdvanced ? '#141414' : 'transparent',
                    color: !isAdvanced ? '#ffffff' : 'var(--osw-fg-muted)',
                    fontWeight: !isAdvanced ? 600 : 500,
                  }}
                >
                  {langUi.simple}
                </button>
                <button
                  type="button"
                  onClick={() => commit({ ...settings, settingsComplexity: 'advanced' })}
                  className="py-1.5 rounded-full transition-all cursor-pointer"
                  style={{
                    background: isAdvanced ? '#141414' : 'transparent',
                    color: isAdvanced ? '#ffffff' : 'var(--osw-fg-muted)',
                    fontWeight: isAdvanced ? 600 : 500,
                  }}
                >
                  {langUi.advanced}
                </button>
              </div>
            )}

            {/* Scrollable Nav Groups */}
            <nav className="flex-1 overflow-y-auto space-y-3.5 pr-0.5">
              {NAV_GROUPS.map((grp) => (
                <div key={grp.id} className="space-y-0.5">
                  {!railCollapsed && (
                    <div
                      className="px-3 pb-1 text-[10px] font-semibold tracking-[0.07em] uppercase"
                      style={{ color: 'var(--osw-fg-faint)' }}
                    >
                      {getGroupTitle(grp.id, grp.title)}
                    </div>
                  )}
                  {grp.items.map((item) => {
                    const active = !search.trim() && page === item.id;
                    const itemTitle = getPageTitle(item.id, item.title);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSearch('');
                          setPage(item.id);
                        }}
                        className={`w-full flex items-center ${
                          railCollapsed ? 'justify-center px-0' : 'gap-3 px-3'
                        } h-9 rounded-full text-[12.5px] transition-colors cursor-pointer`}
                        style={{
                          background: active ? 'var(--osw-accent-a14)' : 'transparent',
                          color: active ? '#ffffff' : 'var(--osw-fg-muted)',
                          fontWeight: active ? 600 : 500,
                        }}
                        title={itemTitle}
                      >
                        <span style={{ color: active ? 'var(--osw-accent)' : 'currentColor' }}>
                          {item.icon}
                        </span>
                        {!railCollapsed && <span className="truncate">{itemTitle}</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>

            {/* Rail Footer: Report Bugs, Autosave & Done Pill */}
            <div
              className="pt-2.5 space-y-2 shrink-0"
              style={{ borderTop: '1px solid var(--osw-hairline)' }}
            >
              {!railCollapsed && (
                <>
                  <div className="space-y-0.5 text-[12px]" style={{ color: 'var(--osw-fg-muted)' }}>
                    <button
                      type="button"
                      onClick={() => setBugReportOpen(true)}
                      className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-full hover:bg-[var(--osw-surface)] transition-colors cursor-pointer text-left"
                    >
                      <Info className="w-3.5 h-3.5" />
                      <span>{langUi.reportBug}</span>
                    </button>
                  </div>

                  <div
                    className="flex items-center gap-2 px-2 text-[11px] truncate"
                    style={{ color: 'var(--osw-fg-faint)' }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0 transition-colors"
                      style={{ background: savePulse ? '#4ade80' : 'var(--osw-fg-faint)' }}
                    />
                    <span className="truncate">
                      {savePulse ? langUi.saved : langUi.autosaveHint}
                    </span>
                  </div>
                </>
              )}

              <button type="button" onClick={onClose} className="osw-done-btn">
                {!railCollapsed && <span>{langUi.done}</span>}
                <span className="osw-done-btn-badge">
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                </span>
              </button>
            </div>
          </aside>

          {/* RIGHT ISLAND: `.osw-main` */}
          <div className="osw-island flex-1 min-w-0 flex flex-col overflow-hidden relative">
            {/* Page Title + Top-Right Sub-Tabs Header */}
            <header className="px-4 sm:px-7 pt-4 sm:pt-6 pb-3 sm:pb-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <h1 className="text-[19px] sm:text-[23px] font-semibold tracking-[-0.015em]">
                {search.trim() ? langUi.search : currentPageTitle}
              </h1>

              {!search.trim() && page === 'profile' && (
                <OswSegmented
                  compact
                  value={profileTab}
                  onChange={setProfileTab}
                  options={[
                    { value: 'picture', label: 'Foto de Perfil' },
                    { value: 'sidebar', label: 'Sidebar de Perfil' },
                    { value: 'level', label: 'Nível do perfil' },
                    { value: 'typography', label: 'Tipografia' },
                  ]}
                />
              )}

              {!search.trim() && page === 'gallery' && (
                <div
                  className="inline-flex items-center p-1 rounded-full gap-0.5 flex-wrap"
                  style={{
                    background: 'var(--osw-inset)',
                    border: '1px solid var(--osw-hairline-soft)',
                  }}
                >
                  {GALLERY_TAB_DEFS.map((gt) => {
                    const active = galleryTab === gt.id;
                    return (
                      <button
                        key={gt.id}
                        type="button"
                        onClick={() => setGalleryTab(gt.id)}
                        title={gt.label}
                        className={`h-8 rounded-full inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                          active ? 'px-3 text-[12px] font-semibold' : 'px-2.5 opacity-75 hover:opacity-100'
                        }`}
                        style={{
                          background: active ? '#151515' : 'transparent',
                          color: active ? '#ffffff' : 'var(--osw-fg-muted)',
                          boxShadow: active ? '0 1px 3px rgba(0,0,0,0.35)' : undefined,
                        }}
                      >
                        {gt.icon}
                        {active && <span>{gt.label}</span>}
                      </button>
                    );
                  })}
                </div>
              )}

              {!search.trim() && page === 'mainmenu' && (
                <OswSegmented
                  compact
                  value={mainMenuTab}
                  onChange={setMainMenuTab}
                  options={[
                    { value: 'widgets', label: 'Organizar Widgets' },
                    { value: 'background', label: 'Plano de Fundo' },
                    { value: 'stats', label: 'Estatísticas' },
                    { value: 'collection', label: 'Coleção' },
                    { value: 'heatmap', label: 'Mapa de Calor' },
                  ]}
                />
              )}

              {!search.trim() && page === 'sidebar' && (
                <OswSegmented
                  compact
                  value={sidebarTab}
                  onChange={setSidebarTab}
                  options={[
                    { value: 'layout', label: 'Plano de Fundo & Layout' },
                    { value: 'actions', label: 'Botões de Ação' },
                    { value: 'ready', label: 'Pronto para Estudar' },
                    { value: 'decks', label: 'Baralhos' },
                    { value: 'markers', label: 'Marcadores' },
                  ]}
                />
              )}

              {!search.trim() && page === 'overview' && (
                <OswSegmented
                  value={overviewTab}
                  onChange={setOverviewTab}
                  options={[
                    { value: 'background', label: 'Plano de Fundo' },
                    { value: 'style', label: 'Estilo da Visão Geral' },
                  ]}
                />
              )}

              {!search.trim() && page === 'reviewer' && (
                <OswSegmented
                  compact
                  value={reviewerTab}
                  onChange={setReviewerTab}
                  options={[
                    { value: 'background', label: 'Plano de Fundo' },
                    { value: 'dock', label: 'Barra Superior' },
                    { value: 'progress', label: 'Progresso' },
                    { value: 'buttons', label: 'Barra Inferior' },
                    { value: 'flags', label: 'Bandeiras' },
                    { value: 'notifications', label: 'Notificações' },
                  ]}
                />
              )}

              {!search.trim() && page === 'games' && (
                <OswSegmented
                  compact
                  value={gamesTab}
                  onChange={setGamesTab}
                  options={[
                    { value: 'select', label: 'Selecionar Jogos' },
                    { value: 'notifications', label: 'Notificações' },
                    { value: 'level', label: 'Nível do perfil' },
                    { value: 'typography', label: 'Tipografia' },
                  ]}
                />
              )}
            </header>

            {/* Scrollable Page Content */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-7 pb-6 sm:pb-8 space-y-5 sm:space-y-6 text-[12.5px]">
              {/* SEARCH RESULTS VIEW */}
              {search.trim() ? (
                <div className="space-y-2">
                  {searchMatches.length === 0 ? (
                    <div
                      className="p-6 rounded-2xl text-center"
                      style={{ background: 'var(--osw-surface)', color: 'var(--osw-fg-muted)' }}
                    >
                      Nenhuma configuração encontrada para &ldquo;{search}&rdquo;.
                    </div>
                  ) : (
                    searchMatches.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSearch('');
                          setPage(m.id);
                        }}
                        className="w-full p-4 rounded-2xl text-left flex items-center justify-between hover:bg-[var(--osw-surface-alt)] transition-colors cursor-pointer"
                        style={{
                          background: 'var(--osw-surface)',
                          border: '1px solid var(--osw-hairline)',
                        }}
                      >
                        <div>
                          <div className="text-[10.5px] uppercase tracking-wider opacity-60">
                            {m.group}
                          </div>
                          <div className="font-semibold text-[13.5px] mt-0.5">{m.title}</div>
                        </div>
                        <ExternalLink className="w-4 h-4 opacity-50" />
                      </button>
                    ))
                  )}
                </div>
              ) : null}

              {/* ============================================================
               * PAGE 1: PERFIL (1:1 Onigiri + Logout em Conta e Sessão + Tipografia acessível)
               * ============================================================ */}
              {!search.trim() && page === 'profile' && (
                <ProfileSettingsPage
                  tab={profileTab}
                  onSelectTab={setProfileTab}
                  settings={settings}
                  previewPalette={previewPalette}
                  previewDark={previewDark}
                  onTogglePreviewDark={() => setPreviewDark((d) => !d)}
                  onCommit={commit}
                  onUploadAsset={uploadAsset}
                  onToast={showToast}
                  isAuthenticated={isAuthenticated}
                  username={username}
                  onLogout={onLogout}
                />
              )}

              {/* ============================================================
               * PAGE 2: SINCRONIZAR
               * ============================================================ */}
              {!search.trim() && page === 'sync' && (
                <div className="space-y-5">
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
                      SERVIDOR HOMELAB & CLOUDFLARE TUNNEL
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={serverUrlDraft}
                        onChange={(e) => setServerUrlDraft(e.target.value)}
                        placeholder="https://anki.orizn.digital (ou vazio na mesma origem)"
                        className="flex-1 h-9 px-4 rounded-full outline-none"
                        style={{
                          background: 'var(--osw-inset)',
                          border: '1px solid var(--osw-hairline)',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setServerBaseUrl(serverUrlDraft);
                          showToast('URL do servidor salva!');
                        }}
                        className="px-4 h-9 rounded-full font-semibold cursor-pointer"
                        style={{ background: 'var(--osw-accent)', color: 'var(--osw-accent-fg)' }}
                      >
                        Salvar URL
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2.5 pt-1">
                      {onTriggerFullSync && (
                        <button
                          type="button"
                          onClick={onTriggerFullSync}
                          className="px-4 h-9 rounded-full inline-flex items-center gap-2 font-medium cursor-pointer"
                          style={{
                            background: 'var(--osw-inset)',
                            border: '1px solid var(--osw-hairline)',
                          }}
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Sincronizar Coleção Agora</span>
                        </button>
                      )}
                      {getAuthToken() && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await triggerServerBackupApi();
                            showToast(`Snapshot SQLite salvo: ${res.filename}`);
                          }}
                          className="px-4 h-9 rounded-full inline-flex items-center gap-2 font-medium cursor-pointer"
                          style={{
                            background: 'var(--osw-inset)',
                            border: '1px solid var(--osw-hairline)',
                          }}
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Criar Backup SQLite no Servidor</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* MANUAL ANKIWEB SYNC BRIDGE */}
                  <div
                    className="p-5 rounded-[18px] space-y-4"
                    style={{
                      background: 'var(--osw-surface)',
                      border: '1px solid var(--osw-hairline)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div
                          className="text-[10.5px] font-semibold tracking-wider uppercase"
                          style={{ color: 'var(--osw-fg-faint)' }}
                        >
                          PONTE ANKIWEB OFICIAL (SINCRONIZAÇÃO 100% MANUAL)
                        </div>
                        <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--osw-fg-muted)' }}>
                          Vincule sua conta do AnkiWeb se desejar baixar ou enviar seu progresso
                          manualmente (nunca executa sozinho para proteger o IP do servidor).
                        </div>
                      </div>
                      {ankiWebStatus?.connected && (
                        <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400">
                          Conectado: {ankiWebStatus.username}
                        </span>
                      )}
                    </div>

                    {!getAuthToken() ? (
                      <div
                        className="p-3.5 rounded-[14px] text-[12px]"
                        style={{ background: 'var(--osw-panel)', color: 'var(--osw-fg-muted)' }}
                      >
                        Entre primeiro na sua conta Orizn Academy / Homelab para habilitar a ponte
                        AnkiWeb no servidor.
                      </div>
                    ) : ankiWebStatus?.connected ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            disabled={
                              Boolean(ankiWebBusy) || (ankiWebStatus.cooldownRemainingSec || 0) > 0
                            }
                            onClick={async () => {
                              setAnkiWebBusy('pull');
                              setAnkiWebProgress('Sincronizando alterações locais pendentes...');
                              try {
                                await onBeforeAnkiWebPull?.();
                                setAnkiWebProgress('Conectando ao AnkiWeb...');
                                const res = await pullFromAnkiWebApi((phase) =>
                                  setAnkiWebProgress(phase)
                                );
                                setAnkiWebStatus(res.status);
                                onTriggerFullSync?.();
                                showToast(
                                  `AnkiWeb Baixado: ${res.imported.importedNotes} notas, ${res.imported.importedCards} cartões e ${res.imported.importedMedia} mídias!`
                                );
                              } catch (err) {
                                showToast(
                                  err instanceof Error
                                    ? err.message
                                    : 'Falha ao baixar do AnkiWeb.'
                                );
                              } finally {
                                setAnkiWebBusy('');
                                setAnkiWebProgress('');
                              }
                            }}
                            className="px-4 h-9 rounded-full inline-flex items-center gap-2 font-semibold cursor-pointer disabled:opacity-50"
                            style={{
                              background: 'var(--osw-accent)',
                              color: 'var(--osw-accent-fg)',
                            }}
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>
                              {ankiWebBusy === 'pull'
                                ? 'Baixando do AnkiWeb...'
                                : 'Baixar do AnkiWeb (Manual)'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={
                              Boolean(ankiWebBusy) || (ankiWebStatus.cooldownRemainingSec || 0) > 0
                            }
                            onClick={async () => {
                              setAnkiWebBusy('push');
                              try {
                                const res = await pushToAnkiWebApi(false);
                                setAnkiWebStatus(res.status);
                                showToast('Coleção enviada manualmente para o AnkiWeb com sucesso!');
                              } catch (err) {
                                showToast(
                                  err instanceof Error
                                    ? err.message
                                    : 'Falha ao enviar para o AnkiWeb.'
                                );
                              } finally {
                                setAnkiWebBusy('');
                              }
                            }}
                            className="px-4 h-9 rounded-full inline-flex items-center gap-2 font-semibold cursor-pointer disabled:opacity-50"
                            style={{
                              background: 'var(--osw-inset)',
                              border: '1px solid var(--osw-hairline)',
                            }}
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>
                              {ankiWebBusy === 'push'
                                ? 'Enviando ao AnkiWeb...'
                                : 'Enviar para o AnkiWeb (Manual)'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={Boolean(ankiWebBusy)}
                            onClick={async () => {
                              const st = await disconnectAnkiWebApi();
                              setAnkiWebStatus(st);
                              showToast('Conta AnkiWeb desconectada.');
                            }}
                            className="px-3.5 h-9 rounded-full inline-flex items-center gap-1.5 text-red-400 hover:bg-red-500/15 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Desvincular</span>
                          </button>
                        </div>

                        <div
                          className="text-[11px] flex flex-wrap items-center gap-3"
                          style={{ color: 'var(--osw-fg-muted)' }}
                        >
                          {ankiWebBusy === 'pull' && ankiWebProgress && (
                            <span className="text-sky-300 font-medium">{ankiWebProgress}</span>
                          )}
                          {ankiWebStatus.lastSyncAt > 0 && (
                            <span>
                              Última ação manual ({ankiWebStatus.lastDirection === 'pull' ? 'Download' : 'Upload'}):{' '}
                              {new Date(ankiWebStatus.lastSyncAt).toLocaleString('pt-BR')}
                            </span>
                          )}
                          {ankiWebStatus.cooldownRemainingSec > 0 && (
                            <span className="text-amber-300 font-medium">
                              Resfriamento Anti-Bloqueio IP: aguarde {ankiWebStatus.cooldownRemainingSec}s
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          value={ankiWebUserDraft}
                          onChange={(e) => setAnkiWebUserDraft(e.target.value)}
                          placeholder="E-mail do AnkiWeb"
                          className="h-9 px-3.5 rounded-full outline-none"
                          style={{
                            background: 'var(--osw-inset)',
                            border: '1px solid var(--osw-hairline)',
                          }}
                        />
                        <input
                          type="password"
                          value={ankiWebPassDraft}
                          onChange={(e) => setAnkiWebPassDraft(e.target.value)}
                          placeholder="Senha do AnkiWeb"
                          className="h-9 px-3.5 rounded-full outline-none"
                          style={{
                            background: 'var(--osw-inset)',
                            border: '1px solid var(--osw-hairline)',
                          }}
                        />
                        <button
                          type="button"
                          disabled={
                            ankiWebBusy === 'connect' ||
                            !ankiWebUserDraft.trim() ||
                            !ankiWebPassDraft
                          }
                          onClick={async () => {
                            setAnkiWebBusy('connect');
                            try {
                              const st = await connectAnkiWebApi(
                                ankiWebUserDraft.trim(),
                                ankiWebPassDraft
                              );
                              setAnkiWebStatus(st);
                              setAnkiWebPassDraft('');
                              showToast('Conta AnkiWeb conectada com chave criptografada!');
                            } catch (err) {
                              showToast(
                                err instanceof Error
                                  ? err.message
                                  : 'Não foi possível conectar ao AnkiWeb.'
                              );
                            } finally {
                              setAnkiWebBusy('');
                            }
                          }}
                          className="h-9 px-4 rounded-full font-semibold cursor-pointer disabled:opacity-50"
                          style={{
                            background: 'var(--osw-accent)',
                            color: 'var(--osw-accent-fg)',
                          }}
                        >
                          {ankiWebBusy === 'connect' ? 'Validando no AnkiWeb...' : 'Vincular AnkiWeb'}
                        </button>
                      </div>
                    )}
                  </div>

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
                      O QUE SINCRONIZAR DO KORTEX
                    </div>

                    <OswSegmented
                      value={settings.syncPolicy?.mode || 'everything'}
                      onChange={(mode) =>
                        commit({
                          ...settings,
                          syncPolicy: { ...settings.syncPolicy!, mode },
                        })
                      }
                      options={[
                        { value: 'everything', label: 'Tudo' },
                        { value: 'theme_only', label: 'Somente Tema' },
                        { value: 'games_only', label: 'Somente Jogos' },
                        { value: 'custom', label: 'Personalizado' },
                      ]}
                    />
                  </div>
                </div>
              )}

              {/* ============================================================
               * PAGE 3: MODOS (Focus -> Flow -> Zen + Fullscreen)
               * ============================================================ */}
              {!search.trim() && page === 'modes' && (
                <div className="space-y-3">
                  {[
                    {
                      key: 'focusMode' as const,
                      title: 'Modo Focus',
                      desc: 'Oculta saudações e distrações secundárias no Menu Principal.',
                    },
                    {
                      key: 'flowMode' as const,
                      title: 'Modo Flow',
                      desc: 'Recolhe suavemente a barra superior durante a revisão até passar o mouse.',
                    },
                    {
                      key: 'zenMode' as const,
                      title: 'Modo Zen',
                      desc: 'Oculta também os botões inferiores na revisão para estudo 100% por teclado (Espaço / 1–4).',
                    },
                    {
                      key: 'fullScreenMode' as const,
                      title: 'Modo Tela Cheia',
                      desc: 'Expande automaticamente o aplicativo em tela cheia sem bordas do navegador.',
                    },
                  ].map((m) => {
                    const on = Boolean(settings.immersion?.[m.key]);
                    return (
                      <div
                        key={m.key}
                        className="p-4 rounded-[18px] flex items-center justify-between gap-4"
                        style={{
                          background: 'var(--osw-surface)',
                          border: `1px solid ${on ? 'var(--osw-accent-line)' : 'var(--osw-hairline)'}`,
                        }}
                      >
                        <div>
                          <div className="font-semibold text-[13.5px]">{m.title}</div>
                          <div className="text-[12px] mt-0.5" style={{ color: 'var(--osw-fg-muted)' }}>
                            {m.desc}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const nextVal = !on;
                            if (m.key === 'fullScreenMode' && typeof document !== 'undefined') {
                              if (nextVal) void document.documentElement.requestFullscreen?.().catch(() => undefined);
                              else if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
                            }
                            commit({
                              ...settings,
                              immersion: { ...settings.immersion!, [m.key]: nextVal },
                            });
                          }}
                          className={`osw-sq-switch ${on ? 'is-on' : ''}`}
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {/* ============================================================
               * PAGE 4: IDIOMAS (1:1 Onigiri Preview Card + Grid)
               * ============================================================ */}
              {!search.trim() && page === 'languages' && (() => {
                const activeCode = (settings.language || 'pt-BR') as AppLanguage;
                const previewCode = hoveredLang || activeCode;
                const prevMeta = LANGUAGE_CARD_META[previewCode] || LANGUAGE_CARD_META['pt-BR'];
                return (
                  <div className="space-y-4">
                    <div
                      className="p-5 rounded-[18px] space-y-4"
                      style={{
                        background: 'var(--osw-surface)',
                        border: '1px solid var(--osw-hairline)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-4 min-w-0">
                          <div
                            className="w-14 h-14 rounded-2xl flex items-center justify-center text-xl font-bold shrink-0"
                            style={{
                              background: 'var(--osw-inset)',
                              border: '1px solid var(--osw-hairline)',
                            }}
                          >
                            {prevMeta.short}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[24px] font-semibold leading-tight truncate">
                              {prevMeta.hello}
                            </div>
                            <div className="text-[12px] mt-1" style={{ color: 'var(--osw-fg-muted)' }}>
                              {prevMeta.native} · {prevMeta.badge}
                            </div>
                          </div>
                        </div>
                        <span
                          className="px-3.5 py-1.5 rounded-full text-[11px] font-semibold tracking-wider shrink-0"
                          style={{
                            background: 'var(--osw-inset)',
                            border: '1px solid var(--osw-hairline)',
                          }}
                        >
                          {prevMeta.badge}
                        </span>
                      </div>

                      <div
                        className="pt-3.5 border-t space-y-2.5"
                        style={{ borderColor: 'var(--osw-hairline)' }}
                      >
                        <div
                          className="text-[10px] font-semibold tracking-wider uppercase"
                          style={{ color: 'var(--osw-fg-faint)' }}
                        >
                          {langUi.preview}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          {[
                            { src: 'Save', target: prevMeta.save },
                            { src: 'Search', target: prevMeta.search },
                            { src: 'Modes', target: prevMeta.modes },
                            { src: 'Themes', target: prevMeta.themes },
                          ].map((p) => (
                            <div
                              key={p.src}
                              className="px-4 h-9 rounded-full flex items-center gap-2 text-[12px]"
                              style={{
                                background: 'var(--osw-inset)',
                                border: '1px solid var(--osw-hairline)',
                              }}
                            >
                              <span style={{ color: 'var(--osw-fg-muted)' }}>{p.src}</span>
                              <span className="opacity-45">→</span>
                              <span className="font-semibold truncate">{p.target}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                      {LANGUAGE_DISPLAY_ORDER.map((code) => {
                        const meta = LANGUAGE_CARD_META[code];
                        const pack = ONIGIRI_LANGUAGES[code];
                        const selected = activeCode === code;
                        return (
                          <LanguageHoldCard
                            key={code}
                            code={code}
                            meta={meta}
                            selected={selected}
                            holdLabel={langUi.holdToApply}
                            activeLabel={langUi.activeLabel}
                            onHover={setHoveredLang}
                            onApply={() => {
                              const stockGreetings = new Set(
                                Object.values(ONIGIRI_LANGUAGES).map((p) => p.greetingDefault)
                              );
                              const nextGreeting =
                                !settings.greetingTitle || stockGreetings.has(settings.greetingTitle)
                                  ? pack.greetingDefault
                                  : settings.greetingTitle;
                              commit({
                                ...settings,
                                language: code,
                                studyNowLabel: pack.studyNow,
                                greetingTitle: nextGreeting,
                              });
                              showToast(pack.ui.settings.appliedToast);
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* ============================================================
               * PAGE 5: TEMAS (Exact Screenshot 6 layout!)
               * ============================================================ */}
              {!search.trim() && page === 'themes' && (
                <div className="space-y-7">
                  {/* 1. ESTILO DO TEMA (Onigiri | Kome (米) by Max | Shima (島)) */}
                  <section className="space-y-2.5">
                    <div
                      className="text-[10.5px] font-semibold tracking-[0.07em] uppercase"
                      style={{ color: 'var(--osw-fg-faint)' }}
                    >
                      ESTILO DO TEMA
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {(
                        [
                          {
                            id: 'classic' as UIMode,
                            name: 'Kortex',
                            credit: '',
                            desc: 'Painel de widgets flexível do Kortex',
                            watermark: <KortexWatermarkSvg />,
                          },
                          {
                            id: 'kome' as UIMode,
                            name: 'Kome (米)',
                            credit: 'by Max',
                            desc: 'Um painel de estudo calmo e focado',
                            watermark: (
                              <span className="text-[96px] font-bold leading-none select-none">
                                米
                              </span>
                            ),
                          },
                          {
                            id: 'shima' as UIMode,
                            name: 'Shima (島)',
                            credit: '',
                            desc: 'Uma ilha central para seus baralhos',
                            watermark: (
                              <svg
                                viewBox="0 0 24 24"
                                className="w-24 h-24 rotate-12"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                              >
                                <rect x="6" y="2" width="12" height="20" rx="2.5" />
                              </svg>
                            ),
                          },
                        ] as const
                      ).map((styleOpt) => {
                        const selected = settings.uiMode === styleOpt.id;
                        return (
                          <button
                            key={styleOpt.id}
                            type="button"
                            onClick={() => commit({ ...settings, uiMode: styleOpt.id })}
                            className={`osw-theme-style-card ${selected ? 'is-selected' : ''}`}
                          >
                            <span className="osw-theme-style-watermark">{styleOpt.watermark}</span>
                            <div className="relative z-10 space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="text-[15px] font-bold">{styleOpt.name}</span>
                                {styleOpt.credit && (
                                  <span
                                    className="px-2 py-0.5 rounded-full text-[10px] font-medium"
                                    style={{ background: 'var(--osw-inset)', color: 'var(--osw-fg-muted)' }}
                                  >
                                    {styleOpt.credit}
                                  </span>
                                )}
                              </div>
                              <div
                                className="text-[11.5px]"
                                style={{ color: 'var(--osw-fg-muted)' }}
                              >
                                {styleOpt.desc}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* Live Kome (米) Configuration Panel when Kome is active */}
                  {settings.uiMode === 'kome' && (
                    <KomeThemePanel
                      settings={settings}
                      previewPalette={previewPalette}
                      previewDark={previewDark}
                      onTogglePreviewDark={() => setPreviewDark((d) => !d)}
                      onCommit={commit}
                    />
                  )}

                  {/* 2. MODO DE COR */}
                  <section className="space-y-2.5">
                    <div
                      className="text-[10.5px] font-semibold tracking-[0.07em] uppercase"
                      style={{ color: 'var(--osw-fg-faint)' }}
                    >
                      MODO DE COR
                    </div>

                    <OswSegmented
                      value={settings.themeMode}
                      onChange={(m: ThemeMode) => commit({ ...settings, themeMode: m })}
                      options={[
                        { value: 'system', label: 'Sincronizar com o Anki' },
                        { value: 'light', label: 'Forçar modo claro' },
                        { value: 'dark', label: 'Forçar modo escuro' },
                      ]}
                    />
                  </section>

                  {/* 3. SEUS TEMAS (.onigiri / .json Import, Export, Reset) */}
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div
                          className="text-[10.5px] font-semibold tracking-[0.07em] uppercase"
                          style={{ color: 'var(--osw-fg-faint)' }}
                        >
                          SEUS TEMAS
                        </div>
                        <div className="text-[12px] mt-0.5" style={{ color: 'var(--osw-fg-muted)' }}>
                          Temas que você criou ou importou.
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          ref={themeImportRef}
                          type="file"
                          accept=".onigiri,.json,application/json"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleImportThemeFile(f);
                            e.currentTarget.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => themeImportRef.current?.click()}
                          className="px-3.5 h-8 rounded-full inline-flex items-center gap-1.5 text-[11.5px] font-medium hover:bg-[var(--osw-inset-hover)] cursor-pointer"
                          style={{
                            background: 'var(--osw-surface)',
                            border: '1px solid var(--osw-hairline)',
                          }}
                        >
                          <Upload className="w-3.5 h-3.5 opacity-75" />
                          <span>Importar Tema</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleExportCurrentTheme}
                          className="px-3.5 h-8 rounded-full inline-flex items-center gap-1.5 text-[11.5px] font-medium hover:bg-[var(--osw-inset-hover)] cursor-pointer"
                          style={{
                            background: 'var(--osw-surface)',
                            border: '1px solid var(--osw-hairline)',
                          }}
                        >
                          <Download className="w-3.5 h-3.5 opacity-75" />
                          <span>Exportar Tema Atual</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            commit({ ...settings, themeName: 'Tokyo Drift' });
                            showToast('Tema redefinido para Tokyo Drift');
                          }}
                          className="px-3.5 h-8 rounded-full inline-flex items-center gap-1.5 text-[11.5px] font-medium hover:bg-[var(--osw-inset-hover)] cursor-pointer"
                          style={{
                            background: 'var(--osw-surface)',
                            border: '1px solid var(--osw-hairline)',
                          }}
                        >
                          <RotateCcw className="w-3.5 h-3.5 opacity-75" />
                          <span>Redefinir Tema para o Padrão</span>
                        </button>
                      </div>
                    </div>

                    {userCustomThemesList.length === 0 ? (
                      <div
                        className="p-4 rounded-[16px] flex items-center gap-3.5"
                        style={{ border: '1px dashed var(--osw-hairline)' }}
                      >
                        <FileText className="w-5 h-5 shrink-0" style={{ color: 'var(--osw-fg-faint)' }} />
                        <div>
                          <div className="font-semibold text-[12.5px]">
                            Nenhum tema personalizado foi importado ainda.
                          </div>
                          <div className="text-[11.5px]" style={{ color: 'var(--osw-fg-muted)' }}>
                            Importe um arquivo .kortex.json / .onigiri ou exporte sua configuração atual para começar.
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
                        {userCustomThemesList.map(({ name, def }) => (
                          <ThemeHoldCard
                            key={name}
                            name={name}
                            def={def}
                            active={settings.themeName === name}
                            holdLabel={langUi.holdToApply}
                            onApply={() => {
                              commit({ ...settings, themeName: name });
                              showToast(`Tema aplicado: ${name}`);
                            }}
                            onRemove={() => {
                              const copy = { ...settings.customThemes };
                              delete copy[name];
                              commit({
                                ...settings,
                                themeName: settings.themeName === name ? 'Tokyo Drift' : settings.themeName,
                                customThemes: copy,
                              });
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </section>

                  {/* 4. TEMAS OFICIAIS (6-column 3-Wave Curved Swatch Cards with 3s Hold — Print 6) */}
                  <section className="space-y-3">
                    <div>
                      <div
                        className="text-[10.5px] font-semibold tracking-[0.07em] uppercase"
                        style={{ color: 'var(--osw-fg-faint)' }}
                      >
                        TEMAS OFICIAIS
                      </div>
                      <div className="text-[12px] mt-0.5" style={{ color: 'var(--osw-fg-muted)' }}>
                        Segure por 3 segundos sobre qualquer tema para aplicar a paleta.
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
                      {officialThemesList.map(({ name, def }) => (
                        <ThemeHoldCard
                          key={name}
                          name={name}
                          def={def}
                          active={settings.themeName === name}
                          holdLabel={langUi.holdToApply}
                          onApply={() => {
                            commit({ ...settings, themeName: name });
                            showToast(`Tema aplicado: ${name}`);
                          }}
                        />
                      ))}
                    </div>
                  </section>
                </div>
              )}

              {/* ============================================================
               * PAGE 6: GALERIA (12 Ícones Expansíveis + Imagens)
               * ============================================================ */}
              {!search.trim() && page === 'gallery' && (
                <GallerySettingsPage
                  activeTab={galleryTab}
                  settings={settings}
                  decks={decks}
                  activeThemeDef={activeThemeDef}
                  onCommit={commit}
                  onUpdateDeckIcon={onUpdateDeckIcon}
                  onUploadAsset={uploadAsset}
                  onToast={showToast}
                />
              )}

              {/* ============================================================
               * PAGE 7: MENU PRINCIPAL (5 Sub-abas com Visualização ao Vivo)
               * ============================================================ */}
              {!search.trim() && page === 'mainmenu' && (
                <MainMenuSettingsPage
                  tab={mainMenuTab}
                  settings={settings}
                  previewPalette={previewPalette}
                  previewDark={previewDark}
                  onTogglePreviewDark={() => setPreviewDark((d) => !d)}
                  onCommit={commit}
                  onUploadAsset={uploadAsset}
                  onToast={showToast}
                />
              )}

              {/* ============================================================
               * PAGE 8: BARRA LATERAL (5 Sub-abas + Marcadores)
               * ============================================================ */}
              {!search.trim() && page === 'sidebar' && (
                <SidebarSettingsPage
                  tab={sidebarTab}
                  settings={settings}
                  decks={decks}
                  previewPalette={previewPalette}
                  previewDark={previewDark}
                  onTogglePreviewDark={() => setPreviewDark((d) => !d)}
                  onCommit={commit}
                  onUploadAsset={uploadAsset}
                  onToast={showToast}
                />
              )}

              {/* ============================================================
               * PAGE 9: VISÃO GERAL (Plano de Fundo + Estilo da Visão Geral)
               * ============================================================ */}
              {!search.trim() && page === 'overview' && (
                <OverviewSettingsPage
                  tab={overviewTab}
                  settings={settings}
                  previewPalette={previewPalette}
                  previewDark={previewDark}
                  onTogglePreviewDark={() => setPreviewDark((d) => !d)}
                  onCommit={commit}
                  onUploadAsset={uploadAsset}
                />
              )}

              {/* ============================================================
               * PAGE 10: REVISOR COMPLETO (6 Sub-abas com Visualização ao Vivo)
               * ============================================================ */}
              {!search.trim() && page === 'reviewer' && (
                <ReviewerSettingsPage
                  tab={reviewerTab}
                  settings={settings}
                  previewPalette={previewPalette}
                  previewDark={previewDark}
                  onTogglePreviewDark={() => setPreviewDark((d) => !d)}
                  onCommit={commit}
                  onUploadAsset={uploadAsset}
                />
              )}

              {/* ============================================================
               * PAGE 11: CENTRAL DE ESTUDOS (1:1 Onigiri)
               * ============================================================ */}
              {!search.trim() && page === 'prep' && (
                <PrepSettingsPage
                  settings={settings}
                  previewPalette={previewPalette}
                  previewDark={previewDark}
                  onTogglePreviewDark={() => setPreviewDark((d) => !d)}
                  onCommit={commit}
                />
              )}

              {/* ============================================================
               * PAGE 12: NOTAS HASHI
               * ============================================================ */}
              {!search.trim() && page === 'hashi' && (
                <HashiSettingsPage
                  settings={settings}
                  previewPalette={previewPalette}
                  previewDark={previewDark}
                  onTogglePreviewDark={() => setPreviewDark((d) => !d)}
                  onCommit={commit}
                />
              )}

              {/* ============================================================
               * PAGE 13: POMODORO DEDICADO
               * ============================================================ */}
              {!search.trim() && page === 'pomodoro' && (
                <PomodoroSettingsPage
                  settings={settings}
                  previewPalette={previewPalette}
                  previewDark={previewDark}
                  onTogglePreviewDark={() => setPreviewDark((d) => !d)}
                  onCommit={commit}
                  onUploadAsset={uploadAsset}
                  onToast={showToast}
                />
              )}

              {/* ============================================================
               * PAGE 14: JOGOS ONIGIRI (Nook, Onigimon, Combo, Nível & Tipografia)
               * ============================================================ */}
              {!search.trim() && page === 'games' && (
                <div className="space-y-5">
                  {gamesTab === 'select' && (
                    <div
                      className="p-5 rounded-[18px] space-y-4"
                      style={{
                        background: 'var(--osw-surface)',
                        border: '1px solid var(--osw-hairline)',
                      }}
                    >
                      <div
                        className="p-3.5 rounded-[14px] flex items-center justify-between gap-3"
                        style={{ background: 'var(--osw-panel)' }}
                      >
                        <div>
                          <div className="font-semibold">Ativar Hub de Gamificação Kortex</div>
                          <div className="text-[11.5px]" style={{ color: 'var(--osw-fg-muted)' }}>
                            Nook Level, Loja Taiyaki, Onigimon (equipe 6x), Hexagon Land e Missões Diárias.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            commit({
                              ...settings,
                              gamification: {
                                ...settings.gamification,
                                enabled: !settings.gamification.enabled,
                              },
                            })
                          }
                          className={`osw-sq-switch ${settings.gamification.enabled ? 'is-on' : ''}`}
                        />
                      </div>

                      <div
                        className="p-3.5 rounded-[14px] flex items-center justify-between gap-3"
                        style={{ background: 'var(--osw-panel)' }}
                      >
                        <div>
                          <div className="font-semibold">Combo de Foco no Revisor (Multiplicador XP)</div>
                          <div className="text-[11.5px]" style={{ color: 'var(--osw-fg-muted)' }}>
                            Sequências de Bom/Fácil concedem até 1.5x XP extra e desbloqueiam conquistas.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            commit({
                              ...settings,
                              gamification: {
                                ...settings.gamification,
                                focusComboEnabled: settings.gamification.focusComboEnabled === false,
                              },
                            })
                          }
                          className={`osw-sq-switch ${settings.gamification.focusComboEnabled !== false ? 'is-on' : ''}`}
                        />
                      </div>

                      <div
                        className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
                        style={{ background: 'var(--osw-panel)' }}
                      >
                        <span>HUD Onigimon no Revisor</span>
                        <OswSegmented
                          value={settings.gamification.reviewerHudMode || 'minimal'}
                          onChange={(v) =>
                            commit({
                              ...settings,
                              gamification: { ...settings.gamification, reviewerHudMode: v },
                            })
                          }
                          options={[
                            { value: 'off', label: 'Desligado' },
                            { value: 'minimal', label: 'Minimalista' },
                            { value: 'battle', label: 'Batalha RPG' },
                          ]}
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <OswSlider
                          label="Focus Dango — Mínimo de Cartões"
                          value={settings.gamification.focusDangoMinCards || 20}
                          min={5}
                          max={200}
                          step={5}
                          suffix=" cartões"
                          onChange={(v) =>
                            commit({
                              ...settings,
                              gamification: { ...settings.gamification, focusDangoMinCards: v },
                            })
                          }
                        />
                        <OswSlider
                          label="Focus Dango — Mínimo de Minutos"
                          value={settings.gamification.focusDangoMinMinutes ?? 0}
                          min={0}
                          max={90}
                          step={5}
                          suffix=" min"
                          onChange={(v) =>
                            commit({
                              ...settings,
                              gamification: { ...settings.gamification, focusDangoMinMinutes: v },
                            })
                          }
                        />
                      </div>
                    </div>
                  )}

                  {gamesTab === 'notifications' && (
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
                        NOTIFICAÇÕES DE GAMIFICAÇÃO
                      </div>
                      <div
                        className="p-3.5 rounded-[14px] flex items-center justify-between gap-3"
                        style={{ background: 'var(--osw-panel)' }}
                      >
                        <div>
                          <div className="font-semibold">Notificações do Mascote Mochi</div>
                          <div className="text-[11.5px]" style={{ color: 'var(--osw-fg-muted)' }}>
                            Exibe lembretes motivacionais e recompensas durante suas revisões.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            commit({
                              ...settings,
                              gamification: {
                                ...settings.gamification,
                                mochiEnabled: !settings.gamification.mochiEnabled,
                              },
                            })
                          }
                          className={`osw-sq-switch ${settings.gamification.mochiEnabled ? 'is-on' : ''}`}
                        />
                      </div>
                      <OswSlider
                        label="Intervalo de Mensagens do Mochi"
                        value={settings.gamification.mochiInterval || 15}
                        min={5}
                        max={60}
                        step={5}
                        suffix=" cartões"
                        onChange={(v) =>
                          commit({
                            ...settings,
                            gamification: { ...settings.gamification, mochiInterval: v },
                          })
                        }
                      />
                    </div>
                  )}

                  {gamesTab === 'level' && (
                    <ProfileLevelPanel
                      settings={settings}
                      previewPalette={previewPalette}
                      previewDark={previewDark}
                      onTogglePreviewDark={() => setPreviewDark((d) => !d)}
                      onCommit={commit}
                      onToast={showToast}
                    />
                  )}

                  {gamesTab === 'typography' && (
                    <ProfileTypographyPanel
                      settings={settings}
                      previewPalette={previewPalette}
                      previewDark={previewDark}
                      onTogglePreviewDark={() => setPreviewDark((d) => !d)}
                      onCommit={commit}
                      defaultScope="notifications"
                    />
                  )}
                </div>
              )}

              {/* ============================================================
               * PAGE 15: MENSAGENS DO MOCHI DEDICADA
               * ============================================================ */}
              {!search.trim() && page === 'mochi' && (
                <MochiMessagesSettingsPage
                  settings={settings}
                  previewPalette={previewPalette}
                  previewDark={previewDark}
                  onTogglePreviewDark={() => setPreviewDark((d) => !d)}
                  onCommit={commit}
                  onUploadAsset={uploadAsset}
                  onToast={showToast}
                />
              )}

              {/* ============================================================
               * PAGE 16: CONFIGURAÇÕES DO CELULAR (MOBILE APP)
               * ============================================================ */}
              {!search.trim() && page === 'mobile' && (
                <MobileSettingsView
                  settings={settings}
                  notes={notes}
                  onSave={commit}
                  onToast={showToast}
                />
              )}

              {/* ============================================================
               * PAGE 17: CONFIGURAÇÕES DO COMPUTADOR (DESKTOP APP)
               * ============================================================ */}
              {!search.trim() && page === 'desktop' && (() => {
                const desk: DesktopAppSettings = {
                  ...createDefaultDesktopSettings(),
                  ...(settings.desktopSettings || {}),
                };
                const patchDesk = (p: Partial<DesktopAppSettings>) =>
                  commit({ ...settings, desktopSettings: { ...desk, ...p } });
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
                            <div className="font-bold text-sm">App para Computador (Windows, macOS & Linux)</div>
                            <div className="text-[11.5px]" style={{ color: 'var(--osw-fg-muted)' }}>
                              Motor nativo Tauri v2 leve (~15 MB) com bandeja do sistema, offline total e suporte a arquivos .apkg.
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
                        {[
                          {
                            key: 'minimizeToTray' as const,
                            title: 'Minimizar para a Bandeja do Sistema (System Tray)',
                            desc: 'Mantém o Kortex pronto em segundo plano ao fechar a janela.',
                          },
                          {
                            key: 'launchAtStartup' as const,
                            title: 'Iniciar com o Sistema Operacional',
                            desc: 'Abre silenciosamente na bandeja quando você liga o computador.',
                          },
                          {
                            key: 'autoSyncOnLaunch' as const,
                            title: 'Sincronizar Automaticamente ao Abrir',
                            desc: 'Baixa suas revisões feitas no celular assim que o app desktop inicia.',
                          },
                          {
                            key: 'autoSyncOnClose' as const,
                            title: 'Sincronizar ao Fechar o App',
                            desc: 'Envia todas as revisões pendentes antes de encerrar o aplicativo.',
                          },
                          {
                            key: 'localBackupBeforeSync' as const,
                            title: 'Backup Automático Antes de Sincronização Completa',
                            desc: 'Cria ponto de restauração seguro antes de sobrescrever coleções.',
                          },
                        ].map((row) => (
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
                              onClick={() => patchDesk({ [row.key]: !desk[row.key] })}
                              className={`osw-sq-switch ${desk[row.key] ? 'is-on' : ''}`}
                            />
                          </div>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                        <div className="p-3.5 rounded-[14px] space-y-1.5" style={{ background: 'var(--osw-panel)' }}>
                          <div className="text-xs font-semibold">Atalho Global (Adicionar Cartão Rápido)</div>
                          <input
                            type="text"
                            value={desk.globalQuickAddShortcut}
                            onChange={(e) => patchDesk({ globalQuickAddShortcut: e.target.value })}
                            className="oni-input w-full px-3 py-2 text-xs font-mono"
                            placeholder="Ctrl+Shift+A"
                          />
                        </div>
                        <div className="p-3.5 rounded-[14px] space-y-2" style={{ background: 'var(--osw-panel)' }}>
                          <div className="flex items-center justify-between text-xs font-semibold">
                            <span>Zoom da Janela Desktop</span>
                            <span>{desk.windowZoomPct}%</span>
                          </div>
                          <input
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
              })()}
            </div>

            {/* Bottom Floating Toast inside `.osw-main` */}
            {toastMsg && (
              <div
                className="absolute bottom-5 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full text-[12px] font-semibold shadow-xl pointer-events-none"
                style={{ background: 'var(--osw-fg)', color: 'var(--osw-panel)' }}
              >
                {toastMsg}
              </div>
            )}
          </div>
        </div>
      </div>

      <BugReportModal
        isOpen={bugReportOpen}
        onClose={() => setBugReportOpen(false)}
        onToast={showToast}
      />
    </div>
  );
};
