import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ONIGIRI_WALLPAPER_PRESETS,
  createDefaultUserSettings,
  readableTextOn,
  type FlagIconKind,
  type ReviewerActionId,
  type ReviewerDockMode,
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

export type OverviewSubTab = 'background' | 'style';
export type ReviewerSubTab =
  | 'background'
  | 'dock'
  | 'progress'
  | 'buttons'
  | 'flags'
  | 'notifications';

// ============================================================================
// VISÃO GERAL (`Plano de Fundo` + `Estilo da Visão Geral`)
// ============================================================================
export const OverviewSettingsPage: React.FC<{
  tab: OverviewSubTab;
  settings: UserSettings;
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
  onUploadAsset: (file: File, onUrl: (url: string) => void) => Promise<void>;
}> = ({
  tab,
  settings,
  previewPalette,
  previewDark,
  onTogglePreviewDark,
  onCommit,
  onUploadAsset,
}) => {
  const def = createDefaultUserSettings();
  const ov = {
    ...def.overviewStyle!,
    ...(settings.overviewStyle || {}),
    countColors: {
      ...def.overviewStyle!.countColors!,
      ...(settings.overviewStyle?.countColors || {}),
    },
  };

  const patchOv = (patch: Partial<typeof ov>) => {
    onCommit({
      ...settings,
      overviewStyle: { ...ov, ...patch },
    });
  };

  if (tab === 'background') {
    return (
      <div className="space-y-5">
        <OswPreviewCard
          title="Visualização — Plano de Fundo da Visão Geral"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() =>
            patchOv({
              syncBackgroundWithMenu: true,
              backgroundMode: 'color',
              customBgColor: '',
              customBackground: '',
              blurPx: 14,
              opacityPct: 94,
            })
          }
          background={ov.customBgColor || previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          <div
            className="w-full max-w-md h-32 rounded-2xl bg-cover bg-center flex items-center justify-center p-4"
            style={
              !ov.syncBackgroundWithMenu && ov.backgroundMode === 'image' && ov.customBackground
                ? { backgroundImage: `url("${resolveMediaUrl(ov.customBackground)}")` }
                : { background: ov.customBgColor || previewPalette['--bg'] }
            }
          >
            <div
              className="px-5 py-3 rounded-xl border text-xs font-semibold"
              style={{
                background: previewPalette['--canvas-inset'],
                borderColor: previewPalette['--border'],
              }}
            >
              {ov.syncBackgroundWithMenu
                ? 'Sincronizado com o Menu Principal'
                : 'Plano de Fundo Exclusivo da Visão Geral'}
            </div>
          </div>
        </OswPreviewCard>

        <div
          className="p-5 rounded-[18px] space-y-4"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <OswToggleRow
            title="Sincronizar Plano de Fundo com o Menu Principal"
            desc="Desative para escolher uma cor sólida ou imagem exclusiva na Visão Geral."
            checked={ov.syncBackgroundWithMenu}
            onChange={(v) => patchOv({ syncBackgroundWithMenu: v })}
          />

          {!ov.syncBackgroundWithMenu && (
            <>
              <div
                className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
                style={{ background: 'var(--osw-panel)' }}
              >
                <span>Modo de Fundo da Visão Geral</span>
                <OswSegmented
                  value={ov.backgroundMode || 'color'}
                  onChange={(v) => patchOv({ backgroundMode: v })}
                  options={[
                    { value: 'color', label: 'Cor Sólida' },
                    { value: 'image', label: 'Imagem' },
                  ]}
                />
              </div>

              {ov.backgroundMode === 'image' ? (
                <div className="space-y-2.5">
                  <label
                    className="px-4 h-9 rounded-full inline-flex items-center gap-2 text-[12px] font-medium cursor-pointer"
                    style={{ background: 'var(--osw-inset)' }}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Enviar Imagem para Visão Geral</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void onUploadAsset(f, (url) => patchOv({ customBackground: url }));
                      }}
                    />
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {ONIGIRI_WALLPAPER_PRESETS.filter((w) => Boolean(w.url)).map((wp) => (
                      <button
                        key={wp.id}
                        type="button"
                        onClick={() => patchOv({ customBackground: wp.url })}
                        className="h-14 rounded-xl bg-cover bg-center border-2 cursor-pointer"
                        style={{
                          backgroundImage: `url("${wp.url}")`,
                          borderColor:
                            ov.customBackground === wp.url
                              ? 'var(--osw-accent)'
                              : 'var(--osw-hairline)',
                        }}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <OswColorField
                  label="Cor Sólida da Visão Geral"
                  value={ov.customBgColor || ''}
                  fallback={previewPalette['--bg']}
                  onChange={(hex) => patchOv({ customBgColor: hex })}
                  onReset={() => patchOv({ customBgColor: '' })}
                />
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  // Sub-tab 2: `Estilo da Visão Geral`
  return (
    <div className="space-y-5">
      <OswPreviewCard
        title="Visualização ao Vivo — Estilo da Visão Geral"
        previewDark={previewDark}
        onToggleDark={onTogglePreviewDark}
        onReset={() => {
          onCommit({
            ...settings,
            studyNowLabel: 'Estudar Agora',
            overviewStyle: def.overviewStyle,
          });
        }}
        background={previewPalette['--bg']}
        foreground={previewPalette['--fg']}
      >
        <div className="w-full max-w-[300px] mx-auto space-y-2.5 text-xs">
          <div className="text-center text-lg font-semibold">01 - Languages</div>

          <div
            className="px-4 py-3 space-y-2.5 transition-all"
            style={{
              background:
                ov.designVariant === 'minimal'
                  ? 'transparent'
                  : previewPalette['--canvas-inset'],
              borderRadius: `${ov.boxRadiusPx ?? 22}px`,
              border:
                ov.designVariant === 'minimal'
                  ? 'none'
                  : `${ov.boxBorderPx ?? 1}px solid ${previewPalette['--border']}`,
              opacity: (ov.boxOpacityPct ?? 95) / 100,
            }}
          >
            {(
              [
                {
                  label: 'Nova',
                  val: 9966,
                  color: ov.countColors?.new,
                  defaultBg: previewPalette['--new-bubble-bg'] || '#4068b8',
                  defaultFg: previewPalette['--new-bubble-fg'] || '#ffffff',
                },
                {
                  label: 'Aprendendo',
                  val: 16,
                  color: ov.countColors?.learn,
                  defaultBg: previewPalette['--learn-bubble-bg'] || '#704358',
                  defaultFg: previewPalette['--learn-bubble-fg'] || '#ffffff',
                },
                {
                  label: 'Para revisar',
                  val: 33,
                  color: ov.countColors?.review,
                  defaultBg: previewPalette['--review-bubble-bg'] || '#366b66',
                  defaultFg: previewPalette['--review-bubble-fg'] || '#ffffff',
                },
              ] as const
            ).map((row) => {
              const legacySet = new Set(['#38bdf8', '#fb7185', '#34d399']);
              const custom =
                row.color && !legacySet.has(row.color.toLowerCase()) ? row.color : '';
              return (
                <div
                  key={row.label}
                  className="flex items-center justify-between py-1.5 border-b"
                  style={{ borderColor: previewPalette['--border'] }}
                >
                  <span className="font-medium">{row.label}</span>
                  <span
                    className="px-3 py-0.5 rounded-full text-[11px] font-semibold tabular-nums"
                    style={{
                      background: custom || row.defaultBg,
                      color: custom ? readableTextOn(custom) : row.defaultFg,
                    }}
                  >
                    {row.val}
                  </span>
                </div>
              );
            })}

            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold">
                <span>Progresso do baralho</span>
                <span style={{ color: previewPalette['--accent-color'] }}>1%</span>
              </div>
              <div
                className="h-1.5 rounded-full overflow-hidden"
                style={{ background: 'rgba(128,128,128,0.18)' }}
              >
                <div
                  className="h-full rounded-full"
                  style={{ width: '6px', background: previewPalette['--accent-color'] }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] opacity-65">
                <span>73 de 10261 aprendidos</span>
                <span>≈ 2 dias</span>
              </div>
            </div>

            {ov.showScheduledLaterNotice !== false && (
              <div
                className="px-2.5 py-2 rounded-xl border text-[10px] text-center leading-snug opacity-85"
                style={{ borderColor: previewPalette['--border'] }}
              >
                16 cartões de aprendizado estão prontos agora.
              </div>
            )}
          </div>

          <button
            type="button"
            className={`w-full py-2.5 text-xs font-semibold flex items-center justify-center ${
              ov.studyButtonPulse ? 'animate-pulse' : ''
            }`}
            style={{
              borderRadius: `${ov.studyButtonRadiusPx ?? 999}px`,
              border: ov.studyButtonDashed
                ? `${ov.studyButtonBorderPx ?? 2}px dashed ${previewPalette['--accent-color']}`
                : `${ov.studyButtonBorderPx ?? 0}px solid ${previewPalette['--accent-color']}`,
              background: ov.studyButtonDashed
                ? 'transparent'
                : previewPalette['--accent-color'],
              color: ov.studyButtonDashed
                ? previewPalette['--fg']
                : readableTextOn(previewPalette['--accent-color']),
              opacity: (ov.studyButtonOpacityPct ?? 100) / 100,
            }}
          >
            <span>{settings.studyNowLabel || 'Estudar Agora'}</span>
          </button>

          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-semibold text-center">
            {['Opções', 'Estudo Personalizado', 'Descrição'].map((lbl) => (
              <div
                key={lbl}
                className="py-2 px-1 rounded-xl border flex items-center justify-center leading-tight"
                style={{
                  background: previewPalette['--canvas-inset'],
                  borderColor: previewPalette['--border'],
                  color: ov.actionButtonsColor || previewPalette['--fg'],
                }}
              >
                {lbl}
              </div>
            ))}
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
          <span>Design da Visão Geral</span>
          <OswSegmented
            value={ov.designVariant || 'classic_island'}
            onChange={(v) => patchOv({ designVariant: v })}
            options={[
              { value: 'classic_island', label: 'Ilha Clássica' },
              { value: 'minimal', label: 'Minimalista' },
              { value: 'hero_card', label: 'Hero Card' },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div
            className="p-3.5 rounded-[14px] space-y-1.5"
            style={{ background: 'var(--osw-panel)' }}
          >
            <label className="text-xs font-medium block">Texto do Botão &ldquo;Estudar Agora&rdquo;</label>
            <input
              type="text"
              value={settings.studyNowLabel}
              onChange={(e) => onCommit({ ...settings, studyNowLabel: e.target.value })}
              className="w-full h-9 px-3.5 rounded-full text-[12px] outline-none"
              style={{ background: 'var(--osw-inset)' }}
            />
          </div>

          <div
            className="p-3.5 rounded-[14px] space-y-1.5"
            style={{ background: 'var(--osw-panel)' }}
          >
            <label className="text-xs font-medium block">Mensagem de Parabéns (0 Pendentes)</label>
            <input
              type="text"
              value={ov.congratsMessage || ''}
              onChange={(e) => patchOv({ congratsMessage: e.target.value })}
              className="w-full h-9 px-3.5 rounded-full text-[12px] outline-none"
              style={{ background: 'var(--osw-inset)' }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <OswSlider
            label="Raio da Caixa"
            value={ov.boxRadiusPx ?? 18}
            min={8}
            max={34}
            suffix=" px"
            onChange={(v) => patchOv({ boxRadiusPx: v })}
          />
          <OswSlider
            label="Borda da Caixa"
            value={ov.boxBorderPx ?? 1}
            min={0}
            max={4}
            suffix=" px"
            onChange={(v) => patchOv({ boxBorderPx: v })}
          />
          <OswSlider
            label="Raio do Botão Estudar Agora"
            value={ov.studyButtonRadiusPx ?? 32}
            min={8}
            max={48}
            suffix=" px"
            onChange={(v) => patchOv({ studyButtonRadiusPx: v >= 44 ? 999 : v })}
          />
          <OswSlider
            label="Opacidade do Botão Estudar Agora"
            value={ov.studyButtonOpacityPct ?? 100}
            min={45}
            max={100}
            suffix="%"
            onChange={(v) => patchOv({ studyButtonOpacityPct: v })}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <OswToggleRow
            title="Botão Estudar com Borda Tracejada"
            checked={Boolean(ov.studyButtonDashed)}
            onChange={(v) => patchOv({ studyButtonDashed: v, studyButtonStyle: v ? 'dashed' : 'glow' })}
          />
          <OswToggleRow
            title="Animação Pulsante Suave no Botão"
            checked={Boolean(ov.studyButtonPulse)}
            onChange={(v) => patchOv({ studyButtonPulse: v })}
          />
          <OswToggleRow
            title="Mostrar Descrição do Baralho"
            checked={ov.showDescription !== false}
            onChange={(v) => patchOv({ showDescription: v })}
          />
          <OswToggleRow
            title="Avisar sobre Cartões Agendados para Mais Tarde"
            checked={ov.showScheduledLaterNotice !== false}
            onChange={(v) => patchOv({ showScheduledLaterNotice: v })}
          />
          <OswToggleRow
            title="Pular Visão Geral ao Clicar no Baralho"
            checked={Boolean(settings.menuStyle?.komeSkipOverview)}
            onChange={(v) =>
              onCommit({
                ...settings,
                menuStyle: { ...settings.menuStyle!, komeSkipOverview: v },
              })
            }
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1">
          <OswColorField
            label="Contador: Novos"
            value={ov.countColors?.new || ''}
            fallback={previewPalette['--new-bubble-bg'] || '#4068b8'}
            onChange={(hex) => patchOv({ countColors: { ...ov.countColors!, new: hex } })}
            onReset={() => patchOv({ countColors: { ...ov.countColors!, new: '' } })}
          />
          <OswColorField
            label="Contador: Aprend."
            value={ov.countColors?.learn || ''}
            fallback={previewPalette['--learn-bubble-bg'] || '#704358'}
            onChange={(hex) => patchOv({ countColors: { ...ov.countColors!, learn: hex } })}
            onReset={() => patchOv({ countColors: { ...ov.countColors!, learn: '' } })}
          />
          <OswColorField
            label="Contador: Revisão"
            value={ov.countColors?.review || ''}
            fallback={previewPalette['--review-bubble-bg'] || '#366b66'}
            onChange={(hex) => patchOv({ countColors: { ...ov.countColors!, review: hex } })}
            onReset={() => patchOv({ countColors: { ...ov.countColors!, review: '' } })}
          />
          <OswColorField
            label="Botões Opções / Filtro"
            value={ov.actionButtonsColor || ''}
            fallback={previewPalette['--fg']}
            onChange={(hex) => patchOv({ actionButtonsColor: hex })}
            onReset={() => patchOv({ actionButtonsColor: '' })}
          />
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// REVISOR COMPLETO (6 Sub-Abas com `Visualização` ao vivo)
// ============================================================================
const DOCK_ACTION_LABELS: Record<ReviewerActionId, string> = {
  undo: 'Desfazer (Ctrl+Z)',
  edit: 'Editar Nota (E)',
  info: 'Informações FSRS (I)',
  audio: 'Repetir Áudio (R)',
  flag: 'Bandeiras 1–7',
  voice: 'Gravar Própria Voz (V)',
  hashi: 'Nota Rápida Hashi',
  pomodoro: 'Cronômetro Pomodoro',
  more: 'Menu Mais Ações (⋯)',
};

const ALL_DOCK_ACTIONS: ReviewerActionId[] = [
  'undo',
  'edit',
  'info',
  'audio',
  'flag',
  'voice',
  'hashi',
  'pomodoro',
  'more',
];

const FLAG_ICON_OPTIONS: Array<{ id: FlagIconKind; symbol: string; label: string }> = [
  { id: 'flag', symbol: '⚑', label: 'Bandeira' },
  { id: 'star', symbol: '★', label: 'Estrela' },
  { id: 'bookmark', symbol: '🔖', label: 'Marcador' },
  { id: 'flame', symbol: '🔥', label: 'Chama' },
  { id: 'bolt', symbol: '⚡', label: 'Raio' },
  { id: 'heart', symbol: '♥', label: 'Coração' },
  { id: 'sparkle', symbol: '✦', label: 'Brilho' },
];

export const ReviewerSettingsPage: React.FC<{
  tab: ReviewerSubTab;
  settings: UserSettings;
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
  onUploadAsset: (file: File, onUrl: (url: string) => void) => Promise<void>;
}> = ({
  tab,
  settings,
  previewPalette,
  previewDark,
  onTogglePreviewDark,
  onCommit,
  onUploadAsset,
}) => {
  const def = createDefaultUserSettings();
  const rv = {
    ...def.reviewerStyle!,
    ...(settings.reviewerStyle || {}),
    customButtonColors: {
      ...def.reviewerStyle!.customButtonColors,
      ...(settings.reviewerStyle?.customButtonColors || {}),
    },
    flagLabels: {
      ...def.reviewerStyle!.flagLabels,
      ...(settings.reviewerStyle?.flagLabels || {}),
    },
    flagColors: {
      ...def.reviewerStyle!.flagColors!,
      ...(settings.reviewerStyle?.flagColors || {}),
    },
    flagIcons: {
      ...def.reviewerStyle!.flagIcons!,
      ...(settings.reviewerStyle?.flagIcons || {}),
    },
  };

  const patchRv = (patch: Partial<typeof rv>) => {
    onCommit({
      ...settings,
      reviewerStyle: { ...rv, ...patch },
    });
  };

  // ==================== 1. PLANO DE FUNDO DO REVISOR ====================
  if (tab === 'background') {
    const bgMode = rv.bgMode || 'sync';
    return (
      <div className="space-y-5">
        <OswPreviewCard
          title="Visualização — Plano de Fundo do Revisor"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() =>
            patchRv({
              bgMode: 'sync',
              customBgColor: '',
              customBackground: '',
              slideshowUrls: [],
              slideshowIntervalSec: 120,
              bgBlurPx: 0,
              bgOpacityPct: 100,
            })
          }
          background={rv.customBgColor || previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          <div
            className="w-full max-w-md h-32 rounded-2xl bg-cover bg-center flex items-center justify-center p-4"
            style={
              bgMode === 'image' && rv.customBackground
                ? { backgroundImage: `url("${resolveMediaUrl(rv.customBackground)}")` }
                : bgMode === 'slideshow' && rv.slideshowUrls[0]
                  ? { backgroundImage: `url("${resolveMediaUrl(rv.slideshowUrls[0])}")` }
                  : { background: rv.customBgColor || previewPalette['--bg'] }
            }
          >
            <div
              className="px-6 py-4 rounded-2xl border text-center text-xs"
              style={{
                background: previewPalette['--canvas-inset'],
                borderColor: previewPalette['--border'],
              }}
            >
              <div className="font-semibold"> Frente / Verso do Cartão</div>
              <div className="opacity-65 text-[10.5px] mt-0.5">Modo: {bgMode.toUpperCase()}</div>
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
            <span>Modo de Plano de Fundo</span>
            <OswSegmented
              value={bgMode}
              onChange={(v) => patchRv({ bgMode: v })}
              options={[
                { value: 'sync', label: 'Sincronizar Menu' },
                { value: 'color', label: 'Cor Sólida' },
                { value: 'image', label: 'Imagem' },
                { value: 'slideshow', label: 'Slideshow' },
              ]}
            />
          </div>

          {bgMode === 'color' && (
            <OswColorField
              label="Cor de Fundo do Revisor"
              value={rv.customBgColor || ''}
              fallback={previewPalette['--bg']}
              onChange={(hex) => patchRv({ customBgColor: hex })}
              onReset={() => patchRv({ customBgColor: '' })}
            />
          )}

          {bgMode === 'image' && (
            <div className="space-y-3">
              <label
                className="px-4 h-9 rounded-full inline-flex items-center gap-2 text-[12px] font-medium cursor-pointer"
                style={{ background: 'var(--osw-inset)' }}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Enviar Imagem de Fundo</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onUploadAsset(f, (url) => patchRv({ customBackground: url }));
                  }}
                />
              </label>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {ONIGIRI_WALLPAPER_PRESETS.filter((w) => Boolean(w.url)).map((wp) => (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() => patchRv({ customBackground: wp.url })}
                    className="h-14 rounded-xl bg-cover bg-center border-2 cursor-pointer"
                    style={{
                      backgroundImage: `url("${wp.url}")`,
                      borderColor:
                        rv.customBackground === wp.url
                          ? 'var(--osw-accent)'
                          : 'var(--osw-hairline)',
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {bgMode === 'slideshow' && (
            <div className="space-y-3">
              <OswSlider
                label="Intervalo de Troca do Slideshow"
                value={rv.slideshowIntervalSec || 120}
                min={15}
                max={600}
                step={15}
                suffix=" s"
                onChange={(v) => patchRv({ slideshowIntervalSec: v })}
              />
              <div className="flex flex-wrap gap-2">
                {rv.slideshowUrls.map((u, i) => (
                  <div
                    key={`${u}-${i}`}
                    className="relative w-24 h-14 rounded-xl bg-cover bg-center border group"
                    style={{
                      backgroundImage: `url("${resolveMediaUrl(u)}")`,
                      borderColor: 'var(--osw-hairline)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        patchRv({
                          slideshowUrls: rv.slideshowUrls.filter((_, idx) => idx !== i),
                        })
                      }
                      className="opacity-0 group-hover:opacity-100 absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                <label
                  className="w-24 h-14 rounded-xl border border-dashed flex flex-col items-center justify-center text-[10px] cursor-pointer"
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
                          patchRv({ slideshowUrls: [...rv.slideshowUrls, url] })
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
              label="Desfoque do Fundo (Blur)"
              value={rv.bgBlurPx ?? 0}
              min={0}
              max={24}
              suffix=" px"
              onChange={(v) => patchRv({ bgBlurPx: v })}
            />
            <OswSlider
              label="Opacidade do Cartão Principal"
              value={rv.bgOpacityPct ?? 100}
              min={45}
              max={100}
              suffix="%"
              onChange={(v) => patchRv({ bgOpacityPct: v })}
            />
          </div>

          <OswToggleRow
            title="Preservar CSS de Fundo Original do Tipo de Nota"
            desc="Desativado por padrão para evitar faixas brancas em cartões colados no modo escuro."
            checked={Boolean(rv.preserveOriginalCardCss)}
            onChange={(v) => patchRv({ preserveOriginalCardCss: v })}
          />
        </div>
      </div>
    );
  }

  // ==================== 2. BARRA SUPERIOR (DOCK) ====================
  if (tab === 'dock') {
    const visibleList = rv.visibleDockActions || ALL_DOCK_ACTIONS;
    const toggleDockAction = (act: ReviewerActionId) => {
      if (visibleList.includes(act)) {
        patchRv({ visibleDockActions: visibleList.filter((x) => x !== act) });
      } else {
        patchRv({ visibleDockActions: [...visibleList, act] });
      }
    };
    const moveDockAction = (act: ReviewerActionId, dir: -1 | 1) => {
      const idx = visibleList.indexOf(act);
      const swap = idx + dir;
      if (idx < 0 || swap < 0 || swap >= visibleList.length) return;
      const copy = [...visibleList];
      [copy[idx], copy[swap]] = [copy[swap], copy[idx]];
      patchRv({ visibleDockActions: copy });
    };

    return (
      <div className="space-y-5">
        <OswPreviewCard
          title="Visualização — Barra Superior (Dock)"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() => {
            onCommit({
              ...settings,
              reviewerDockMode: 'island',
              reviewerStyle: { ...rv, visibleDockActions: ALL_DOCK_ACTIONS },
            });
          }}
          background={previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          {settings.reviewerDockMode === 'hidden' ? (
            <div className="text-xs opacity-60">Barra Superior Oculta (use Esc / atalhos de teclado)</div>
          ) : (
            <div
              className={`px-4 py-2 flex items-center gap-3 text-xs ${
                settings.reviewerDockMode === 'island'
                  ? 'rounded-full border shadow-lg'
                  : settings.reviewerDockMode === 'static'
                    ? 'w-full max-w-lg rounded-2xl border justify-between'
                    : ''
              }`}
              style={{
                background:
                  settings.reviewerDockMode === 'minimal'
                    ? 'transparent'
                    : previewPalette['--canvas-inset'],
                borderColor: previewPalette['--border'],
              }}
            >
              <span>←</span>
              {settings.reviewerDockMode !== 'minimal' && (
                <span className="font-semibold">English</span>
              )}
              <span className="flex items-center gap-1.5 opacity-80">
                {visibleList.map((a) => (
                  <span
                    key={a}
                    className="px-2 py-0.5 rounded-full text-[10px]"
                    style={{ background: previewPalette['--highlight-bg'] }}
                  >
                    {a}
                  </span>
                ))}
              </span>
            </div>
          )}
        </OswPreviewCard>

        <div
          className="p-5 rounded-[18px] space-y-4"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <div
            className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Modo da Barra Superior</span>
            <OswSegmented
              value={settings.reviewerDockMode}
              onChange={(m: ReviewerDockMode) => onCommit({ ...settings, reviewerDockMode: m })}
              options={[
                { value: 'island', label: 'Ilha Flutuante' },
                { value: 'minimal', label: 'Minimalista' },
                { value: 'static', label: 'Estática' },
                { value: 'hidden', label: 'Oculta' },
              ]}
            />
          </div>

          <OswToggleRow
            title="Reproduzir Áudio Automaticamente ao Iniciar Cartão"
            checked={settings.autoPlayAudio}
            onChange={(v) => onCommit({ ...settings, autoPlayAudio: v })}
          />

          <div className="space-y-2">
            <div className="font-semibold text-[12.5px]">Escolha e Ordem das Ações Visíveis</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ALL_DOCK_ACTIONS.map((act) => {
                const isVis = visibleList.includes(act);
                return (
                  <div
                    key={act}
                    className="p-2.5 rounded-[12px] flex items-center justify-between gap-2"
                    style={{ background: 'var(--osw-panel)', opacity: isVis ? 1 : 0.6 }}
                  >
                    <span className="text-xs font-medium truncate">{DOCK_ACTION_LABELS[act]}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {isVis && (
                        <>
                          <button
                            type="button"
                            onClick={() => moveDockAction(act, -1)}
                            className="w-6 h-6 rounded-full flex items-center justify-center cursor-pointer"
                            style={{ background: 'var(--osw-inset)' }}
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveDockAction(act, 1)}
                            className="w-6 h-6 rounded-full flex items-center justify-center cursor-pointer"
                            style={{ background: 'var(--osw-inset)' }}
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleDockAction(act)}
                        className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        style={{
                          background: isVis ? 'var(--osw-accent-a14)' : 'var(--osw-inset)',
                          color: isVis ? 'var(--osw-accent)' : 'var(--osw-fg-muted)',
                        }}
                      >
                        {isVis ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        <span>{isVis ? 'Visível' : 'Oculto'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 3. PROGRESSO ====================
  if (tab === 'progress') {
    const strokeH = rv.progressStrokePx ?? 8;
    return (
      <div className="space-y-5">
        <OswPreviewCard
          title="Visualização — Barra / Anel de Progresso"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() =>
            patchRv({
              progressGaugeStyle: 'segments',
              progressGaugeScope: 'session',
              progressPosition: 'top',
              progressGaugeLabel: 'fraction',
              progressWidthPx: 448,
              progressRingSizePx: 24,
              progressStrokePx: 8,
              progressRadiusPx: 999,
              progressAnimated: true,
              progressGradient: false,
              progressHideWhenDone: false,
            })
          }
          background={previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          <div
            className="flex items-center justify-center gap-3 text-xs font-semibold"
            style={{ width: '100%', maxWidth: `${rv.progressWidthPx ?? 448}px` }}
          >
            {rv.progressGaugeStyle === 'ring' ? (
              <div
                className="rounded-full border-2 flex items-center justify-center text-[9px]"
                style={{
                  width: `${rv.progressRingSizePx ?? 28}px`,
                  height: `${rv.progressRingSizePx ?? 28}px`,
                  borderColor: previewPalette['--accent-color'],
                }}
              >
                64%
              </div>
            ) : rv.progressGaugeStyle === 'bar' || rv.progressGaugeStyle === 'segments' ? (
              <div
                className="flex-1 overflow-hidden flex gap-0.5"
                style={{
                  height: `${strokeH}px`,
                  borderRadius: `${rv.progressRadiusPx ?? 999}px`,
                  background: 'rgba(128,128,128,0.2)',
                }}
              >
                <div
                  style={{
                    width: '64%',
                    background: rv.progressGradient
                      ? `linear-gradient(90deg, ${previewPalette['--accent-color']}, #34d399)`
                      : previewPalette['--accent-color'],
                  }}
                />
                {rv.progressGaugeStyle === 'segments' && (
                  <>
                    <div style={{ width: '12%', background: '#ef6461' }} />
                    <div style={{ width: '24%', background: '#38a169' }} />
                  </>
                )}
              </div>
            ) : null}
            {rv.progressGaugeStyle !== 'off' && (
              <span className="tabular-nums opacity-80">
                {rv.progressGaugeLabel === 'percent'
                  ? '64%'
                  : rv.progressGaugeLabel === 'remaining'
                    ? '18 rest.'
                    : rv.progressGaugeLabel === 'done'
                      ? '32 feitos'
                      : '32/50'}
              </span>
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
            <span>Estilo do Indicador</span>
            <OswSegmented
              value={rv.progressGaugeStyle}
              onChange={(v) => patchRv({ progressGaugeStyle: v })}
              options={[
                { value: 'segments', label: 'Segmentos' },
                { value: 'bar', label: 'Barra' },
                { value: 'ring', label: 'Anel' },
                { value: 'text', label: 'Texto' },
                { value: 'off', label: 'Oculto' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div
              className="p-3 rounded-[14px] flex flex-col gap-2"
              style={{ background: 'var(--osw-panel)' }}
            >
              <span className="text-xs font-medium">Escopo</span>
              <OswSegmented
                compact
                value={rv.progressGaugeScope}
                onChange={(v) => patchRv({ progressGaugeScope: v })}
                options={[
                  { value: 'session', label: 'Sessão' },
                  { value: 'today', label: 'Meta de Hoje' },
                ]}
              />
            </div>

            <div
              className="p-3 rounded-[14px] flex flex-col gap-2"
              style={{ background: 'var(--osw-panel)' }}
            >
              <span className="text-xs font-medium">Posição</span>
              <OswSegmented
                compact
                value={rv.progressPosition || 'top'}
                onChange={(v) => patchRv({ progressPosition: v })}
                options={[
                  { value: 'top', label: 'Topo' },
                  { value: 'bottom', label: 'Rodapé' },
                ]}
              />
            </div>

            <div
              className="p-3 rounded-[14px] flex flex-col gap-2"
              style={{ background: 'var(--osw-panel)' }}
            >
              <span className="text-xs font-medium">Rótulo</span>
              <OswSegmented
                compact
                value={rv.progressGaugeLabel}
                onChange={(v) => patchRv({ progressGaugeLabel: v })}
                options={[
                  { value: 'fraction', label: '12/50' },
                  { value: 'percent', label: '%' },
                  { value: 'remaining', label: 'Rest.' },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <OswSlider
              label="Largura Máxima da Barra"
              value={rv.progressWidthPx ?? 448}
              min={220}
              max={760}
              step={12}
              suffix=" px"
              onChange={(v) => patchRv({ progressWidthPx: v })}
            />
            <OswSlider
              label="Espessura da Barra"
              value={rv.progressStrokePx ?? 8}
              min={4}
              max={18}
              suffix=" px"
              onChange={(v) => patchRv({ progressStrokePx: v })}
            />
            <OswSlider
              label="Tamanho do Anel"
              value={rv.progressRingSizePx ?? 24}
              min={18}
              max={48}
              suffix=" px"
              onChange={(v) => patchRv({ progressRingSizePx: v })}
            />
            <OswSlider
              label="Raio da Barra"
              value={rv.progressRadiusPx ?? 20}
              min={0}
              max={24}
              suffix=" px"
              onChange={(v) => patchRv({ progressRadiusPx: v >= 20 ? 999 : v })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <OswToggleRow
              title="Animação Suave"
              checked={rv.progressAnimated !== false}
              onChange={(v) => patchRv({ progressAnimated: v })}
            />
            <OswToggleRow
              title="Preenchimento Gradiente"
              checked={Boolean(rv.progressGradient)}
              onChange={(v) => patchRv({ progressGradient: v })}
            />
            <OswToggleRow
              title="Ocultar ao Concluir 100%"
              checked={Boolean(rv.progressHideWhenDone)}
              onChange={(v) => patchRv({ progressHideWhenDone: v })}
            />
          </div>
        </div>
      </div>
    );
  }

  // ==================== 4. BARRA INFERIOR & BOTÕES ====================
  if (tab === 'buttons') {
    const cols = rv.customButtonColors;
    const styleMode = rv.answerButtonStyle;

    return (
      <div className="space-y-5">
        <OswPreviewCard
          title="Visualização — Barra Inferior & Botões de Resposta"
          previewDark={previewDark}
          onToggleDark={onTogglePreviewDark}
          onReset={() =>
            patchRv({
              bottomBarBgStyle: 'transparent',
              answerButtonStyle: 'dark_outline',
              customButtonColors: def.reviewerStyle!.customButtonColors,
              showAnswerColor: '',
              buttonHeightPx: 54,
              buttonRadiusPx: 16,
              buttonBorderPx: 1.5,
              buttonPaddingPx: 10,
              bottomBarMaxWidthPx: 580,
              intervalMode: 'fixed',
              timerPosition: 'right',
            })
          }
          background={previewPalette['--bg']}
          foreground={previewPalette['--fg']}
        >
          <div
            className="w-full p-2.5 rounded-2xl flex items-center gap-2"
            style={{
              maxWidth: `${rv.bottomBarMaxWidthPx}px`,
              background:
                rv.bottomBarBgStyle === 'glass_island'
                  ? 'rgba(25,28,40,0.68)'
                  : rv.bottomBarBgStyle === 'solid'
                    ? previewPalette['--canvas-inset']
                    : rv.bottomBarBgStyle === 'custom'
                      ? rv.bottomBarCustomBg || '#1c1f2e'
                      : 'transparent',
              border:
                rv.bottomBarBgStyle && rv.bottomBarBgStyle !== 'transparent'
                  ? `1px solid ${previewPalette['--border']}`
                  : 'none',
            }}
          >
            {rv.timerPosition === 'left' && (
              <span className="px-2 py-1 rounded-lg text-[10.5px] font-mono opacity-75">8s</span>
            )}
            <div className="flex-1 grid grid-cols-4 gap-2">
              {[
                { ivl: '1m', label: 'Errei', hex: cols.again, pastel: '#ffcccb' },
                { ivl: '6m', label: 'Difícil', hex: cols.hard, pastel: '#ffd699' },
                { ivl: '10m', label: 'Bom', hex: cols.good, pastel: '#90ee90' },
                { ivl: '4d', label: 'Fácil', hex: cols.easy, pastel: '#add8e6' },
              ].map((b) => {
                const bg =
                  styleMode === 'pastel'
                    ? b.pastel
                    : styleMode === 'solid' || styleMode === 'custom'
                      ? b.hex
                      : styleMode === 'dark_outline'
                        ? '#1c2434'
                        : 'rgba(255,255,255,0.06)';
                const fg =
                  styleMode === 'pastel'
                    ? '#1e293b'
                    : styleMode === 'solid' || styleMode === 'custom'
                      ? readableTextOn(b.hex)
                      : b.hex;
                return (
                  <div
                    key={b.label}
                    className="flex flex-col items-center justify-center"
                    style={{
                      height: `${rv.buttonHeightPx}px`,
                      borderRadius: `${rv.buttonRadiusPx}px`,
                      border: `${rv.buttonBorderPx ?? 1.5}px solid ${b.hex}`,
                      background: bg,
                      color: fg,
                    }}
                  >
                    {rv.intervalMode !== 'off' && rv.intervalMode !== 'inverted' && rv.intervalMode !== 'inside' && (
                      <span className="text-[10px] opacity-75">{b.ivl}</span>
                    )}
                    <span className="text-xs font-bold">
                      {b.label}
                      {rv.intervalMode === 'inside' ? ` · ${b.ivl}` : ''}
                    </span>
                    {rv.intervalMode === 'inverted' && (
                      <span className="text-[10px] opacity-75">{b.ivl}</span>
                    )}
                  </div>
                );
              })}
            </div>
            {rv.timerPosition === 'right' && (
              <span className="px-2 py-1 rounded-lg text-[10.5px] font-mono opacity-75">8s</span>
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
            <span>Fundo da Barra Inferior</span>
            <OswSegmented
              compact
              value={rv.bottomBarBgStyle || 'transparent'}
              onChange={(v) => patchRv({ bottomBarBgStyle: v })}
              options={[
                { value: 'transparent', label: 'Transparente' },
                { value: 'glass_island', label: 'Ilha Vidro' },
                { value: 'solid', label: 'Sólido' },
                { value: 'sync_overview', label: 'Sincronizar Visão Geral' },
                { value: 'custom', label: 'Personalizado' },
              ]}
            />
          </div>

          {rv.bottomBarBgStyle === 'custom' && (
            <OswColorField
              label="Cor de Fundo da Barra Inferior"
              value={rv.bottomBarCustomBg || '#1c1f2e'}
              onChange={(hex) => patchRv({ bottomBarCustomBg: hex })}
            />
          )}

          <div
            className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--osw-panel)' }}
          >
            <span>Estilo dos Botões</span>
            <OswSegmented
              compact
              value={rv.answerButtonStyle}
              onChange={(v) => patchRv({ answerButtonStyle: v })}
              options={[
                { value: 'dark_outline', label: 'Contorno Escuro' },
                { value: 'pastel', label: 'Pastel Onigiri' },
                { value: 'glass', label: 'Vidro' },
                { value: 'solid', label: 'Sólido' },
                { value: 'custom', label: 'Personalizado' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              className="p-3.5 rounded-[14px] flex flex-col gap-2"
              style={{ background: 'var(--osw-panel)' }}
            >
              <span className="text-xs font-medium">Modo dos Intervalos</span>
              <OswSegmented
                compact
                value={rv.intervalMode}
                onChange={(v) => patchRv({ intervalMode: v })}
                options={[
                  { value: 'fixed', label: 'Fixo' },
                  { value: 'hover', label: 'Hover' },
                  { value: 'inverted', label: 'Invertido' },
                  { value: 'inside', label: 'Dentro' },
                  { value: 'off', label: 'Oculto' },
                ]}
              />
            </div>

            <div
              className="p-3.5 rounded-[14px] flex flex-col gap-2"
              style={{ background: 'var(--osw-panel)' }}
            >
              <span className="text-xs font-medium">Posição do Cronômetro</span>
              <OswSegmented
                compact
                value={rv.timerPosition}
                onChange={(v) => patchRv({ timerPosition: v })}
                options={[
                  { value: 'right', label: 'Direita' },
                  { value: 'left', label: 'Esquerda' },
                  { value: 'out', label: 'Topo' },
                  { value: 'off', label: 'Oculto' },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <OswSlider
              label="Largura Máxima da Barra"
              value={rv.bottomBarMaxWidthPx}
              min={420}
              max={920}
              step={10}
              suffix=" px"
              onChange={(v) => patchRv({ bottomBarMaxWidthPx: v })}
            />
            <OswSlider
              label="Altura dos Botões"
              value={rv.buttonHeightPx}
              min={38}
              max={78}
              suffix=" px"
              onChange={(v) => patchRv({ buttonHeightPx: v })}
            />
            <OswSlider
              label="Raio dos Botões"
              value={rv.buttonRadiusPx}
              min={6}
              max={34}
              suffix=" px"
              onChange={(v) => patchRv({ buttonRadiusPx: v })}
            />
            <OswSlider
              label="Espessura da Borda dos Botões"
              value={rv.buttonBorderPx ?? 1.5}
              min={0}
              max={4}
              step={0.5}
              suffix=" px"
              onChange={(v) => patchRv({ buttonBorderPx: v })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 pt-1">
            <OswColorField
              label="Mostrar Resposta"
              value={rv.showAnswerColor || ''}
              fallback={previewPalette['--canvas-inset']}
              onChange={(hex) => patchRv({ showAnswerColor: hex })}
              onReset={() => patchRv({ showAnswerColor: '' })}
            />
            <OswColorField
              label="1 · Errei"
              value={cols.again}
              fallback="#f87171"
              onChange={(hex) =>
                patchRv({ customButtonColors: { ...cols, again: hex } })
              }
            />
            <OswColorField
              label="2 · Difícil"
              value={cols.hard}
              fallback="#fbbf24"
              onChange={(hex) =>
                patchRv({ customButtonColors: { ...cols, hard: hex } })
              }
            />
            <OswColorField
              label="3 · Bom"
              value={cols.good}
              fallback="#4ade80"
              onChange={(hex) =>
                patchRv({ customButtonColors: { ...cols, good: hex } })
              }
            />
            <OswColorField
              label="4 · Fácil"
              value={cols.easy}
              fallback="#38bdf8"
              onChange={(hex) =>
                patchRv({ customButtonColors: { ...cols, easy: hex } })
              }
            />
          </div>
        </div>
      </div>
    );
  }

  // ==================== 5. BANDEIRAS (1..7) ====================
  if (tab === 'flags') {
    return (
      <div
        className="p-5 rounded-[18px] space-y-4"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <div className="font-semibold text-[13.5px]">
          Personalização das 7 Bandeiras (Ctrl+1 a Ctrl+7) — Nome, Cor e Ícone
        </div>

        <div className="space-y-2.5">
          {([1, 2, 3, 4, 5, 6, 7] as const).map((fl) => {
            const col = rv.flagColors[fl];
            const ico = rv.flagIcons[fl] || 'flag';
            return (
              <div
                key={fl}
                className="p-3 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
                style={{ background: 'var(--osw-panel)', borderLeft: `4px solid ${col}` }}
              >
                <div className="flex items-center gap-2.5 flex-1 min-w-[200px]">
                  <span className="text-xs font-bold opacity-60 w-12">Ctrl+{fl}</span>
                  <input
                    type="text"
                    value={rv.flagLabels[fl] || ''}
                    onChange={(e) =>
                      patchRv({
                        flagLabels: { ...rv.flagLabels, [fl]: e.target.value },
                      })
                    }
                    className="flex-1 h-8 px-3 rounded-full text-[12px] outline-none"
                    style={{ background: 'var(--osw-inset)' }}
                  />
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1">
                    {FLAG_ICON_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          patchRv({ flagIcons: { ...rv.flagIcons, [fl]: opt.id } })
                        }
                        className="w-7 h-7 rounded-full text-xs flex items-center justify-center cursor-pointer"
                        style={{
                          background: ico === opt.id ? `${col}30` : 'var(--osw-inset)',
                          color: ico === opt.id ? col : 'var(--osw-fg-muted)',
                          border: `1px solid ${ico === opt.id ? col : 'transparent'}`,
                        }}
                        title={opt.label}
                      >
                        {opt.symbol}
                      </button>
                    ))}
                  </div>
                  <input
                    type="color"
                    value={col}
                    onChange={(e) =>
                      patchRv({ flagColors: { ...rv.flagColors, [fl]: e.target.value } })
                    }
                    className="w-7 h-7 rounded-full border-0 bg-transparent cursor-pointer"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ==================== 6. NOTIFICAÇÕES (6 ÂNCORAS VISUAIS) ====================
  const anchors = [
    { id: 'top-left' as const, label: 'Superior Esquerdo' },
    { id: 'top-center' as const, label: 'Superior Centro' },
    { id: 'top-right' as const, label: 'Superior Direito' },
    { id: 'bottom-left' as const, label: 'Inferior Esquerdo' },
    { id: 'bottom-center' as const, label: 'Inferior Centro' },
    { id: 'bottom-right' as const, label: 'Inferior Direito' },
  ];

  return (
    <div className="space-y-5">
      <OswPreviewCard
        title="Seletor Visual de Âncora na Tela (Clique em um dos 6 cantos)"
        previewDark={previewDark}
        onToggleDark={onTogglePreviewDark}
        onReset={() =>
          patchRv({
            toastAnchor: 'top-right',
            toastStyle: 'classic',
            toastDurationMs: 3800,
          })
        }
        background={previewPalette['--bg']}
        foreground={previewPalette['--fg']}
      >
        <div
          className="w-full max-w-lg h-44 rounded-2xl border p-3 grid grid-cols-3 grid-rows-2 gap-2.5"
          style={{
            background: previewPalette['--canvas-inset'],
            borderColor: previewPalette['--border'],
          }}
        >
          {anchors.map((a) => {
            const selected = rv.toastAnchor === a.id;
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => patchRv({ toastAnchor: a.id })}
                className="rounded-xl border flex flex-col items-center justify-center p-2 text-[10.5px] font-medium transition-all cursor-pointer"
                style={{
                  background: selected
                    ? `${previewPalette['--accent-color']}22`
                    : 'transparent',
                  borderColor: selected
                    ? previewPalette['--accent-color']
                    : previewPalette['--border'],
                }}
              >
                {selected ? (
                  <span className="flex items-center gap-1.5 font-bold">
                    {rv.toastStyle !== 'mini' && <span>🍙</span>}
                    <span>{a.label}</span>
                  </span>
                ) : (
                  <span className="opacity-60">{a.label}</span>
                )}
              </button>
            );
          })}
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
          <span>Estilo das Notificações do Revisor</span>
          <OswSegmented
            value={rv.toastStyle}
            onChange={(v) => patchRv({ toastStyle: v })}
            options={[
              { value: 'classic', label: 'Clássico com Mascote Mochi' },
              { value: 'mini', label: 'Mini Pílula Minimalista' },
            ]}
          />
        </div>

        <OswSlider
          label="Duração na Tela"
          value={Number(((rv.toastDurationMs || 3800) / 1000).toFixed(1))}
          min={1.5}
          max={10}
          step={0.5}
          suffix=" s"
          onChange={(sec) => patchRv({ toastDurationMs: Math.round(sec * 1000) })}
        />
      </div>
    </div>
  );
};
