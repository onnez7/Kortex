import React, { useState } from 'react';
import {
  Bookmark,
  CalendarCheck,
  Droplet,
  Flame,
  Inbox,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  createDefaultUserSettings,
  type Deck,
  type DeckMarker,
  type DeckSortOrder,
  type SidebarActionId,
  type ThemeTokens,
  type UserSettings,
} from '@kortex/shared';
import {
  OswColorField,
  OswPreviewCard,
  OswSegmented,
  OswSlider,
  OswToggleRow,
} from './OswControls.js';

export type SidebarSubTab = 'layout' | 'actions' | 'ready' | 'decks' | 'markers';

const ACTION_LABELS: Record<SidebarActionId, string> = {
  add: 'Adicionar Cartão',
  browser: 'Painel (Navegador Anki)',
  stats: 'Estatísticas',
  sync: 'Sincronizar',
  settings: 'Configurações',
  hashi: 'Notas Hashi',
  games: 'Jogos Kortex',
  social: 'Perfil & Amigos',
  prep: 'Central de Estudos',
  create_deck: 'Criar Baralho',
  import: 'Importar Arquivo (.apkg)',
};

const ALL_SIDEBAR_ACTIONS: SidebarActionId[] = [
  'add',
  'browser',
  'stats',
  'sync',
  'settings',
  'hashi',
  'games',
  'social',
  'prep',
  'create_deck',
  'import',
];

interface SidebarSettingsPageProps {
  tab: SidebarSubTab;
  settings: UserSettings;
  decks: Deck[];
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
  onUploadAsset: (file: File, onUrl: (url: string) => void) => Promise<void>;
  onToast: (msg: string) => void;
}

export const SidebarSettingsPage: React.FC<SidebarSettingsPageProps> = ({
  tab,
  settings,
  decks,
  previewPalette,
  previewDark,
  onTogglePreviewDark,
  onCommit,
  onUploadAsset,
  onToast,
}) => {
  const [newMarkerName, setNewMarkerName] = useState('');
  const [newMarkerIcon, setNewMarkerIcon] = useState('★');
  const [newMarkerColor, setNewMarkerColor] = useState('#f59e0b');

  const def = createDefaultUserSettings();
  const sb = { ...def.sidebarStyle!, ...(settings.sidebarStyle || {}) };
  const readyItems = {
    ...def.sidebarStyle!.readyItems!,
    ...(sb.readyItems || {}),
  };
  const pillColors = {
    ...def.sidebarStyle!.pillColors!,
    ...(sb.pillColors || {}),
  };

  const patchSb = (patch: Partial<typeof sb>) => {
    onCommit({
      ...settings,
      sidebarStyle: { ...sb, ...patch },
    });
  };

  // ==================== 1. PLANO DE FUNDO & LAYOUT ====================
  if (tab === 'layout') {
    return (
      <div className="space-y-5">
        <OswPreviewCard
          title="Visualização do Layout da Barra Lateral"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() =>
            patchSb({
              position: 'left',
              widthPx: 340,
              marginPx: 14,
              hideProfileHeader: false,
              syncBackground: true,
              customBgColor: '#171822',
              customBgImage: '',
              customBlurPx: 12,
              customOpacityPct: 96,
              customRadiusPx: 15,
              customBorderPx: 1,
            })
          }
          background={previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          <div
            className={`w-full max-w-md h-36 rounded-2xl border p-3 flex ${
              sb.position === 'right' ? 'flex-row-reverse' : 'flex-row'
            } gap-3`}
            style={{ borderColor: previewPalette['--border'] }}
          >
            {sb.position !== 'hidden' && (
              <div
                className="w-32 h-full p-2.5 flex flex-col justify-between text-[10px]"
                style={{
                  borderRadius: `${sb.customRadiusPx ?? 15}px`,
                  border: `${sb.customBorderPx ?? 1}px solid ${previewPalette['--border']}`,
                  background:
                    sb.syncBackground === false && sb.customBgColor
                      ? sb.customBgColor
                      : previewPalette['--canvas-inset'],
                  opacity: (sb.customOpacityPct ?? 96) / 100,
                }}
              >
                {!sb.hideProfileHeader && (
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-4 h-4 rounded-full"
                      style={{ background: previewPalette['--accent-color'] }}
                    />
                    <span className="font-semibold truncate">{settings.userName}</span>
                  </div>
                )}
                <div className="space-y-1 opacity-75">
                  <div className="h-2 rounded bg-current/15" />
                  <div className="h-2 rounded bg-current/15 w-4/5" />
                </div>
              </div>
            )}
            <div className="flex-1 rounded-xl border border-dashed p-3 flex items-center justify-center text-[11px] opacity-60">
              Área Principal ({sb.position === 'hidden' ? 'Tela Inteira' : `${sb.widthPx}px`})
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
            <span>Posição da Barra Lateral</span>
            <OswSegmented
              value={sb.position}
              onChange={(v) => patchSb({ position: v })}
              options={[
                { value: 'left', label: 'Esquerda' },
                { value: 'right', label: 'Direita' },
                { value: 'hidden', label: 'Oculta' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <OswSlider
              label="Largura da Barra Lateral"
              value={sb.widthPx}
              min={260}
              max={440}
              step={4}
              suffix=" px"
              onChange={(v) => patchSb({ widthPx: v })}
            />
            <OswSlider
              label="Margem Externa da Ilha"
              value={sb.marginPx ?? 14}
              min={0}
              max={28}
              suffix=" px"
              onChange={(v) => patchSb({ marginPx: v })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <OswToggleRow
              title="Ocultar Cabeçalho de Perfil"
              desc="Esconde avatar e barra de nível no topo da sidebar."
              checked={Boolean(sb.hideProfileHeader)}
              onChange={(v) => patchSb({ hideProfileHeader: v })}
            />
            <OswToggleRow
              title="Sincronizar Fundo com o Tema"
              desc="Desative para usar cor, imagem, raio e opacidade exclusivos."
              checked={sb.syncBackground !== false}
              onChange={(v) => patchSb({ syncBackground: v })}
            />
          </div>

          {sb.syncBackground === false && (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <OswColorField
                  label="Cor Própria da Sidebar"
                  value={sb.customBgColor || '#171822'}
                  onChange={(hex) => patchSb({ customBgColor: hex })}
                />
                <label
                  className="p-3 rounded-[14px] flex items-center justify-between cursor-pointer"
                  style={{ background: 'var(--osw-panel)' }}
                >
                  <span className="text-xs font-medium">Imagem de Fundo da Sidebar</span>
                  <span
                    className="px-3 py-1 rounded-full text-[11px] inline-flex items-center gap-1"
                    style={{ background: 'var(--osw-inset)' }}
                  >
                    <Upload className="w-3 h-3" /> Enviar
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void onUploadAsset(f, (url) => patchSb({ customBgImage: url }));
                    }}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <OswSlider
                  label="Opacidade Própria"
                  value={sb.customOpacityPct ?? 96}
                  min={25}
                  max={100}
                  suffix="%"
                  onChange={(v) => patchSb({ customOpacityPct: v })}
                />
                <OswSlider
                  label="Blur Próprio"
                  value={sb.customBlurPx ?? 12}
                  min={0}
                  max={28}
                  suffix=" px"
                  onChange={(v) => patchSb({ customBlurPx: v })}
                />
                <OswSlider
                  label="Raio da Borda"
                  value={sb.customRadiusPx ?? 15}
                  min={0}
                  max={32}
                  suffix=" px"
                  onChange={(v) => patchSb({ customRadiusPx: v })}
                />
                <OswSlider
                  label="Espessura da Borda"
                  value={sb.customBorderPx ?? 1}
                  min={0}
                  max={4}
                  suffix=" px"
                  onChange={(v) => patchSb({ customBorderPx: v })}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== 2. BOTÕES DE AÇÃO ====================
  if (tab === 'actions') {
    const vis = sb.visibleActions || def.sidebarStyle!.visibleActions!;
    const more = sb.moreActions || def.sidebarStyle!.moreActions!;
    const arch = sb.archivedActions || [];

    const setActionBucket = (id: SidebarActionId, dest: 'visible' | 'more' | 'archived') => {
      const nextVis = vis.filter((x) => x !== id);
      const nextMore = more.filter((x) => x !== id);
      const nextArch = arch.filter((x) => x !== id);
      if (dest === 'visible') nextVis.push(id);
      else if (dest === 'more') nextMore.push(id);
      else nextArch.push(id);
      patchSb({
        visibleActions: nextVis,
        moreActions: nextMore,
        archivedActions: nextArch,
      });
    };

    const getBucket = (id: SidebarActionId): 'visible' | 'more' | 'archived' => {
      if (vis.includes(id)) return 'visible';
      if (more.includes(id)) return 'more';
      return 'archived';
    };

    return (
      <div className="space-y-5">
        <OswPreviewCard
          title="Visualização dos Botões de Ação"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() =>
            patchSb({
              actionBarMode: 'archived',
              visibleActions: def.sidebarStyle!.visibleActions,
              moreActions: def.sidebarStyle!.moreActions,
              archivedActions: [],
              actionIconSizePx: 15,
              dashedAddButton: false,
            })
          }
          background={previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          <div
            className="w-full max-w-xs p-3.5 rounded-2xl border space-y-2"
            style={{
              background: previewPalette['--canvas-inset'],
              borderColor: previewPalette['--border'],
            }}
          >
            {sb.actionBarMode === 'archived' ? (
              <div className="flex items-center justify-between text-xs">
                <span className="text-[10.5px] uppercase font-semibold opacity-75">BARALHOS</span>
                <span
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium"
                  style={{ background: previewPalette['--highlight-bg'] }}
                >
                  Menu Casa ({vis.length + more.length} itens)
                </span>
              </div>
            ) : sb.actionBarMode === 'list' ? (
              <div className="space-y-1">
                {vis.slice(0, 4).map((actId) => (
                  <div
                    key={actId}
                    className={`px-3 py-1.5 rounded-lg text-xs border ${
                      actId === 'add' && sb.dashedAddButton ? 'border-dashed' : ''
                    }`}
                    style={{ borderColor: previewPalette['--border'] }}
                  >
                    {ACTION_LABELS[actId]}
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-5 gap-1.5">
                {vis.slice(0, 5).map((actId) => (
                  <div
                    key={actId}
                    className={`h-8 rounded-lg border flex items-center justify-center text-[10px] font-semibold ${
                      actId === 'add' && sb.dashedAddButton ? 'border-dashed' : ''
                    }`}
                    style={{ borderColor: previewPalette['--border'] }}
                  >
                    {ACTION_LABELS[actId].slice(0, 3)}
                  </div>
                ))}
              </div>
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
            <span>Modo de Exibição</span>
            <OswSegmented
              value={sb.actionBarMode === 'inline' ? 'compact' : sb.actionBarMode}
              onChange={(v) => patchSb({ actionBarMode: v })}
              options={[
                { value: 'archived', label: 'Menu Casa' },
                { value: 'compact', label: 'Compacto (Ícones)' },
                { value: 'list', label: 'Lista' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <OswSlider
              label="Tamanho dos Ícones de Ação"
              value={sb.actionIconSizePx ?? 15}
              min={12}
              max={22}
              suffix=" px"
              onChange={(v) => patchSb({ actionIconSizePx: v })}
            />
            <OswToggleRow
              title="Botão Adicionar com Borda Tracejada"
              checked={Boolean(sb.dashedAddButton)}
              onChange={(v) => patchSb({ dashedAddButton: v })}
            />
          </div>

          {/* 3-Bucket Action Organizer */}
          <div className="space-y-2 pt-1">
            <div className="font-semibold text-[12.5px]">
              Organizar Ações: Visíveis · Menu Mais (⋯) · Arquivados
            </div>
            <div className="space-y-1.5">
              {ALL_SIDEBAR_ACTIONS.map((actId) => {
                const bucket = getBucket(actId);
                return (
                  <div
                    key={actId}
                    className="p-2.5 rounded-[12px] flex flex-wrap items-center justify-between gap-2"
                    style={{ background: 'var(--osw-panel)' }}
                  >
                    <span className="font-medium text-[12px]">{ACTION_LABELS[actId]}</span>
                    <OswSegmented
                      compact
                      value={bucket}
                      onChange={(b) => setActionBucket(actId, b)}
                      options={[
                        { value: 'visible', label: 'Visível' },
                        { value: 'more', label: 'Menu Mais (⋯)' },
                        { value: 'archived', label: 'Arquivado' },
                      ]}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 3. PRONTO PARA ESTUDAR ====================
  if (tab === 'ready') {
    const previewReadyList = [
      { id: 'inbox' as const, label: 'Entrada', icon: <Inbox className="w-3.5 h-3.5" /> },
      { id: 'warm_up' as const, label: 'Aquecimento', icon: <Flame className="w-3.5 h-3.5" /> },
      { id: 'today' as const, label: 'Hoje', icon: <CalendarCheck className="w-3.5 h-3.5" /> },
      { id: 'cool_down' as const, label: 'Desacelerar', icon: <Droplet className="w-3.5 h-3.5" /> },
    ].filter((r) => readyItems[r.id] !== false);

    return (
      <div className="space-y-5">
        <OswPreviewCard
          title="Visualização — Pronto para Estudar"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() => {
            onCommit({
              ...settings,
              studyTools: { ...settings.studyTools!, readyToGoEnabled: true },
              sidebarStyle: {
                ...sb,
                readyLayoutMode: 'list',
                readyShowTitle: true,
                readyTitleText: 'PRONTO PARA ESTUDAR',
                readyItems: def.sidebarStyle!.readyItems,
                readyIconSizePx: 15,
                readyGapPx: 7,
                readyRadiusPx: 9,
                readyBorderPx: 1,
                readyBgColor: '',
                readyBorderColor: '',
              },
            });
          }}
          background={previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          <div className="w-full max-w-xs space-y-2">
            {sb.readyShowTitle !== false && (
              <div className="text-[10.5px] font-semibold uppercase tracking-wider opacity-70">
                {sb.readyTitleText || 'PRONTO PARA ESTUDAR'}
              </div>
            )}
            <div
              className={
                sb.readyLayoutMode === 'grid'
                  ? 'grid grid-cols-2'
                  : sb.readyLayoutMode === 'header_badge'
                    ? 'flex flex-wrap'
                    : 'flex flex-col'
              }
              style={{ gap: `${sb.readyGapPx ?? 7}px` }}
            >
              {previewReadyList.map((it) => (
                <div
                  key={it.id}
                  className="px-3 py-2 flex items-center gap-2 text-xs"
                  style={{
                    borderRadius: `${sb.readyRadiusPx ?? 9}px`,
                    border: `${sb.readyBorderPx ?? 1}px solid ${
                      sb.readyBorderColor || previewPalette['--border']
                    }`,
                    background: sb.readyBgColor || 'transparent',
                  }}
                >
                  {it.icon}
                  <span>{it.label}</span>
                </div>
              ))}
            </div>
          </div>
        </OswPreviewCard>

        <div
          className="p-5 rounded-[18px] space-y-4"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <OswToggleRow
              title="Ativar Pronto para Estudar"
              checked={settings.studyTools?.readyToGoEnabled !== false}
              onChange={(v) =>
                onCommit({
                  ...settings,
                  studyTools: { ...settings.studyTools!, readyToGoEnabled: v },
                })
              }
            />
            <OswToggleRow
              title="Mostrar Título da Seção"
              checked={sb.readyShowTitle !== false}
              onChange={(v) => patchSb({ readyShowTitle: v })}
            />
          </div>

          <div
            className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Texto do Título</span>
            <input
              type="text"
              value={sb.readyTitleText || 'PRONTO PARA ESTUDAR'}
              onChange={(e) => patchSb({ readyTitleText: e.target.value })}
              className="h-9 px-3.5 rounded-full text-[12px] outline-none min-w-[220px]"
              style={{ background: 'var(--osw-inset)' }}
            />
          </div>

          <div
            className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Disposição</span>
            <OswSegmented
              value={sb.readyLayoutMode || 'list'}
              onChange={(v) => patchSb({ readyLayoutMode: v })}
              options={[
                { value: 'list', label: 'Lista' },
                { value: 'grid', label: 'Grade 2x2' },
                { value: 'header_badge', label: 'Pílulas Compactas' },
                { value: 'hidden', label: 'Oculto' },
              ]}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { k: 'inbox', label: 'Entrada' },
                { k: 'warm_up', label: 'Aquecimento' },
                { k: 'today', label: 'Hoje' },
                { k: 'cool_down', label: 'Desacelerar' },
              ] as const
            ).map((item) => (
              <OswToggleRow
                key={item.k}
                title={item.label}
                checked={readyItems[item.k] !== false}
                onChange={(v) =>
                  patchSb({ readyItems: { ...readyItems, [item.k]: v } })
                }
              />
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <OswSlider
              label="Tamanho do Ícone"
              value={sb.readyIconSizePx ?? 15}
              min={11}
              max={22}
              suffix=" px"
              onChange={(v) => patchSb({ readyIconSizePx: v })}
            />
            <OswSlider
              label="Espaçamento entre Botões"
              value={sb.readyGapPx ?? 7}
              min={2}
              max={16}
              suffix=" px"
              onChange={(v) => patchSb({ readyGapPx: v })}
            />
            <OswSlider
              label="Raio de Arredondamento"
              value={sb.readyRadiusPx ?? 9}
              min={4}
              max={24}
              suffix=" px"
              onChange={(v) => patchSb({ readyRadiusPx: v })}
            />
            <OswSlider
              label="Espessura da Borda"
              value={sb.readyBorderPx ?? 1}
              min={0}
              max={3}
              suffix=" px"
              onChange={(v) => patchSb({ readyBorderPx: v })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <OswColorField
              label="Cor de Fundo dos Botões"
              value={sb.readyBgColor || ''}
              fallback={previewPalette['--canvas-inset']}
              onChange={(hex) => patchSb({ readyBgColor: hex })}
              onReset={() => patchSb({ readyBgColor: '' })}
            />
            <OswColorField
              label="Cor da Borda dos Botões"
              value={sb.readyBorderColor || ''}
              fallback={previewPalette['--border']}
              onChange={(hex) => patchSb({ readyBorderColor: hex })}
              onReset={() => patchSb({ readyBorderColor: '' })}
            />
          </div>
        </div>
      </div>
    );
  }

  // ==================== 4. BARALHOS ====================
  if (tab === 'decks') {
    const newCol = pillColors.newBg || '#4068b8';
    const lrnCol = pillColors.learnBg || '#704358';
    const revCol = pillColors.reviewBg || '#366b66';

    return (
      <div className="space-y-5">
        <OswPreviewCard
          title="Visualização de Linha de Baralho"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() =>
            patchSb({
              defaultTreeMode: 'decks',
              deckIndentAuto: false,
              deckIndentPx: 20,
              pillSize: 'md',
              deckIconSizePx: 15,
              arrowIconSizePx: 12,
              showDeckIcons: true,
              hideFolderIcon: false,
              hideSubdeckIcon: false,
              hideLeafIcon: false,
              hideFilteredIcon: false,
              pillColors: { newBg: '', learnBg: '', reviewBg: '' },
            })
          }
          background={previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          <div
            className="w-full max-w-sm p-3.5 rounded-2xl border space-y-1.5 text-xs"
            style={{
              background: previewPalette['--canvas-inset'],
              borderColor: previewPalette['--border'],
            }}
          >
            <div className="flex items-center justify-between px-2 py-1 rounded-lg">
              <span className="flex items-center gap-2 font-medium">
                <span>▾</span>
                {!sb.hideFolderIcon && sb.showDeckIcons !== false && <span>🗂</span>}
                <span>01 - Languages</span>
              </span>
              {settings.showRemainingCounts && (
                <span className="flex items-center gap-1 text-[10.5px] font-semibold text-white">
                  <span className="px-2 py-0.5 rounded-full" style={{ background: newCol }}>20</span>
                  <span className="px-2 py-0.5 rounded-full" style={{ background: lrnCol }}>9</span>
                  <span className="px-2 py-0.5 rounded-full" style={{ background: revCol }}>31</span>
                </span>
              )}
            </div>
            <div
              className="flex items-center justify-between px-2 py-1 rounded-lg"
              style={{
                paddingLeft: `${10 + (sb.deckIndentAuto ? 18 : sb.deckIndentPx)}px`,
                background: previewPalette['--highlight-bg'],
              }}
            >
              <span className="flex items-center gap-2">
                {!sb.hideLeafIcon && sb.showDeckIcons !== false && <span>📄</span>}
                <span>English · Core</span>
              </span>
              {settings.showRemainingCounts && (
                <span className="flex items-center gap-1 text-[10.5px] font-semibold text-white">
                  <span className="px-2 py-0.5 rounded-full" style={{ background: newCol }}>12</span>
                  <span className="px-2 py-0.5 rounded-full" style={{ background: revCol }}>18</span>
                </span>
              )}
            </div>
          </div>
        </OswPreviewCard>

        <div
          className="p-5 rounded-[18px] space-y-4"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              className="p-3.5 rounded-[14px] flex items-center justify-between gap-3"
              style={{ background: 'var(--osw-panel)' }}
            >
              <span>Modo Padrão da Árvore</span>
              <OswSegmented
                compact
                value={sb.defaultTreeMode}
                onChange={(v) => patchSb({ defaultTreeMode: v })}
                options={[
                  { value: 'decks', label: 'Baralhos' },
                  { value: 'tags', label: 'Tags' },
                ]}
              />
            </div>

            <div
              className="p-3.5 rounded-[14px] flex items-center justify-between gap-3"
              style={{ background: 'var(--osw-panel)' }}
            >
              <span>Tamanho das Pílulas</span>
              <OswSegmented
                compact
                value={sb.pillSize || 'md'}
                onChange={(v) => patchSb({ pillSize: v })}
                options={[
                  { value: 'sm', label: 'P' },
                  { value: 'md', label: 'M' },
                  { value: 'lg', label: 'G' },
                ]}
              />
            </div>
          </div>

          <div
            className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Estilo Global de Ícones (Navegador Anki & Modais)</span>
            <OswSegmented
              value={settings.iconStyle || 'minimal'}
              onChange={(v) => onCommit({ ...settings, iconStyle: v })}
              options={[
                { value: 'minimal', label: 'Minimalista (Ícones)' },
                { value: 'emoji', label: 'Expressivo (Emojis)' },
              ]}
            />
          </div>

          <div
            className="p-3.5 rounded-[14px] flex items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Ordenação dos Baralhos</span>
            <select
              value={sb.deckSortOrder || 'custom'}
              onChange={(e) => patchSb({ deckSortOrder: e.target.value as DeckSortOrder })}
              className="h-9 px-3.5 rounded-full text-[12px]"
              style={{ background: 'var(--osw-inset)' }}
            >
              <option value="default">Ordem padrão</option>
              <option value="az">De A a Z</option>
              <option value="za">De Z a A</option>
              <option value="most_due">Mais pendentes</option>
              <option value="most_new">Mais novos</option>
              <option value="most_review">Mais revisões</option>
              <option value="favorites">Favoritos primeiro</option>
              <option value="custom">Ordem personalizada</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <OswSlider
              label="Indentação de Sub-baralhos"
              value={sb.deckIndentPx}
              min={8}
              max={36}
              suffix=" px"
              onChange={(v) => patchSb({ deckIndentPx: v, deckIndentAuto: false })}
            />
            <OswSlider
              label="Tamanho do Ícone de Pasta"
              value={sb.deckIconSizePx ?? 15}
              min={11}
              max={22}
              suffix=" px"
              onChange={(v) => patchSb({ deckIconSizePx: v })}
            />
            <OswSlider
              label="Tamanho da Seta (▾)"
              value={sb.arrowIconSizePx ?? 12}
              min={9}
              max={18}
              suffix=" px"
              onChange={(v) => patchSb({ arrowIconSizePx: v })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <OswToggleRow
              title="Mostrar Contadores Pendentes"
              checked={settings.showRemainingCounts}
              onChange={(v) => onCommit({ ...settings, showRemainingCounts: v })}
            />
            <OswToggleRow
              title="Ocultar Ícones de Baralhos Pai (Pasta)"
              checked={Boolean(sb.hideFolderIcon)}
              onChange={(v) => patchSb({ hideFolderIcon: v })}
            />
            <OswToggleRow
              title="Ocultar Ícones de Sub-baralhos"
              checked={Boolean(sb.hideSubdeckIcon)}
              onChange={(v) => patchSb({ hideSubdeckIcon: v })}
            />
            <OswToggleRow
              title="Ocultar Ícones de Baralhos Folha"
              checked={Boolean(sb.hideLeafIcon)}
              onChange={(v) => patchSb({ hideLeafIcon: v })}
            />
            <OswToggleRow
              title="Ocultar Destaque de Baralho Filtrado"
              checked={Boolean(sb.hideFilteredIcon)}
              onChange={(v) => patchSb({ hideFilteredIcon: v })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
            <OswColorField
              label="Pílula: Novos"
              value={pillColors.newBg}
              fallback="#4068b8"
              onChange={(hex) => patchSb({ pillColors: { ...pillColors, newBg: hex } })}
              onReset={() => patchSb({ pillColors: { ...pillColors, newBg: '' } })}
            />
            <OswColorField
              label="Pílula: Aprendendo"
              value={pillColors.learnBg}
              fallback="#704358"
              onChange={(hex) => patchSb({ pillColors: { ...pillColors, learnBg: hex } })}
              onReset={() => patchSb({ pillColors: { ...pillColors, learnBg: '' } })}
            />
            <OswColorField
              label="Pílula: Revisão"
              value={pillColors.reviewBg}
              fallback="#366b66"
              onChange={(hex) => patchSb({ pillColors: { ...pillColors, reviewBg: hex } })}
              onReset={() => patchSb({ pillColors: { ...pillColors, reviewBg: '' } })}
            />
          </div>
        </div>
      </div>
    );
  }

  // ==================== 5. MARCADORES (MARKERS) ====================
  const markers = sb.markers || [];

  const createMarker = () => {
    const name = newMarkerName.trim();
    if (!name) return;
    const created: DeckMarker = {
      id: `mk_${Date.now().toString(36)}`,
      name,
      icon: newMarkerIcon.trim() || '★',
      color: newMarkerColor,
      deckIds: [],
    };
    patchSb({ markers: [...markers, created] });
    setNewMarkerName('');
    onToast(`Marcador criado: ${created.name}`);
  };

  const toggleDeckInMarker = (markerId: string, deckId: string) => {
    patchSb({
      markers: markers.map((m) => {
        if (m.id !== markerId) return m;
        const has = m.deckIds.includes(deckId);
        return {
          ...m,
          deckIds: has ? m.deckIds.filter((id) => id !== deckId) : [...m.deckIds, deckId],
        };
      }),
    });
  };

  return (
    <div className="space-y-5">
      <div
        className="p-5 rounded-[18px] space-y-4"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <div>
          <div className="font-semibold text-[13.5px] flex items-center gap-2">
            <Bookmark className="w-4 h-4" style={{ color: 'var(--osw-accent)' }} />
            <span>Marcadores de Baralhos (Markers)</span>
          </div>
          <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--osw-fg-muted)' }}>
            Crie etiquetas visuais coloridas com ícone para destacar baralhos prioritários na árvore lateral.
          </div>
        </div>

        {/* Create Marker Form */}
        <div
          className="p-3.5 rounded-[14px] flex flex-wrap items-center gap-2.5"
          style={{ background: 'var(--osw-panel)' }}
        >
          <input
            type="text"
            value={newMarkerIcon}
            onChange={(e) => setNewMarkerIcon(e.target.value)}
            maxLength={2}
            className="w-12 h-9 rounded-full text-center text-sm outline-none"
            style={{ background: 'var(--osw-inset)' }}
            title="Ícone / Símbolo"
          />
          <input
            type="text"
            value={newMarkerName}
            onChange={(e) => setNewMarkerName(e.target.value)}
            placeholder="Nome do marcador (ex: Prova, Prioridade, Imersão)"
            className="flex-1 min-w-[180px] h-9 px-3.5 rounded-full text-[12px] outline-none"
            style={{ background: 'var(--osw-inset)' }}
          />
          <input
            type="color"
            value={newMarkerColor}
            onChange={(e) => setNewMarkerColor(e.target.value)}
            className="w-8 h-8 rounded-full border-0 bg-transparent cursor-pointer"
          />
          <button
            type="button"
            onClick={createMarker}
            className="px-4 h-9 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            style={{ background: 'var(--osw-accent)', color: 'var(--osw-accent-fg)' }}
          >
            <Plus className="w-3.5 h-3.5" /> Criar Marcador
          </button>
        </div>

        {/* Markers List + Deck Assignment Pills */}
        {markers.length === 0 ? (
          <div
            className="p-5 rounded-[14px] text-center text-xs"
            style={{ border: '1px dashed var(--osw-hairline)', color: 'var(--osw-fg-muted)' }}
          >
            Nenhum marcador criado ainda. Crie acima e clique nos baralhos para vincular!
          </div>
        ) : (
          <div className="space-y-3">
            {markers.map((mk) => (
              <div
                key={mk.id}
                className="p-4 rounded-[14px] space-y-3"
                style={{ background: 'var(--osw-panel)', borderLeft: `4px solid ${mk.color}` }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-[13px]">
                    <span>{mk.icon}</span>
                    <span style={{ color: mk.color }}>{mk.name}</span>
                    <span className="text-[11px] opacity-60 font-normal">
                      ({mk.deckIds.length} baralhos marcados)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => patchSb({ markers: markers.filter((x) => x.id !== mk.id) })}
                    className="p-1.5 rounded-full text-red-400 hover:bg-red-500/15 cursor-pointer"
                    title="Excluir marcador"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {decks.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {decks.map((d) => {
                      const assigned = mk.deckIds.includes(d.id);
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => toggleDeckInMarker(mk.id, d.id)}
                          className="px-2.5 py-1 rounded-full text-[11px] font-medium transition-all cursor-pointer"
                          style={{
                            background: assigned ? `${mk.color}28` : 'var(--osw-inset)',
                            color: assigned ? mk.color : 'var(--osw-fg-muted)',
                            border: `1px solid ${assigned ? mk.color : 'transparent'}`,
                          }}
                        >
                          {d.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
