import React from 'react';
import { createDefaultUserSettings, type ThemeTokens, type UserSettings } from '@kortex/shared';
import { OswColorField, OswPreviewCard, OswSegmented, OswSlider, OswToggleRow } from './OswControls.js';

interface KomeThemePanelProps {
  settings: UserSettings;
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
}

export const KomeThemePanel: React.FC<KomeThemePanelProps> = ({
  settings,
  previewPalette,
  previewDark,
  onTogglePreviewDark,
  onCommit,
}) => {
  const def = createDefaultUserSettings().komeSettings!;
  const kome = {
    ...def,
    ...(settings.komeSettings || {}),
    activeCardColors: {
      ...def.activeCardColors,
      ...(settings.komeSettings?.activeCardColors || {}),
    },
  };

  const patchKome = (patch: Partial<typeof kome>) => {
    onCommit({
      ...settings,
      komeSettings: {
        ...kome,
        ...patch,
      },
    });
  };

  return (
    <section className="space-y-4 pt-2">
      <div
        className="text-[10.5px] font-semibold tracking-[0.07em] uppercase"
        style={{ color: 'var(--osw-fg-faint)' }}
      >
        CONFIGURAÇÕES DO TEMA KOME (米) — PAINEL AO VIVO
      </div>

      {/* Live 2-Column Preview */}
      <OswPreviewCard
        title="Visualização ao Vivo — Kome (米)"
        previewDark={previewDark}
        onToggleDark={onTogglePreviewDark}
        onReset={() => patchKome(def)}
        background={previewPalette['--bg']}
        foreground={previewPalette['--fg']}
      >
        <div className="w-full max-w-xl grid grid-cols-1 sm:grid-cols-[190px_1fr] gap-3 text-xs">
          {/* Mini Left Column */}
          <div className="space-y-2">
            <div
              className="p-3 rounded-xl border"
              style={{
                background: previewPalette['--canvas-inset'],
                borderColor: previewPalette['--border'],
                opacity: kome.widgetsOpacityPct / 100,
              }}
            >
              <div className="text-[9px] uppercase opacity-60">PARA HOJE</div>
              <div className="text-2xl font-bold mt-0.5">
                {kome.heroMetric === 'new' ? '24' : kome.heroMetric === 'learning' ? '12' : '86'}
              </div>
              <div className="text-[10px] opacity-65">
                {kome.heroMetric === 'new'
                  ? 'novos'
                  : kome.heroMetric === 'learning'
                    ? 'aprendendo'
                    : 'pendentes'}
              </div>
            </div>

            {kome.showActiveDonut && (
              <div
                className="p-2.5 rounded-xl border flex items-center gap-2.5"
                style={{
                  background: previewPalette['--canvas-inset'],
                  borderColor: previewPalette['--border'],
                  opacity: kome.widgetsOpacityPct / 100,
                }}
              >
                <svg viewBox="0 0 36 36" className="w-9 h-9 -rotate-90 shrink-0">
                  <circle cx="18" cy="18" r="14" fill="none" stroke={kome.activeCardColors.mature} strokeWidth="5" strokeDasharray="35 100" />
                  <circle cx="18" cy="18" r="14" fill="none" stroke={kome.activeCardColors.young} strokeWidth="5" strokeDasharray="22 100" strokeDashoffset="-35" />
                  <circle cx="18" cy="18" r="14" fill="none" stroke={kome.activeCardColors.new} strokeWidth="5" strokeDasharray="18 100" strokeDashoffset="-57" />
                  <circle cx="18" cy="18" r="14" fill="none" stroke={kome.activeCardColors.learning} strokeWidth="5" strokeDasharray="13 100" strokeDashoffset="-75" />
                </svg>
                <div className="text-[10px] leading-tight">
                  <div className="font-semibold">Cartões Ativos</div>
                  <div className="opacity-65">5 estados clicáveis</div>
                </div>
              </div>
            )}

            {kome.showTasks && (
              <div
                className="p-2.5 rounded-xl border text-[10px] space-y-1"
                style={{
                  background: previewPalette['--canvas-inset'],
                  borderColor: previewPalette['--border'],
                }}
              >
                <div className="font-semibold">✓ Tarefas ({kome.tasks.length})</div>
              </div>
            )}
          </div>

          {/* Mini Right Column */}
          <div className="space-y-2">
            {kome.singleDeckHero && (
              <div
                className="p-2.5 rounded-xl border-l-4 text-[10.5px] font-semibold"
                style={{
                  background: previewPalette['--canvas-inset'],
                  borderLeftColor: previewPalette['--accent-color'],
                }}
              >
                Single Deck Hero · Idiomas::Inglês
              </div>
            )}
            <div
              className="p-3 rounded-xl border space-y-1.5"
              style={{
                background: previewPalette['--canvas-inset'],
                borderColor: previewPalette['--border'],
                opacity: kome.decksOpacityPct / 100,
              }}
            >
              <div className="flex justify-between text-[10.5px]">
                <span className="font-medium">01 - Languages</span>
                <span style={{ color: kome.activeCardColors.new }}>20 · 9 · 31</span>
              </div>
              <div className="flex justify-between text-[10.5px] pl-3 opacity-85">
                <span>English</span>
                <span style={{ color: kome.activeCardColors.young }}>15 · 4 · 18</span>
              </div>
            </div>
            {kome.showWeeklyAreaChart && (
              <div
                className="p-2.5 rounded-xl border"
                style={{
                  background: previewPalette['--canvas-inset'],
                  borderColor: previewPalette['--border'],
                }}
              >
                <div className="text-[9.5px] opacity-65 mb-1">Revisões Semanais</div>
                <div
                  className="h-6 rounded"
                  style={{
                    background: `linear-gradient(90deg, transparent, ${previewPalette['--accent-color']}44)`,
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </OswPreviewCard>

      {/* Block Toggles & Metric Mode */}
      <div
        className="p-5 rounded-[18px] space-y-3"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <div
          className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
          style={{ background: 'var(--osw-panel)' }}
        >
          <span>Métrica Principal do Card Hero &ldquo;Para Hoje&rdquo;</span>
          <OswSegmented
            value={kome.heroMetric}
            onChange={(v) => patchKome({ heroMetric: v })}
            options={[
              { value: 'due', label: 'Pendentes' },
              { value: 'new', label: 'Novos' },
              { value: 'learning', label: 'Aprendendo' },
            ]}
          />
        </div>

        <div
          className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
          style={{ background: 'var(--osw-panel)' }}
        >
          <span>Densidade da Árvore Editorial</span>
          <OswSegmented
            value={settings.menuStyle?.komeDensity || 'comfortable'}
            onChange={(v) =>
              onCommit({
                ...settings,
                menuStyle: { ...settings.menuStyle!, komeDensity: v },
              })
            }
            options={[
              { value: 'comfortable', label: 'Confortável' },
              { value: 'compact', label: 'Compacta' },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <OswToggleRow
            title="Gráfico Rosca de Cartões Ativos"
            desc="Exibe Novos, Aprendendo, Reaprendendo, Jovens e Maduros."
            checked={kome.showActiveDonut}
            onChange={(v) => patchKome({ showActiveDonut: v })}
          />
          <OswToggleRow
            title="Checklist de Tarefas (Tasks)"
            desc="Lista sincronizada de metas rápidas na coluna esquerda."
            checked={kome.showTasks}
            onChange={(v) => patchKome({ showTasks: v })}
          />
          <OswToggleRow
            title="Barras de Progresso Recente"
            desc="Meta diária, semanal e retenção FSRS."
            checked={kome.showRecentProgress}
            onChange={(v) => patchKome({ showRecentProgress: v })}
          />
          <OswToggleRow
            title="Modo Single Deck Hero"
            desc="Destaca o baralho prioritário no topo da coluna direita."
            checked={kome.singleDeckHero}
            onChange={(v) => patchKome({ singleDeckHero: v })}
          />
          <OswToggleRow
            title="Gráfico de Área de Revisões Semanais"
            desc="Curva suave dos últimos 7 dias de revisões."
            checked={kome.showWeeklyAreaChart}
            onChange={(v) => patchKome({ showWeeklyAreaChart: v })}
          />
          <OswToggleRow
            title="Mapa de Calor Kome"
            desc="Exibe calendário de consistência abaixo dos baralhos."
            checked={kome.showHeatmap}
            onChange={(v) => patchKome({ showHeatmap: v })}
          />
        </div>
      </div>

      {/* 5 Active Card State Colors */}
      <div
        className="p-5 rounded-[18px] space-y-3"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <div className="font-semibold text-[12.5px]">Cores dos 5 Estados de Cartões Ativos</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {(
            [
              { k: 'new', label: 'Novos' },
              { k: 'learning', label: 'Aprendendo' },
              { k: 'relearning', label: 'Reaprendendo' },
              { k: 'young', label: 'Jovens (< 21d)' },
              { k: 'mature', label: 'Maduros (≥ 21d)' },
            ] as const
          ).map((item) => (
            <OswColorField
              key={item.k}
              label={item.label}
              value={kome.activeCardColors[item.k]}
              fallback={def.activeCardColors[item.k]}
              onChange={(hex) =>
                patchKome({
                  activeCardColors: { ...kome.activeCardColors, [item.k]: hex },
                })
              }
              onReset={() =>
                patchKome({
                  activeCardColors: {
                    ...kome.activeCardColors,
                    [item.k]: def.activeCardColors[item.k],
                  },
                })
              }
            />
          ))}
        </div>
      </div>

      {/* Opacity & Blur Controls */}
      <div
        className="p-5 rounded-[18px] grid grid-cols-1 sm:grid-cols-2 gap-4"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <OswSlider
          label="Opacidade dos Baralhos Kome"
          value={kome.decksOpacityPct}
          min={35}
          max={100}
          suffix="%"
          onChange={(v) => patchKome({ decksOpacityPct: v })}
        />
        <OswSlider
          label="Blur dos Baralhos Kome"
          value={kome.decksBlurPx}
          min={0}
          max={28}
          suffix=" px"
          onChange={(v) => patchKome({ decksBlurPx: v })}
        />
        <OswSlider
          label="Opacidade dos Widgets Kome"
          value={kome.widgetsOpacityPct}
          min={35}
          max={100}
          suffix="%"
          onChange={(v) => patchKome({ widgetsOpacityPct: v })}
        />
        <OswSlider
          label="Blur dos Widgets Kome"
          value={kome.widgetsBlurPx}
          min={0}
          max={28}
          suffix=" px"
          onChange={(v) => patchKome({ widgetsBlurPx: v })}
        />
      </div>
    </section>
  );
};
