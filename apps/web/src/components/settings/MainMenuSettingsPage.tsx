import React, { useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  Flame,
  GripVertical,
  Plus,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import {
  DEFAULT_BENTO_WIDGETS,
  ONIGIRI_WALLPAPER_PRESETS,
  createDefaultUserSettings,
  type BentoWidgetId,
  type BentoWidgetPlacement,
  type ThemeTokens,
  type UserSettings,
} from '@kortex/shared';
import { resolveMediaUrl } from '../../lib/apiClient.js';
import {
  OswColorField,
  OswPreviewCard,
  OswSegmented,
  OswSlider,
  OswToggleRow,
} from './OswControls.js';

export type MainMenuSubTab = 'widgets' | 'background' | 'stats' | 'collection' | 'heatmap';

const WIDGET_META: Record<BentoWidgetId, { name: string; desc: string }> = {
  greeting: { name: 'Título de Boas-Vindas', desc: 'Saudação no topo do Menu Principal' },
  studied_today: { name: 'Estudado Hoje', desc: 'Cartões revisados no dia' },
  study_time: { name: 'Tempo de Estudo', desc: 'Minutos focados hoje' },
  pace: { name: 'Ritmo (s/cartão)', desc: 'Velocidade média por cartão' },
  retention: { name: 'Retenção & Estrelas', desc: 'Taxa de acerto verdadeiro + 5 estrelas' },
  heatmap: { name: 'Mapa de Calor (Atividade)', desc: 'Calendário anual de consistência e ofensiva' },
  daily_special: { name: 'Prato do Dia', desc: 'Meta diária com mascote Mochi' },
  nook_level: { name: 'Restaurante Nook Level', desc: 'Evolução de XP e Loja Taiyaki' },
  companion: { name: 'Companheiro Onigimon', desc: 'Mascote interativo e humor' },
  learner_breakdown: { name: 'Progresso da Coleção', desc: 'Distribuição Novos, Jovens e Maduros' },
  ready_to_go: { name: 'Atalhos Rápidos (Widget)', desc: 'Atalhos de estudo no painel' },
  prep_station: { name: 'Central de Estudos (Provas)', desc: 'Contagem regressiva de exames' },
  favorites: { name: 'Baralhos Favoritos', desc: 'Acesso rápido aos favoritos' },
  hashi_notes: { name: 'Nota Hashi Fixada', desc: 'Bloco de notas rápido no painel' },
  hexagon_land: { name: 'Ilha Hexagon Land', desc: 'Resumo da sua ilha hexagonal' },
};

interface MainMenuSettingsPageProps {
  tab: MainMenuSubTab;
  settings: UserSettings;
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
  onUploadAsset: (file: File, onUrl: (url: string) => void) => Promise<void>;
  onToast: (msg: string) => void;
}

export const MainMenuSettingsPage: React.FC<MainMenuSettingsPageProps> = ({
  tab,
  settings,
  previewPalette,
  previewDark,
  onTogglePreviewDark,
  onCommit,
  onUploadAsset,
  onToast,
}) => {
  const [dragWidgetId, setDragWidgetId] = useState<BentoWidgetId | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(true);
  const [editingWidgetTitle, setEditingWidgetTitle] = useState<BentoWidgetId | null>(null);

  const def = createDefaultUserSettings();
  const ms = { ...def.menuStyle!, ...(settings.menuStyle || {}) };
  const matColors = {
    ...def.menuStyle!.maturityColors!,
    ...(ms.maturityColors || {}),
  };

  const patchMs = (patch: Partial<typeof ms>) => {
    onCommit({
      ...settings,
      menuStyle: { ...ms, ...patch },
    });
  };

  const orderedWidgets = [...settings.bentoWidgets].sort((a, b) => a.order - b.order);
  const activeWidgets = orderedWidgets.filter((w) => w.visible);
  const archivedWidgets = orderedWidgets.filter((w) => !w.visible);

  const updateWidgets = (nextList: BentoWidgetPlacement[]) => {
    onCommit({
      ...settings,
      bentoWidgets: nextList.map((w, idx) => ({ ...w, order: idx })),
    });
  };

  const handleDropOnWidget = (targetId: BentoWidgetId) => {
    if (!dragWidgetId || dragWidgetId === targetId) return;
    const copy = [...orderedWidgets];
    const fromIdx = copy.findIndex((w) => w.id === dragWidgetId);
    const toIdx = copy.findIndex((w) => w.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    updateWidgets(copy);
    setDragWidgetId(null);
  };

  // ==================== 1. ORGANIZAR WIDGETS ====================
  if (tab === 'widgets') {
    return (
      <div className="space-y-5">
        {/* Interactive 4-Column Bento Grid Preview & Organizer */}
        <OswPreviewCard
          title="Grade Visual Interativa (4 Colunas — Arraste para Reordenar)"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() => {
            onCommit({
              ...settings,
              greetingTitle: 'Bem-vindo ao Kortex!',
              bentoWidgets: DEFAULT_BENTO_WIDGETS.map((w) => ({ ...w })),
              menuStyle: {
                ...ms,
                greetingShowCard: false,
                greetingAlign: 'left',
                gridPaddingPx: 24,
                sidebarGapPx: 16,
              },
            });
            onToast('Grade de widgets restaurada para o padrão Kortex');
          }}
          background={previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          <div className="w-full max-w-2xl grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {activeWidgets.map((w) => {
              const meta = WIDGET_META[w.id] || { name: w.id, desc: '' };
              const spanCls =
                w.colSpan === 4
                  ? 'col-span-2 sm:col-span-4'
                  : w.colSpan === 3
                    ? 'col-span-2 sm:col-span-3'
                    : w.colSpan === 2
                      ? 'col-span-2 sm:col-span-2'
                      : 'col-span-1';

              return (
                <div
                  key={w.id}
                  draggable
                  onDragStart={() => setDragWidgetId(w.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDropOnWidget(w.id)}
                  className={`${spanCls} ${
                    w.rowSpan === 2 ? 'min-h-[86px]' : 'min-h-[56px]'
                  } p-2.5 rounded-xl border flex flex-col justify-between gap-1.5 cursor-grab active:cursor-grabbing transition-all`}
                  style={{
                    background: previewPalette['--canvas-inset'],
                    borderColor:
                      dragWidgetId === w.id
                        ? previewPalette['--accent-color']
                        : previewPalette['--border'],
                  }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="flex items-center gap-1 text-[11px] font-semibold truncate">
                      <GripVertical className="w-3 h-3 opacity-45 shrink-0" />
                      {editingWidgetTitle === w.id ? (
                        <input
                          type="text"
                          autoFocus
                          defaultValue={w.customTitle || meta.name}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            updateWidgets(
                              orderedWidgets.map((it) =>
                                it.id === w.id
                                  ? { ...it, customTitle: val === meta.name ? '' : val }
                                  : it
                              )
                            );
                            setEditingWidgetTitle(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                          className="bg-black/25 px-1.5 py-0.5 rounded text-[11px] outline-none w-28"
                        />
                      ) : (
                        <span
                          onDoubleClick={() => setEditingWidgetTitle(w.id)}
                          title="Clique duplo para renomear exibição"
                          className="truncate"
                        >
                          {w.customTitle || meta.name}
                        </span>
                      )}
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          updateWidgets(
                            orderedWidgets.map((it) =>
                              it.id === w.id
                                ? { ...it, colSpan: (((it.colSpan % 4) + 1) as 1 | 2 | 3 | 4) }
                                : it
                            )
                          )
                        }
                        className="px-1.5 py-0.5 rounded text-[9.5px] font-bold cursor-pointer"
                        style={{
                          background: previewPalette['--highlight-bg'],
                          color: previewPalette['--fg'],
                        }}
                        title="Redimensionar colunas (1x–4x)"
                      >
                        {w.colSpan}x
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateWidgets(
                            orderedWidgets.map((it) =>
                              it.id === w.id ? { ...it, visible: false } : it
                            )
                          )
                        }
                        className="px-1.5 py-0.5 rounded text-[9.5px] opacity-70 hover:opacity-100 cursor-pointer"
                        style={{ background: previewPalette['--highlight-bg'] }}
                        title="Arquivar widget"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[9.5px] opacity-60">
                    <span className="truncate">{meta.desc}</span>
                    <button
                      type="button"
                      onClick={() => setEditingWidgetTitle(w.id)}
                      className="underline shrink-0 cursor-pointer"
                    >
                      Renomear
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </OswPreviewCard>

        {/* Collapsible Archived Widgets Drawer */}
        <div
          className="p-4 rounded-[18px] space-y-3"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <button
            type="button"
            onClick={() => setArchivedOpen((o) => !o)}
            className="w-full flex items-center justify-between text-left cursor-pointer"
          >
            <span className="flex items-center gap-2 font-semibold text-[12.5px]">
              <Archive className="w-4 h-4 opacity-70" />
              <span>Gaveta de Widgets Arquivados ({archivedWidgets.length})</span>
            </span>
            {archivedOpen ? (
              <ChevronDown className="w-4 h-4 opacity-65" />
            ) : (
              <ChevronRight className="w-4 h-4 opacity-65" />
            )}
          </button>

          {archivedOpen && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
              {archivedWidgets.length === 0 ? (
                <div className="col-span-full text-xs opacity-60 py-2">
                  Todos os widgets estão visíveis no Menu Principal.
                </div>
              ) : (
                archivedWidgets.map((w) => {
                  const meta = WIDGET_META[w.id] || { name: w.id, desc: '' };
                  return (
                    <div
                      key={w.id}
                      className="p-2.5 rounded-[12px] flex items-center justify-between gap-2"
                      style={{ background: 'var(--osw-panel)' }}
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[12px] truncate">
                          {w.customTitle || meta.name}
                        </div>
                        <div className="text-[10.5px] truncate" style={{ color: 'var(--osw-fg-muted)' }}>
                          {meta.desc}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateWidgets(
                            orderedWidgets.map((it) =>
                              it.id === w.id ? { ...it, visible: true } : it
                            )
                          )
                        }
                        className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        style={{ background: 'var(--osw-accent-a14)', color: 'var(--osw-accent)' }}
                      >
                        <Eye className="w-3 h-3" /> Ativar
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Welcome Greeting & Spacing Controls */}
        <div
          className="p-5 rounded-[18px] space-y-4"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <div
            className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Texto de Boas-Vindas</span>
            <input
              type="text"
              value={settings.greetingTitle}
              onChange={(e) => onCommit({ ...settings, greetingTitle: e.target.value })}
              className="h-9 px-4 rounded-full text-[12.5px] min-w-[240px] outline-none"
              style={{ background: 'var(--osw-inset)' }}
            />
          </div>

          <div
            className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Alinhamento do Título de Boas-Vindas</span>
            <OswSegmented
              value={ms.greetingAlign || 'left'}
              onChange={(v) => patchMs({ greetingAlign: v })}
              options={[
                { value: 'left', label: 'Esquerda' },
                { value: 'center', label: 'Centralizado' },
                { value: 'right', label: 'Direita' },
              ]}
            />
          </div>

          <OswToggleRow
            title="Caixa de Fundo no Título de Boas-Vindas"
            desc="Desativado por padrão no Kortex para título limpo direto sobre o canvas."
            checked={Boolean(ms.greetingShowCard)}
            onChange={(v) => patchMs({ greetingShowCard: v })}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <OswSlider
              label="Largura Máxima da Grade"
              value={ms.gridMaxWidthPx || 1120}
              min={860}
              max={1480}
              step={20}
              suffix=" px"
              onChange={(v) => patchMs({ gridMaxWidthPx: v })}
            />
            <OswSlider
              label="Margens da Grade"
              value={ms.gridPaddingPx ?? 24}
              min={8}
              max={56}
              step={2}
              suffix=" px"
              onChange={(v) => patchMs({ gridPaddingPx: v })}
            />
            <OswSlider
              label="Espaço Sidebar ↔ Widgets"
              value={ms.sidebarGapPx ?? 16}
              min={0}
              max={48}
              step={2}
              suffix=" px"
              onChange={(v) => patchMs({ sidebarGapPx: v })}
            />
          </div>
        </div>
      </div>
    );
  }

  // ==================== 2. PLANO DE FUNDO ====================
  if (tab === 'background') {
    const bgMode = ms.backgroundMode || 'color';
    const slideUrls = ms.slideshowUrls || [];
    const previewWp =
      bgMode === 'slideshow'
        ? slideUrls[0] || ''
        : bgMode === 'image'
          ? previewDark
            ? settings.wallpaperDark
            : settings.wallpaperLight
          : '';

    return (
      <div className="space-y-5">
        <OswPreviewCard
          title="Visualização do Plano de Fundo & Vidro"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() =>
            onCommit({
              ...settings,
              surfaceBlur: def.surfaceBlur,
              surfaceOpacity: def.surfaceOpacity,
              borderRadius: def.borderRadius,
              menuStyle: { ...ms, backgroundMode: 'color', borderStrokePx: 1 },
            })
          }
          background={previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          <div
            className="w-full max-w-lg h-36 rounded-2xl p-4 flex items-center justify-center bg-cover bg-center relative overflow-hidden"
            style={
              previewWp
                ? { backgroundImage: `url("${resolveMediaUrl(previewWp)}")` }
                : { background: previewPalette['--bg'] }
            }
          >
            <div
              className="px-6 py-4 flex items-center gap-3"
              style={{
                borderRadius: `${settings.borderRadius}px`,
                border: `${ms.borderStrokePx ?? 1}px solid ${previewPalette['--border']}`,
                background: previewWp
                  ? `rgba(24, 26, 38, ${(settings.surfaceOpacity || 90) / 100})`
                  : previewPalette['--canvas-inset'],
                backdropFilter: previewWp ? `blur(${settings.surfaceBlur}px)` : undefined,
              }}
            >
              <Sparkles className="w-4 h-4" style={{ color: previewPalette['--accent-color'] }} />
              <span className="text-xs font-semibold">
                Superfície de Cartão · Raio {settings.borderRadius}px · Borda {ms.borderStrokePx ?? 1}px
              </span>
            </div>
          </div>
        </OswPreviewCard>

        <div
          className="p-5 rounded-[18px] space-y-4"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <div
            className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Modo do Plano de Fundo</span>
            <OswSegmented
              value={bgMode}
              onChange={(m) =>
                onCommit({
                  ...settings,
                  wallpaperDark:
                    m === 'image' && !settings.wallpaperDark
                      ? '/assets/wallpapers/mountain-dusk.svg'
                      : settings.wallpaperDark,
                  wallpaperLight:
                    m === 'image' && !settings.wallpaperLight
                      ? '/assets/wallpapers/dreamy-clouds.svg'
                      : settings.wallpaperLight,
                  menuStyle: { ...ms, backgroundMode: m },
                })
              }
              options={[
                { value: 'color', label: 'Cor Sólida' },
                { value: 'image', label: 'Imagem' },
                { value: 'slideshow', label: 'Slideshow' },
              ]}
            />
          </div>

          {bgMode === 'image' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium opacity-80">Escolha ou envie uma imagem</span>
                <label
                  className="px-3.5 h-8 rounded-full inline-flex items-center gap-1.5 text-[11.5px] font-medium cursor-pointer"
                  style={{ background: 'var(--osw-inset)' }}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Enviar Imagem</span>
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
                            wallpaperDark: url,
                            wallpaperLight: url,
                          })
                        );
                      }
                    }}
                  />
                </label>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {ONIGIRI_WALLPAPER_PRESETS.filter((w) => Boolean(w.url)).map((wp) => (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() =>
                      onCommit({ ...settings, wallpaperDark: wp.url, wallpaperLight: wp.url })
                    }
                    className="h-14 rounded-xl bg-cover bg-center border-2 cursor-pointer"
                    style={{
                      backgroundImage: `url("${wp.url}")`,
                      borderColor:
                        settings.wallpaperDark === wp.url
                          ? 'var(--osw-accent)'
                          : 'var(--osw-hairline)',
                    }}
                    title={wp.label}
                  />
                ))}
              </div>
            </div>
          )}

          {bgMode === 'slideshow' && (
            <div className="space-y-3">
              <OswSlider
                label="Intervalo de Troca do Slideshow"
                value={ms.slideshowIntervalSec || 60}
                min={10}
                max={600}
                step={10}
                suffix=" s"
                onChange={(v) => patchMs({ slideshowIntervalSec: v })}
              />
              <div className="flex flex-wrap items-center gap-2">
                {slideUrls.map((u, idx) => (
                  <div
                    key={`${u}-${idx}`}
                    className="relative w-24 h-14 rounded-xl bg-cover bg-center border overflow-hidden group"
                    style={{
                      backgroundImage: `url("${resolveMediaUrl(u)}")`,
                      borderColor: 'var(--osw-hairline)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        patchMs({ slideshowUrls: slideUrls.filter((_, i) => i !== idx) })
                      }
                      className="opacity-0 group-hover:opacity-100 absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                <label
                  className="w-24 h-14 rounded-xl border border-dashed flex flex-col items-center justify-center text-[10.5px] opacity-75 hover:opacity-100 cursor-pointer"
                  style={{ borderColor: 'var(--osw-hairline)' }}
                >
                  <Plus className="w-4 h-4" />
                  <span>Adicionar</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        void onUploadAsset(f, (url) =>
                          patchMs({ slideshowUrls: [...slideUrls, url] })
                        );
                      }
                    }}
                  />
                </label>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <OswSlider
              label="Raio dos Cartões"
              value={settings.borderRadius}
              min={6}
              max={28}
              suffix=" px"
              onChange={(v) => onCommit({ ...settings, borderRadius: v })}
            />
            <OswSlider
              label="Espessura da Borda"
              value={ms.borderStrokePx ?? 1}
              min={0}
              max={4}
              suffix=" px"
              onChange={(v) => patchMs({ borderStrokePx: v })}
            />
            <OswSlider
              label="Desfoque do Vidro (Blur)"
              value={settings.surfaceBlur}
              min={0}
              max={30}
              suffix=" px"
              onChange={(v) => onCommit({ ...settings, surfaceBlur: v })}
            />
            <OswSlider
              label="Opacidade dos Cartões"
              value={settings.surfaceOpacity}
              min={30}
              max={100}
              suffix="%"
              onChange={(v) => onCommit({ ...settings, surfaceOpacity: v })}
            />
          </div>
        </div>
      </div>
    );
  }

  // ==================== 3. WIDGETS DE ESTATÍSTICAS ====================
  if (tab === 'stats') {
    const statColor = ms.statsAccentColor || previewPalette['--accent-color'];
    const chartShape = ms.statsChartShape || 'line';

    return (
      <div className="space-y-5">
        <OswPreviewCard
          title="Comparação ao Vivo: Minimalista vs Expressivo"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() =>
            patchMs({
              statsWidgetStyle: 'minimal',
              statsChartShape: 'line',
              statsShowIcons: true,
              statsShowUnits: true,
              statsShowTrend7d: true,
              statsAccentWash: false,
              showRetentionStars: true,
              statsCustomFont: '',
              statsAccentColor: '',
            })
          }
          background={previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          <div
            className="w-full max-w-xl grid grid-cols-1 sm:grid-cols-2 gap-3"
            style={{ fontFamily: ms.statsCustomFont || undefined }}
          >
            {(['minimal', 'expressive'] as const).map((variant) => {
              const selected = ms.statsWidgetStyle === variant;
              return (
                <button
                  key={variant}
                  type="button"
                  onClick={() => patchMs({ statsWidgetStyle: variant })}
                  className="p-4 rounded-2xl text-left flex flex-col justify-between min-h-[124px] transition-all cursor-pointer"
                  style={{
                    background: ms.statsAccentWash
                      ? `linear-gradient(135deg, ${previewPalette['--canvas-inset']}, ${statColor}22)`
                      : previewPalette['--canvas-inset'],
                    border: `2px solid ${selected ? statColor : previewPalette['--border']}`,
                  }}
                >
                  <div className="flex items-center justify-between text-[10.5px] uppercase opacity-80">
                    <span className="flex items-center gap-1.5 font-semibold">
                      {ms.statsShowIcons !== false && <Clock className="w-3.5 h-3.5" />}
                      <span>{variant === 'minimal' ? 'MINIMALISTA' : 'EXPRESSIVO'}</span>
                    </span>
                    {variant === 'expressive' && ms.statsShowTrend7d !== false && (
                      <span
                        className="px-1.5 py-0.5 rounded-full text-[9.5px] font-bold flex items-center gap-0.5"
                        style={{ background: `${statColor}24`, color: statColor }}
                      >
                        <TrendingUp className="w-2.5 h-2.5" /> +14%
                      </span>
                    )}
                  </div>

                  <div className="flex items-end justify-between gap-2 pt-3">
                    <div>
                      <span className="text-xl font-bold tabular-nums">128</span>
                      {ms.statsShowUnits !== false && (
                        <span className="text-xs opacity-65 ml-1">cartões</span>
                      )}
                      {ms.showRetentionStars !== false && (
                        <div className="text-[10px] mt-0.5" style={{ color: previewPalette['--star-color'] }}>
                          ★★★★★
                        </div>
                      )}
                    </div>

                    {variant === 'expressive' && (
                      <svg viewBox="0 0 80 28" className="w-20 h-7">
                        {chartShape === 'bars' ? (
                          [8, 15, 12, 20, 18, 24, 26].map((h, i) => (
                            <rect
                              key={i}
                              x={i * 11 + 2}
                              y={28 - h}
                              width="7"
                              height={h}
                              rx="2"
                              fill={statColor}
                            />
                          ))
                        ) : (
                          <>
                            {chartShape === 'area' && (
                              <path
                                d="M 2 22 L 15 16 L 28 19 L 41 11 L 54 13 L 67 6 L 78 4 L 78 28 L 2 28 Z"
                                fill={statColor}
                                fillOpacity="0.24"
                              />
                            )}
                            <polyline
                              fill="none"
                              stroke={statColor}
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              points="2,22 15,16 28,19 41,11 54,13 67,6 78,4"
                            />
                          </>
                        )}
                      </svg>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </OswPreviewCard>

        <div
          className="p-5 rounded-[18px] space-y-3"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <div
            className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Estilo Ativo</span>
            <OswSegmented
              value={ms.statsWidgetStyle}
              onChange={(v) => patchMs({ statsWidgetStyle: v })}
              options={[
                { value: 'minimal', label: 'Minimalista' },
                { value: 'expressive', label: 'Expressivo' },
              ]}
            />
          </div>

          <div
            className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Formato do Mini-Gráfico (Modo Expressivo)</span>
            <OswSegmented
              value={chartShape}
              onChange={(v) => patchMs({ statsChartShape: v })}
              options={[
                { value: 'line', label: 'Linha' },
                { value: 'area', label: 'Área' },
                { value: 'bars', label: 'Barras' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <OswToggleRow
              title="Mostrar Ícones nos Cards"
              checked={ms.statsShowIcons !== false}
              onChange={(v) => patchMs({ statsShowIcons: v })}
            />
            <OswToggleRow
              title="Mostrar Unidades (cartões, min, s/cartão)"
              checked={ms.statsShowUnits !== false}
              onChange={(v) => patchMs({ statsShowUnits: v })}
            />
            <OswToggleRow
              title="Mostrar Tendência de 7 Dias (%)"
              checked={ms.statsShowTrend7d !== false}
              onChange={(v) => patchMs({ statsShowTrend7d: v })}
            />
            <OswToggleRow
              title="Wash Suave de Fundo com Cor de Destaque"
              checked={Boolean(ms.statsAccentWash)}
              onChange={(v) => patchMs({ statsAccentWash: v })}
            />
            <OswToggleRow
              title="Estrelas de Retenção (5★)"
              checked={ms.showRetentionStars !== false}
              onChange={(v) => patchMs({ showRetentionStars: v })}
            />
            <OswColorField
              label="Cor Própria dos Gráficos"
              value={ms.statsAccentColor || ''}
              fallback={previewPalette['--accent-color']}
              onChange={(hex) => patchMs({ statsAccentColor: hex })}
              onReset={() => patchMs({ statsAccentColor: '' })}
            />
          </div>

          <div
            className="p-3.5 rounded-[14px] flex items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Fonte Própria dos Números</span>
            <select
              value={ms.statsCustomFont || ''}
              onChange={(e) => patchMs({ statsCustomFont: e.target.value })}
              className="h-9 px-3.5 rounded-full text-[12px]"
              style={{ background: 'var(--osw-inset)' }}
            >
              <option value="">Herdar Fonte Principal</option>
              <option value="'Poppins', system-ui, sans-serif">Poppins</option>
              <option value="'Inter', system-ui, sans-serif">Inter Tabular</option>
              <option value="'JetBrains Mono', monospace">JetBrains Mono</option>
              <option value="'Georgia', serif">Editorial Serif</option>
            </select>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 4. ESTATÍSTICAS DE BARALHO (COLEÇÃO) ====================
  if (tab === 'collection') {
    const colType = ms.collectionChartType || 'bar';

    return (
      <div className="space-y-5">
        <OswPreviewCard
          title="Visualização — Progresso da Coleção"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() =>
            patchMs({
              collectionChartType: 'bar',
              maturityColors: def.menuStyle!.maturityColors,
            })
          }
          background={previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          <div
            className="w-full max-w-md p-4 rounded-2xl border space-y-3"
            style={{
              background: previewPalette['--canvas-inset'],
              borderColor: previewPalette['--border'],
            }}
          >
            <div className="flex justify-between text-[11px] uppercase opacity-75 font-semibold">
              <span>PROGRESSO DA COLEÇÃO</span>
              <span>1.240 cartões</span>
            </div>

            {colType === 'donut' ? (
              <div className="flex items-center gap-4">
                <svg viewBox="0 0 36 36" className="w-16 h-16 -rotate-90 shrink-0">
                  <circle cx="18" cy="18" r="14" fill="none" stroke={matColors.mature} strokeWidth="5.5" strokeDasharray="44 100" />
                  <circle cx="18" cy="18" r="14" fill="none" stroke={matColors.young} strokeWidth="5.5" strokeDasharray="24 100" strokeDashoffset="-44" />
                  <circle cx="18" cy="18" r="14" fill="none" stroke={matColors.learning} strokeWidth="5.5" strokeDasharray="12 100" strokeDashoffset="-68" />
                  <circle cx="18" cy="18" r="14" fill="none" stroke={matColors.new} strokeWidth="5.5" strokeDasharray="20 100" strokeDashoffset="-80" />
                </svg>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs flex-1">
                  <span style={{ color: matColors.mature }}>● Maduros: 540</span>
                  <span style={{ color: matColors.young }}>● Jovens: 310</span>
                  <span style={{ color: matColors.learning }}>● Aprend.: 140</span>
                  <span style={{ color: matColors.new }}>● Novos: 250</span>
                </div>
              </div>
            ) : colType === 'minimal' ? (
              <div className="grid grid-cols-4 gap-2 text-center text-xs">
                <div>
                  <div className="font-bold text-base" style={{ color: matColors.new }}>250</div>
                  <div className="text-[10px] opacity-65">Novos</div>
                </div>
                <div>
                  <div className="font-bold text-base" style={{ color: matColors.learning }}>140</div>
                  <div className="text-[10px] opacity-65">Aprend.</div>
                </div>
                <div>
                  <div className="font-bold text-base" style={{ color: matColors.young }}>310</div>
                  <div className="text-[10px] opacity-65">Jovens</div>
                </div>
                <div>
                  <div className="font-bold text-base" style={{ color: matColors.mature }}>540</div>
                  <div className="text-[10px] opacity-65">Maduros</div>
                </div>
              </div>
            ) : (
              <>
                <div className="h-3 rounded-full overflow-hidden flex gap-0.5 bg-black/20">
                  <div style={{ width: '44%', background: matColors.mature }} />
                  <div style={{ width: '25%', background: matColors.young }} />
                  <div style={{ width: '11%', background: matColors.learning }} />
                  <div style={{ width: '20%', background: matColors.new }} />
                </div>
                <div className="flex justify-between text-[11px] opacity-80">
                  <span>Novos: 250</span>
                  <span>Aprend.: 140</span>
                  <span>Jovens: 310</span>
                  <span>Maduros: 540</span>
                </div>
              </>
            )}
          </div>
        </OswPreviewCard>

        <div
          className="p-5 rounded-[18px] space-y-4"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <div
            className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Formato do Widget de Progresso da Coleção</span>
            <OswSegmented
              value={colType}
              onChange={(v) => patchMs({ collectionChartType: v })}
              options={[
                { value: 'bar', label: 'Barra Segmentada' },
                { value: 'donut', label: 'Rosca (Donut)' },
                { value: 'minimal', label: 'Minimalista' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                { k: 'new', label: 'Cor — Novos' },
                { k: 'learning', label: 'Cor — Aprendendo' },
                { k: 'young', label: 'Cor — Jovens' },
                { k: 'mature', label: 'Cor — Maduros' },
              ] as const
            ).map((row) => (
              <OswColorField
                key={row.k}
                label={row.label}
                value={matColors[row.k]}
                fallback={def.menuStyle!.maturityColors![row.k]}
                onChange={(hex) =>
                  patchMs({ maturityColors: { ...matColors, [row.k]: hex } })
                }
                onReset={() =>
                  patchMs({
                    maturityColors: {
                      ...matColors,
                      [row.k]: def.menuStyle!.maturityColors![row.k],
                    },
                  })
                }
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ==================== 5. MAPA DE CALOR ====================
  const radiusPreview =
    ms.heatmapCellShape === 'circle'
      ? '999px'
      : ms.heatmapCellShape === 'square'
        ? '1.5px'
        : '3.5px';

  return (
    <div className="space-y-5">
      <OswPreviewCard
        title="Visualização do Mapa de Calor"
        previewDark={previewDark}
        onToggleDark={onTogglePreviewDark}
        onReset={() =>
          patchMs({
            heatmapCellShape: 'rounded',
            heatmapRange: 'year',
            heatmapStartMonday: true,
            heatmapShowMonths: true,
            heatmapShowWeekdays: true,
            heatmapShowHeader: true,
            heatmapShowStreak: true,
            heatmapTerrainEffect: false,
            heatmapParticles: false,
            heatmapStreakColor: '#f97316',
            heatmapZeroFireColor: '#64748b',
          })
        }
        background={previewPalette['--bg']}
        foreground={previewPalette['--fg']}
      >
        <div
          className="w-full max-w-md p-4 rounded-2xl border space-y-3"
          style={{
            background: previewPalette['--canvas-inset'],
            borderColor: previewPalette['--border'],
          }}
        >
          {ms.heatmapShowHeader !== false && (
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[11px] uppercase opacity-80">ATIVIDADE</span>
              {ms.heatmapShowStreak !== false && (
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1"
                  style={{ background: previewPalette['--highlight-bg'] }}
                >
                  <Flame
                    className="w-3.5 h-3.5 fill-current"
                    style={{ color: ms.heatmapStreakColor || '#f97316' }}
                  />
                  <span>12 dias seguidos</span>
                </span>
              )}
            </div>
          )}
          <div className="flex gap-1.5 justify-center py-1">
            {Array.from({ length: 14 }).map((_, col) => (
              <div key={col} className="flex flex-col gap-1.5">
                {Array.from({ length: 5 }).map((__, row) => {
                  const active = (col + row) % 3 !== 0;
                  return (
                    <div
                      key={row}
                      className="w-3 h-3"
                      style={{
                        borderRadius: radiusPreview,
                        background: active
                          ? previewPalette['--heatmap-color']
                          : previewPalette['--heatmap-color-zero'],
                        opacity: active ? ((col + row) % 2 === 0 ? 1 : 0.65) : 0.55,
                        boxShadow:
                          active && ms.heatmapTerrainEffect
                            ? '0 2px 0 rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.28)'
                            : active && ms.heatmapParticles
                              ? `0 0 6px ${previewPalette['--heatmap-color']}`
                              : undefined,
                      }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </OswPreviewCard>

      <div
        className="p-5 rounded-[18px] space-y-3"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <div
          className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
          style={{ background: 'var(--osw-panel)' }}
        >
          <span>Formato da Célula</span>
          <OswSegmented
            value={ms.heatmapCellShape}
            onChange={(v) => patchMs({ heatmapCellShape: v })}
            options={[
              { value: 'rounded', label: 'Arredondado' },
              { value: 'square', label: 'Quadrado' },
              { value: 'circle', label: 'Círculo' },
            ]}
          />
        </div>

        <div
          className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
          style={{ background: 'var(--osw-panel)' }}
        >
          <span>Início da Semana</span>
          <OswSegmented
            value={ms.heatmapStartMonday ? 'mon' : 'sun'}
            onChange={(v) => patchMs({ heatmapStartMonday: v === 'mon' })}
            options={[
              { value: 'mon', label: 'Segunda-feira' },
              { value: 'sun', label: 'Domingo' },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <OswToggleRow
            title="Efeito Terreno 3D"
            desc="Relevo tátil nas células com revisões concluídas."
            checked={Boolean(ms.heatmapTerrainEffect)}
            onChange={(v) => patchMs({ heatmapTerrainEffect: v })}
          />
          <OswToggleRow
            title="Brilho / Partículas Luminosas"
            desc="Halo luminoso suave nos dias de alta intensidade."
            checked={Boolean(ms.heatmapParticles)}
            onChange={(v) => patchMs({ heatmapParticles: v })}
          />
          <OswToggleRow
            title="Mostrar Contador de Ofensiva"
            checked={ms.heatmapShowStreak !== false}
            onChange={(v) => patchMs({ heatmapShowStreak: v })}
          />
          <OswToggleRow
            title="Mostrar Cabeçalho Semanal / Navegação"
            checked={ms.heatmapShowHeader !== false}
            onChange={(v) => patchMs({ heatmapShowHeader: v })}
          />
          <OswToggleRow
            title="Mostrar Rótulos de Meses"
            checked={ms.heatmapShowMonths !== false}
            onChange={(v) => patchMs({ heatmapShowMonths: v })}
          />
          <OswToggleRow
            title="Mostrar Dias da Semana (S T Q Q S S D)"
            checked={ms.heatmapShowWeekdays !== false}
            onChange={(v) => patchMs({ heatmapShowWeekdays: v })}
          />
          <OswColorField
            label="Cor do Ícone de Fogo (Ativo)"
            value={ms.heatmapStreakColor || '#f97316'}
            fallback="#f97316"
            onChange={(hex) => patchMs({ heatmapStreakColor: hex })}
            onReset={() => patchMs({ heatmapStreakColor: '#f97316' })}
          />
          <OswColorField
            label="Cor do Ícone de Fogo (Zero Dias)"
            value={ms.heatmapZeroFireColor || '#64748b'}
            fallback="#64748b"
            onChange={(hex) => patchMs({ heatmapZeroFireColor: hex })}
            onReset={() => patchMs({ heatmapZeroFireColor: '#64748b' })}
          />
        </div>
      </div>
    </div>
  );
};
