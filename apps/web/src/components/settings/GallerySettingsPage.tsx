import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart2,
  BarChart3,
  CalendarClock,
  FileText,
  Gamepad2,
  Image as ImageIcon,
  Layout,
  MessageCircle,
  Moon,
  Plus,
  RotateCcw,
  Sidebar as SidebarIcon,
  Sparkles,
  Sun,
  Timer,
  Trash2,
  Type,
  User,
} from 'lucide-react';
import {
  ONIGIRI_THEMES,
  ONIGIRI_WALLPAPER_PRESETS,
  type Deck,
  type GalleryAssetFolderId,
  type GalleryAssetItem,
  type ThemeDefinition,
  type ThemeTokens,
  type UserSettings,
} from '@kortex/shared';
import { resolveMediaUrl } from '../../lib/apiClient.js';
import { OswSlider } from './OswControls.js';

export type GalleryTabId =
  | 'perfil'
  | 'menu'
  | 'sidebar'
  | 'overview'
  | 'reviewer'
  | 'prep'
  | 'hashi'
  | 'pomodoro'
  | 'games'
  | 'onigimon'
  | 'mochi'
  | 'images';

export const GALLERY_TAB_DEFS: Array<{
  id: GalleryTabId;
  label: string;
  icon: React.ReactNode;
}> = [
  { id: 'perfil', label: 'Perfil', icon: <User className="w-3.5 h-3.5" /> },
  { id: 'menu', label: 'Menu Principal', icon: <Layout className="w-3.5 h-3.5" /> },
  { id: 'sidebar', label: 'Barra Lateral', icon: <SidebarIcon className="w-3.5 h-3.5" /> },
  { id: 'overview', label: 'Visão Geral', icon: <BarChart2 className="w-3.5 h-3.5" /> },
  { id: 'reviewer', label: 'Revisor', icon: <FileText className="w-3.5 h-3.5" /> },
  { id: 'prep', label: 'Central de Estudos', icon: <CalendarClock className="w-3.5 h-3.5" /> },
  { id: 'hashi', label: 'Notas Hashi', icon: <BarChart3 className="w-3.5 h-3.5" /> },
  { id: 'pomodoro', label: 'Pomodoro', icon: <Timer className="w-3.5 h-3.5" /> },
  { id: 'games', label: 'Jogos', icon: <Gamepad2 className="w-3.5 h-3.5" /> },
  { id: 'onigimon', label: 'Onigimon', icon: <Sparkles className="w-3.5 h-3.5" /> },
  { id: 'mochi', label: 'Mensagens do Mochi', icon: <MessageCircle className="w-3.5 h-3.5" /> },
  { id: 'images', label: 'Galeria de Imagens', icon: <ImageIcon className="w-3.5 h-3.5" /> },
];

interface ColorCardToken {
  key: `--${string}`;
  title: string;
  subtitle: string;
  tab: Exclude<GalleryTabId, 'images'>;
  defaultLight: string;
  defaultDark: string;
  singleSwatch?: boolean;
}

const GALLERY_COLOR_CARDS: ColorCardToken[] = [
  // PERFIL (Print 1: 8 cards)
  { key: '--profile-bg-primary', title: 'Fundo do perfil', subtitle: 'Cor', tab: 'perfil', defaultLight: '#D5DBE8', defaultDark: '#1E315A' },
  { key: '--profile-bg-secondary', title: 'Fundo do perfil', subtitle: 'Segunda cor', tab: 'perfil', defaultLight: '#C8CDD8', defaultDark: '#2A3C6A' },
  { key: '--fg', title: 'Aparência do nome do perfil', subtitle: 'Cor', tab: 'perfil', defaultLight: '#2F4B8A', defaultDark: '#F7F2E9' },
  { key: '--accent-color', title: 'Aparência do nome do perfil', subtitle: 'Cor', tab: 'perfil', defaultLight: '#2F4B8A', defaultDark: '#5F7BC2' },
  { key: '--profile-ring-color', title: 'Cor do anel', subtitle: 'Cor', tab: 'perfil', defaultLight: '#2F4B8A', defaultDark: '#5F7BC2' },
  { key: '--profile-pic-color', title: 'Foto de Perfil', subtitle: 'Cor', tab: 'perfil', defaultLight: '#2F4B8A', defaultDark: '#5F7BC2' },
  { key: '--profile-pic-icon', title: 'Foto de Perfil', subtitle: 'Cor do ícone', tab: 'perfil', defaultLight: '#FFFFFF', defaultDark: '#111827' },
  { key: '--profile-badge-bg', title: 'Fundo da Barra de Perfil', subtitle: 'Cor', tab: 'perfil', defaultLight: '#C8CDD8', defaultDark: '#2A3C6A' },

  // MENU PRINCIPAL (Print 2: 20+ cards)
  { key: '--widget-organizer-accent', title: 'Organizar widgets', subtitle: 'Cor', tab: 'menu', defaultLight: '#FFFFFF', defaultDark: '#FFFFFF', singleSwatch: true },
  { key: '--canvas-inset', title: 'Organizar widgets', subtitle: 'Cor', tab: 'menu', defaultLight: '#C8CDD8', defaultDark: '#1E315A' },
  { key: '--border', title: 'Organizar widgets', subtitle: 'Cor da borda', tab: 'menu', defaultLight: '#DBD5CA', defaultDark: '#3B4E7A' },
  { key: '--bg', title: 'Fundo', subtitle: 'Cor', tab: 'menu', defaultLight: '#D5DBE8', defaultDark: '#1E315A' },
  { key: '--stats-box-bg', title: 'Widgets de Estatísticas', subtitle: 'Fundo da caixa', tab: 'menu', defaultLight: '#C8CDD8', defaultDark: '#2A3C6A' },
  { key: '--stats-box-border', title: 'Widgets de Estatísticas', subtitle: 'Cor da borda', tab: 'menu', defaultLight: '#DBD5CA', defaultDark: '#3B4E7A' },
  { key: '--fg-subtle', title: 'Widgets de Estatísticas', subtitle: 'Cor do rótulo', tab: 'menu', defaultLight: '#5F74A8', defaultDark: '#C9D1E4' },
  { key: '--stats-value-fg', title: 'Widgets de Estatísticas', subtitle: 'Cor do valor', tab: 'menu', defaultLight: '#2F4B8A', defaultDark: '#F7F2E9' },
  { key: '--stats-studied-color', title: 'Widgets de Estatísticas', subtitle: 'Cor de estudados', tab: 'menu', defaultLight: '#2F4B8A', defaultDark: '#5F7BC2' },
  { key: '--stats-time-color', title: 'Widgets de Estatísticas', subtitle: 'Cor do tempo', tab: 'menu', defaultLight: '#43289A', defaultDark: '#A07CEE' },
  { key: '--stats-pace-color', title: 'Widgets de Estatísticas', subtitle: 'Cor do ritmo', tab: 'menu', defaultLight: '#217B8B', defaultDark: '#48BED2' },
  { key: '--stats-retention-color', title: 'Widgets de Estatísticas', subtitle: 'Cor da retenção', tab: 'menu', defaultLight: '#8F214C', defaultDark: '#DC618E' },
  { key: '--star-color', title: 'Widgets de Estatísticas', subtitle: 'Cor da estrela de retenção', tab: 'menu', defaultLight: '#8F214C', defaultDark: '#DC618E' },
  { key: '--empty-star-color', title: 'Widgets de Estatísticas', subtitle: 'Cor da estrela vazia de retenção', tab: 'menu', defaultLight: '#5F74A8', defaultDark: '#C9D1E4' },
  { key: '--deck-stats-bg', title: 'Estatísticas do Baralho', subtitle: 'Fundo da caixa', tab: 'menu', defaultLight: '#C8CDD8', defaultDark: '#2A3C6A' },
  { key: '--deck-stats-border', title: 'Estatísticas do Baralho', subtitle: 'Cor da borda', tab: 'menu', defaultLight: '#DBD5CA', defaultDark: '#3B4E7A' },
  { key: '--deck-stats-progress', title: 'Estatísticas do Baralho', subtitle: 'Cor de Em Andamento', tab: 'menu', defaultLight: '#2F4B8A', defaultDark: '#5F7BC2' },
  { key: '--deck-stats-mature', title: 'Estatísticas do Baralho', subtitle: 'Cor de Dominado', tab: 'menu', defaultLight: '#2F4B8A', defaultDark: '#5F7BC2' },
  { key: '--deck-stats-total', title: 'Estatísticas do Baralho', subtitle: 'Cor do Total', tab: 'menu', defaultLight: '#2F4B8A', defaultDark: '#F7F2E9' },
  { key: '--heatmap-color', title: 'Mapa de Calor', subtitle: 'Cor estudada', tab: 'menu', defaultLight: '#3B82F6', defaultDark: '#5F7BC2' },
  { key: '--heatmap-color-zero', title: 'Mapa de Calor', subtitle: 'Cor vazia', tab: 'menu', defaultLight: '#C8CDD8', defaultDark: '#2A3C6A' },

  // BARRA LATERAL
  { key: '--sidebar-bg', title: 'Barra Lateral', subtitle: 'Fundo da ilha', tab: 'sidebar', defaultLight: '#FFFFFF', defaultDark: '#171822' },
  { key: '--icon-color', title: 'Ícones de Baralhos', subtitle: 'Cor padrão', tab: 'sidebar', defaultLight: '#5F74A8', defaultDark: '#8E95AE' },
  { key: '--icon-color-filtered', title: 'Baralho Filtrado', subtitle: 'Cor do ícone', tab: 'sidebar', defaultLight: '#0284C7', defaultDark: '#89B4FA' },
  { key: '--new-bubble-bg', title: 'Pílula de Cartões Novos', subtitle: 'Fundo', tab: 'sidebar', defaultLight: '#3B82F6', defaultDark: '#4068B8' },
  { key: '--learn-bubble-bg', title: 'Pílula em Aprendizagem', subtitle: 'Fundo', tab: 'sidebar', defaultLight: '#7E5782', defaultDark: '#704358' },
  { key: '--review-bubble-bg', title: 'Pílula de Revisões', subtitle: 'Fundo', tab: 'sidebar', defaultLight: '#3E7275', defaultDark: '#366B66' },
  { key: '--highlight-bg', title: 'Hover na Árvore', subtitle: 'Fundo', tab: 'sidebar', defaultLight: '#E2E8F0', defaultDark: '#26293C' },

  // VISÃO GERAL
  { key: '--overview-cta-bg', title: 'Botão Estudar Agora', subtitle: 'Fundo', tab: 'overview', defaultLight: '#2563EB', defaultDark: '#89B4FA' },
  { key: '--overview-new-count', title: 'Contador: Nova', subtitle: 'Cor da pílula', tab: 'overview', defaultLight: '#3B82F6', defaultDark: '#4068B8' },
  { key: '--overview-learn-count', title: 'Contador: Aprendendo', subtitle: 'Cor da pílula', tab: 'overview', defaultLight: '#7E5782', defaultDark: '#704358' },
  { key: '--overview-review-count', title: 'Contador: Para revisar', subtitle: 'Cor da pílula', tab: 'overview', defaultLight: '#3E7275', defaultDark: '#366B66' },

  // REVISOR
  { key: '--reviewer-again', title: 'Resposta: Errei', subtitle: 'Cor do botão', tab: 'reviewer', defaultLight: '#EF4444', defaultDark: '#F87171' },
  { key: '--reviewer-hard', title: 'Resposta: Difícil', subtitle: 'Cor do botão', tab: 'reviewer', defaultLight: '#F59E0B', defaultDark: '#FBBF24' },
  { key: '--reviewer-good', title: 'Resposta: Bom', subtitle: 'Cor do botão', tab: 'reviewer', defaultLight: '#22C55E', defaultDark: '#4ADE80' },
  { key: '--reviewer-easy', title: 'Resposta: Fácil', subtitle: 'Cor do botão', tab: 'reviewer', defaultLight: '#0EA5E9', defaultDark: '#38BDF8' },

  // CENTRAL DE ESTUDOS
  { key: '--tools-accent', title: 'Planos de Estudo', subtitle: 'Cor de destaque', tab: 'prep', defaultLight: '#2563EB', defaultDark: '#89B4FA' },
  { key: '--prep-card-bg', title: 'Planos de Estudo', subtitle: 'Fundo do card', tab: 'prep', defaultLight: '#E5E7EB', defaultDark: '#2A3C6A' },

  // NOTAS HASHI
  { key: '--hashi-paper-bg', title: 'Caderno Hashi', subtitle: 'Cor do papel', tab: 'hashi', defaultLight: '#FFFDF7', defaultDark: '#1E2233' },
  { key: '--hashi-paper-fg', title: 'Caderno Hashi', subtitle: 'Cor do texto', tab: 'hashi', defaultLight: '#1E293B', defaultDark: '#E6EAF6' },

  // POMODORO
  { key: '--pomo-bg', title: 'Ilha Pomodoro', subtitle: 'Fundo', tab: 'pomodoro', defaultLight: '#FFFFFF', defaultDark: '#1C1F2E' },
  { key: '--pomo-accent', title: 'Ilha Pomodoro', subtitle: 'Cor de destaque', tab: 'pomodoro', defaultLight: '#2563EB', defaultDark: '#89B4FA' },
  { key: '--pomo-digits', title: 'Dígitos Pomodoro', subtitle: 'Cor', tab: 'pomodoro', defaultLight: '#111827', defaultDark: '#F8FAFC' },

  // JOGOS
  { key: '--games-gold', title: 'Moedas Taiyaki', subtitle: 'Cor de destaque', tab: 'games', defaultLight: '#D97706', defaultDark: '#FBBF24' },
  { key: '--games-hex-accent', title: 'Hexagon Land', subtitle: 'Cor do painel', tab: 'games', defaultLight: '#059669', defaultDark: '#34D399' },

  // ONIGIMON
  { key: '--onigimon-hp', title: 'Barra de HP Onigimon', subtitle: 'Cor', tab: 'onigimon', defaultLight: '#16A34A', defaultDark: '#4ADE80' },
  { key: '--onigimon-xp', title: 'Barra de XP Onigimon', subtitle: 'Cor', tab: 'onigimon', defaultLight: '#2563EB', defaultDark: '#60A5FA' },

  // MENSAGENS DO MOCHI
  { key: '--mochi-fg', title: 'Texto do Mochi', subtitle: 'Cor', tab: 'mochi', defaultLight: '#1F2937', defaultDark: '#F8FAFC' },
  { key: '--mochi-bg', title: 'Cartão do Mochi', subtitle: 'Fundo', tab: 'mochi', defaultLight: '#FEF3C7', defaultDark: '#26293C' },
];

const IMAGE_FOLDER_SECTIONS: Array<{
  id: GalleryAssetFolderId;
  label: string;
  accept: string;
  uploadLabel: string;
}> = [
  { id: 'profile_avatars', label: 'Fotos de Perfil', accept: 'image/*', uploadLabel: '+ Importar Imagem' },
  { id: 'profile_banners', label: 'Fundos de Perfil', accept: 'image/*', uploadLabel: '+ Importar Imagem' },
  { id: 'menu_backgrounds', label: 'Menu principal | Imagens do Overviewer', accept: 'image/*', uploadLabel: '+ Importar Imagem' },
  { id: 'sidebar_backgrounds', label: 'Fundos da Barra Lateral', accept: 'image/*', uploadLabel: '+ Importar Imagem' },
  { id: 'reviewer_backgrounds', label: 'Fundos do Revisor', accept: 'image/*', uploadLabel: '+ Importar Imagem' },
  { id: 'reviewer_bar_backgrounds', label: 'Fundos da Barra do Revisor', accept: 'image/*', uploadLabel: '+ Importar Imagem' },
  { id: 'toolbar_backgrounds', label: 'Toolbar Backgrounds', accept: 'image/*', uploadLabel: '+ Importar Imagem' },
  { id: 'deck_icons', label: 'Ícones de Baralhos', accept: 'image/*', uploadLabel: '+ Importar Ícone' },
  { id: 'fonts', label: 'Fontes Personalizadas', accept: '.woff2,.woff,.ttf,.otf,font/*', uploadLabel: '+ Importar Fonte' },
];

const BUILTIN_DECK_ICONS = ['📘', '🇬🇧', '🇯🇵', '🧬', '⚕️', '💻', '📐', '🎨', '🏛️', '⚡', '🌸', '⛩️'];

const BUILTIN_FONTS = [
  { name: 'Poppins (Padrão Kortex)', family: "'Poppins', system-ui, sans-serif" },
  { name: 'Inter UI', family: "'Inter', system-ui, sans-serif" },
  { name: 'Nunito Rounded', family: "'Nunito', system-ui, sans-serif" },
  { name: 'JetBrains Mono', family: "'JetBrains Mono', monospace" },
  { name: 'Editorial Serif', family: "'Georgia', serif" },
];

interface GallerySettingsPageProps {
  activeTab: GalleryTabId;
  settings: UserSettings;
  decks: Deck[];
  activeThemeDef: ThemeDefinition;
  onCommit: (next: UserSettings) => void;
  onUpdateDeckIcon?: (deck: Deck, icon: string) => void;
  onUploadAsset: (file: File, onUrl: (url: string) => void) => Promise<void>;
  onToast: (msg: string) => void;
}

export const GallerySettingsPage: React.FC<GallerySettingsPageProps> = ({
  activeTab,
  settings,
  decks,
  activeThemeDef,
  onCommit,
  onUpdateDeckIcon,
  onUploadAsset,
  onToast,
}) => {
  const [targetDeckId, setTargetDeckId] = useState<string>(() => decks[0]?.id || '');

  useEffect(() => {
    const fontAssets = (settings.galleryAssets || []).filter((a) => a.folder === 'fonts');
    for (const fa of fontAssets) {
      const cleanFamily = `OnigiriCustom_${fa.id}`;
      if (typeof FontFace !== 'undefined') {
        const face = new FontFace(cleanFamily, `url("${resolveMediaUrl(fa.url)}")`);
        void face
          .load()
          .then((loaded) => {
            document.fonts.add(loaded);
          })
          .catch(() => {});
      }
    }
  }, [settings.galleryAssets]);

  const baseOfficialName = settings.themeName.replace(/ \(Custom\)$/, '');
  const officialBaseDef = ONIGIRI_THEMES[baseOfficialName] || ONIGIRI_THEMES['Tokyo Drift'];

  const setTokenColor = (key: `--${string}`, mode: 'light' | 'dark', hex: string) => {
    const customName = settings.customThemes[settings.themeName]
      ? settings.themeName
      : `${settings.themeName} (Custom)`;
    const existing = settings.customThemes[customName] || {
      light: { ...activeThemeDef.light },
      dark: { ...activeThemeDef.dark },
    };
    const nextSettings: UserSettings = {
      ...settings,
      themeName: customName,
      customThemes: {
        ...settings.customThemes,
        [customName]: {
          ...existing,
          [mode]: {
            ...existing[mode],
            [key]: hex,
          },
        },
      },
    };
    if (
      key === '--reviewer-again' ||
      key === '--reviewer-hard' ||
      key === '--reviewer-good' ||
      key === '--reviewer-easy'
    ) {
      const mapKey =
        key === '--reviewer-again'
          ? 'again'
          : key === '--reviewer-hard'
            ? 'hard'
            : key === '--reviewer-good'
              ? 'good'
              : 'easy';
      nextSettings.reviewerStyle = {
        ...settings.reviewerStyle!,
        customButtonColors: {
          ...settings.reviewerStyle!.customButtonColors,
          [mapKey]: hex,
        },
      };
    }
    onCommit(nextSettings);
  };

  const resetSingleToken = (key: `--${string}`, defLight: string, defDark: string) => {
    const customName = settings.themeName;
    if (!settings.customThemes[customName]) return;
    const cur = settings.customThemes[customName];
    onCommit({
      ...settings,
      customThemes: {
        ...settings.customThemes,
        [customName]: {
          light: { ...cur.light, [key]: officialBaseDef.light[key] || defLight },
          dark: { ...cur.dark, [key]: officialBaseDef.dark[key] || defDark },
        },
      },
    });
    onToast('Cor restaurada para o padrão do tema');
  };

  const applyAssetToFolder = (
    folder: GalleryAssetFolderId,
    url: string,
    name: string,
    assetId?: string
  ) => {
    if (folder === 'profile_avatars') {
      onCommit({
        ...settings,
        profile: { ...settings.profile!, avatarMode: 'image', avatarUrl: url },
      });
      onToast(`Foto de perfil aplicada: ${name}`);
    } else if (folder === 'profile_banners') {
      onCommit({
        ...settings,
        profile: { ...settings.profile!, bannerUrl: url },
      });
      onToast(`Capa de perfil aplicada: ${name}`);
    } else if (folder === 'menu_backgrounds') {
      onCommit({
        ...settings,
        wallpaperDark: url,
        wallpaperLight: url,
        menuStyle: { ...settings.menuStyle!, backgroundMode: 'image' },
      });
      onToast(`Fundo aplicado ao Menu Principal: ${name}`);
    } else if (folder === 'sidebar_backgrounds') {
      onCommit({
        ...settings,
        sidebarStyle: {
          ...settings.sidebarStyle!,
          syncBackground: false,
          customBgImage: url,
        },
      });
      onToast(`Fundo aplicado à Barra Lateral: ${name}`);
    } else if (folder === 'overview_backgrounds') {
      onCommit({
        ...settings,
        overviewStyle: {
          ...settings.overviewStyle!,
          syncBackgroundWithMenu: false,
          backgroundMode: 'image',
          customBackground: url,
        },
      });
      onToast(`Fundo aplicado à Visão Geral: ${name}`);
    } else if (folder === 'reviewer_backgrounds' || folder === 'reviewer_bar_backgrounds' || folder === 'toolbar_backgrounds') {
      onCommit({
        ...settings,
        reviewerStyle: {
          ...settings.reviewerStyle!,
          bgMode: 'image',
          customBackground: url,
        },
      });
      onToast(`Fundo aplicado ao Revisor: ${name}`);
    } else if (folder === 'deck_icons') {
      const target = decks.find((d) => d.id === targetDeckId) || decks[0];
      if (!target || !onUpdateDeckIcon) {
        onToast('Crie um baralho primeiro para aplicar um ícone.');
        return;
      }
      onUpdateDeckIcon(target, url);
      onToast(`Ícone aplicado ao baralho "${target.name}"!`);
    } else if (folder === 'fonts') {
      const family = assetId ? `'OnigiriCustom_${assetId}', system-ui, sans-serif` : url;
      onCommit({
        ...settings,
        typography: {
          ...settings.typography!,
          mainFont: family,
          titleFont: family,
        },
      });
      onToast(`Fonte principal alterada para: ${name}`);
    }
  };

  const handleImportIntoFolder = async (folder: GalleryAssetFolderId, file: File) => {
    await onUploadAsset(file, (uploadedUrl) => {
      const item: GalleryAssetItem = {
        id: `ast_${Date.now().toString(36)}`,
        folder,
        name: file.name,
        url: uploadedUrl,
        addedAt: Date.now(),
      };
      onCommit({
        ...settings,
        galleryAssets: [item, ...(settings.galleryAssets || [])],
      });
      onToast(`Arquivo importado em "${IMAGE_FOLDER_SECTIONS.find((f) => f.id === folder)?.label}"`);
    });
  };

  const deleteUserAsset = (id: string) => {
    onCommit({
      ...settings,
      galleryAssets: (settings.galleryAssets || []).filter((a) => a.id !== id),
    });
    onToast('Arquivo removido da Galeria');
  };

  const visibleCards = useMemo(
    () => (activeTab === 'images' ? [] : GALLERY_COLOR_CARDS.filter((c) => c.tab === activeTab)),
    [activeTab]
  );

  if (activeTab !== 'images') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {visibleCards.map((card, idx) => {
            const lightVal = activeThemeDef.light[card.key] || card.defaultLight;
            const darkVal = activeThemeDef.dark[card.key] || card.defaultDark;
            return (
              <div
                key={`${card.key}-${idx}`}
                className="group relative p-2.5 rounded-[16px] flex flex-col gap-2.5 transition-colors hover:bg-[var(--osw-surface-alt)]"
                style={{
                  background: 'var(--osw-surface)',
                  border: '1px solid var(--osw-hairline)',
                }}
              >
                {card.singleSwatch ? (
                  <label
                    className="h-24 rounded-[12px] p-2.5 flex items-start justify-start cursor-pointer border border-black/15"
                    style={{ background: lightVal }}
                  >
                    <span className="font-mono text-[11px] font-bold text-slate-900 bg-white/80 px-1.5 py-0.5 rounded">
                      {lightVal.toUpperCase()}
                    </span>
                    <input
                      type="color"
                      value={lightVal.startsWith('#') ? lightVal.slice(0, 7) : card.defaultLight}
                      onChange={(e) => {
                        setTokenColor(card.key, 'light', e.target.value);
                        setTokenColor(card.key, 'dark', e.target.value);
                      }}
                      className="sr-only"
                    />
                  </label>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5 h-24">
                    <label
                      className="rounded-[12px] p-2 flex items-start justify-start cursor-pointer border border-white/10 transition-transform hover:scale-[1.02]"
                      style={{ background: lightVal }}
                      title={`Claro: ${lightVal} (clique para editar)`}
                    >
                      <Sun
                        className="w-3.5 h-3.5 drop-shadow"
                        style={{ color: lightVal.toLowerCase() === '#ffffff' ? '#1e293b' : '#ffffff' }}
                      />
                      <input
                        type="color"
                        value={lightVal.startsWith('#') ? lightVal.slice(0, 7) : card.defaultLight}
                        onChange={(e) => setTokenColor(card.key, 'light', e.target.value)}
                        className="sr-only"
                      />
                    </label>
                    <label
                      className="rounded-[12px] p-2 flex items-start justify-start cursor-pointer border border-white/10 transition-transform hover:scale-[1.02]"
                      style={{ background: darkVal }}
                      title={`Escuro: ${darkVal} (clique para editar)`}
                    >
                      <Moon className="w-3.5 h-3.5 text-white drop-shadow" />
                      <input
                        type="color"
                        value={darkVal.startsWith('#') ? darkVal.slice(0, 7) : card.defaultDark}
                        onChange={(e) => setTokenColor(card.key, 'dark', e.target.value)}
                        className="sr-only"
                      />
                    </label>
                  </div>
                )}

                <div className="px-0.5 flex items-end justify-between gap-1">
                  <div className="min-w-0">
                    <div className="font-semibold text-[12px] truncate leading-tight">
                      {card.title}
                    </div>
                    <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--osw-fg-muted)' }}>
                      {card.subtitle}
                    </div>
                  </div>
                  {settings.customThemes[settings.themeName] && (
                    <button
                      type="button"
                      onClick={() => resetSingleToken(card.key, card.defaultLight, card.defaultDark)}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded-md hover:bg-[var(--osw-inset)] cursor-pointer shrink-0"
                      title="Restaurar padrão"
                    >
                      <RotateCcw className="w-3 h-3 opacity-70" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // `Galeria de Imagens` (exact Screenshot 3 vertical sections)
  return (
    <div className="space-y-3.5">
      {IMAGE_FOLDER_SECTIONS.map((sec) => {
        const uploaded = (settings.galleryAssets || []).filter((a) => a.folder === sec.id);
        const implicitUrl =
          sec.id === 'profile_avatars'
            ? settings.profile?.avatarUrl
            : sec.id === 'profile_banners'
              ? settings.profile?.bannerUrl
              : undefined;
        const hasImplicit =
          Boolean(implicitUrl) && !uploaded.some((u) => u.url === implicitUrl);
        const implicitName = implicitUrl
          ? decodeURIComponent((implicitUrl.split('?')[0] || implicitUrl).split('/').pop() || 'ativo.png')
          : '';
        const totalCount = uploaded.length + (hasImplicit ? 1 : 0);

        return (
          <div
            key={sec.id}
            className="p-4 sm:p-5 rounded-[18px] space-y-3"
            style={{
              background: 'var(--osw-surface)',
              border: '1px solid var(--osw-hairline)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-[13.5px]">{sec.label}</div>
                <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--osw-fg-muted)' }}>
                  {totalCount === 0
                    ? 'Nenhuma imagem enviada'
                    : totalCount === 1
                      ? '1 arquivo'
                      : `${totalCount} arquivos`}
                </div>
              </div>

              <label
                className="px-4 h-9 rounded-full inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer hover:bg-[var(--osw-inset-hover)] transition-colors"
                style={{
                  background: 'var(--osw-inset)',
                  border: '1px solid var(--osw-hairline)',
                }}
              >
                <Plus className="w-3.5 h-3.5 opacity-80" />
                <span>{sec.uploadLabel.replace(/^\+\s*/, '')}</span>
                <input
                  type="file"
                  accept={sec.accept}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportIntoFolder(sec.id, f);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
            </div>

            {sec.id === 'deck_icons' && decks.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {BUILTIN_DECK_ICONS.map((ico) => (
                    <button
                      key={ico}
                      type="button"
                      onClick={() => applyAssetToFolder('deck_icons', ico, ico)}
                      className="w-8 h-8 rounded-lg text-base flex items-center justify-center hover:scale-105 transition-transform cursor-pointer"
                      style={{ background: 'var(--osw-panel)', border: '1px solid var(--osw-hairline)' }}
                    >
                      {ico}
                    </button>
                  ))}
                </div>
                <select
                  value={targetDeckId}
                  onChange={(e) => setTargetDeckId(e.target.value)}
                  className="h-8 px-3 rounded-full text-[11.5px]"
                  style={{ background: 'var(--osw-inset)', border: '1px solid var(--osw-hairline)' }}
                >
                  {decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {sec.id === 'fonts' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                {BUILTIN_FONTS.map((bf) => (
                  <button
                    key={bf.name}
                    type="button"
                    onClick={() => applyAssetToFolder('fonts', bf.family, bf.name)}
                    className="p-2.5 rounded-xl text-left text-xs hover:bg-[var(--osw-inset)] cursor-pointer"
                    style={{
                      background: 'var(--osw-panel)',
                      border: '1px solid var(--osw-hairline)',
                      fontFamily: bf.family,
                    }}
                  >
                    <div className="font-semibold truncate">{bf.name}</div>
                    <div className="text-[10px] opacity-60">Aa Bb Cc 123</div>
                  </button>
                ))}
              </div>
            )}

            {(totalCount > 0 || sec.id === 'menu_backgrounds') && (
              <div className="flex flex-wrap gap-2.5 pt-1">
                {hasImplicit && implicitUrl && (
                  <button
                    type="button"
                    onClick={() => applyAssetToFolder(sec.id, implicitUrl, implicitName)}
                    className="w-24 rounded-[12px] p-1.5 text-left group cursor-pointer"
                    style={{
                      background: 'var(--osw-panel)',
                      border: '1px solid var(--osw-hairline)',
                    }}
                    title="Clique para reaplicar"
                  >
                    <div
                      className="h-14 rounded-[8px] bg-cover bg-center"
                      style={{ backgroundImage: `url("${resolveMediaUrl(implicitUrl)}")` }}
                    />
                    <div className="text-[10.5px] font-medium truncate mt-1.5 px-0.5 opacity-85">
                      {implicitName}
                    </div>
                  </button>
                )}

                {uploaded.map((item) => (
                  <div
                    key={item.id}
                    className="w-24 rounded-[12px] p-1.5 group relative"
                    style={{
                      background: 'var(--osw-panel)',
                      border: '1px solid var(--osw-hairline)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => applyAssetToFolder(sec.id, item.url, item.name, item.id)}
                      className="w-full text-left cursor-pointer"
                      title="Aplicar imagem"
                    >
                      {sec.id === 'fonts' ? (
                        <div className="h-14 rounded-[8px] flex items-center justify-center bg-black/20">
                          <Type className="w-5 h-5 opacity-75" />
                        </div>
                      ) : (
                        <div
                          className="h-14 rounded-[8px] bg-cover bg-center"
                          style={{ backgroundImage: `url("${resolveMediaUrl(item.url)}")` }}
                        />
                      )}
                      <div className="text-[10.5px] font-medium truncate mt-1.5 px-0.5 opacity-85">
                        {item.name}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteUserAsset(item.id)}
                      className="opacity-0 group-hover:opacity-100 absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center shadow cursor-pointer"
                      title="Excluir"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}

                {sec.id === 'menu_backgrounds' &&
                  ONIGIRI_WALLPAPER_PRESETS.filter((w) => Boolean(w.url))
                    .slice(0, 4)
                    .map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => applyAssetToFolder('menu_backgrounds', w.url, w.label)}
                        className="w-24 rounded-[12px] p-1.5 text-left cursor-pointer hover:opacity-90"
                        style={{
                          background: 'var(--osw-panel)',
                          border: '1px solid var(--osw-hairline)',
                        }}
                        title={`Aplicar: ${w.label}`}
                      >
                        <div
                          className="h-14 rounded-[8px] bg-cover bg-center"
                          style={{ backgroundImage: `url("${resolveMediaUrl(w.url)}")` }}
                        />
                        <div className="text-[10px] font-medium truncate mt-1.5 px-0.5 opacity-75">
                          {w.label}
                        </div>
                      </button>
                    ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
