import React, { useState } from 'react';
import {
  Bell,
  Moon,
  Plus,
  RotateCcw,
  Sun,
  Timer,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  createDefaultUserSettings,
  type PomodoroChimeKind,
  type ThemeTokens,
  type UserSettings,
} from '@kortex/shared';
import { resolveMediaUrl } from '../../lib/apiClient.js';
import { playPomodoroChime } from '../../lib/soundEngine.js';
import {
  OswColorField,
  OswPreviewCard,
  OswSegmented,
  OswSlider,
  OswToggleRow,
} from './OswControls.js';

// ============================================================================
// 1. CENTRAL DE ESTUDOS (`prep`) SETTINGS — 1:1 ONIGIRI
// ============================================================================
export const PrepSettingsPage: React.FC<{
  settings: UserSettings;
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
}> = ({ settings, previewPalette, previewDark, onTogglePreviewDark, onCommit }) => {
  const [newQuote, setNewQuote] = useState('');
  const def = createDefaultUserSettings();
  const st = { ...def.studyTools!, ...(settings.studyTools || {}) };
  const quotes = st.prepQuotes || def.studyTools!.prepQuotes!;
  const fontSizePx = st.prepWidgetFontSizePx ?? 17;
  const prepEnabled = st.prepEnabled !== false;
  const countSuspended = Boolean(st.prepCountSuspended);
  const weekStartsOn = st.prepWeekStartsOn || 'sunday';
  const syncWithWidgets = st.prepSyncWithWidgets !== false;

  const patchSt = (patch: Partial<typeof st>) => {
    onCommit({ ...settings, studyTools: { ...st, ...patch } });
  };

  const demoPlans = [
    { name: 'Biology', days: '12 days', perDay: '24', progress: '18/30', color: '#e57a54', pct: 60 },
    { name: 'History', days: '20 days', perDay: '16', progress: '12/24', color: '#3b9be0', pct: 50 },
    { name: 'Physics', days: '31 days', perDay: '12', progress: '21/28', color: '#9c68d8', pct: 75 },
    { name: 'Language', days: '45 days', perDay: '8', progress: '9/20', color: '#39b270', pct: 45 },
  ];

  const widgetFontScale = fontSizePx / 17;

  return (
    <div className="space-y-6">
      {/* VISIBILIDADE */}
      <section className="space-y-2.5">
        <div
          className="text-[10.5px] font-semibold tracking-wider uppercase"
          style={{ color: 'var(--osw-fg-faint)' }}
        >
          VISIBILIDADE
        </div>
        <div
          className="px-5 py-4 rounded-[16px] flex items-center justify-between gap-4"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <div>
            <div className="font-semibold text-[13.5px]">Mostrar Central de Estudos</div>
            <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--osw-fg-muted)' }}>
              Desative para ocultar esta ferramenta dos menus, atalhos, revisor e painel. Seus
              dados salvos e a posição do widget são mantidos. Você pode mostrá-la novamente aqui.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={prepEnabled}
            aria-label="Mostrar Central de Estudos"
            onClick={() => patchSt({ prepEnabled: !prepEnabled })}
            className={`osw-sq-switch shrink-0 ${prepEnabled ? 'is-on' : ''}`}
          />
        </div>
      </section>

      {/* RITMO E ESTATÍSTICAS */}
      <section className="space-y-3">
        <div
          className="text-[10.5px] font-semibold tracking-wider uppercase"
          style={{ color: 'var(--osw-fg-faint)' }}
        >
          RITMO E ESTATÍSTICAS
        </div>
        <div
          className="px-5 py-4 rounded-[16px] flex items-center justify-between gap-4"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <div>
            <div className="font-semibold text-[13.5px]">Contar cartões suspensos</div>
            <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--osw-fg-muted)' }}>
              Quando ativo, os cartões suspensos entram no cálculo de ritmo e nas estatísticas de
              cada plano.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={countSuspended}
            aria-label="Contar cartões suspensos"
            onClick={() => patchSt({ prepCountSuspended: !countSuspended })}
            className={`osw-sq-switch shrink-0 ${countSuspended ? 'is-on' : ''}`}
          />
        </div>

        <div className="pt-2 flex flex-col items-center gap-2.5">
          <div className="text-[13px] font-semibold">A semana começa em</div>
          <OswSegmented
            value={weekStartsOn}
            onChange={(v) => patchSt({ prepWeekStartsOn: v })}
            options={[
              { value: 'monday', label: 'Segunda-feira' },
              { value: 'sunday', label: 'Domingo' },
            ]}
          />
        </div>
      </section>

      {/* WIDGET DE PLANOS DE ESTUDO */}
      <section className="space-y-2.5">
        <div
          className="text-[10.5px] font-semibold tracking-wider uppercase"
          style={{ color: 'var(--osw-fg-faint)' }}
        >
          WIDGET DE PLANOS DE ESTUDO
        </div>

        <div
          className="rounded-[18px] overflow-hidden"
          style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
        >
          <div
            className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
            style={{ borderBottom: '1px solid var(--osw-hairline)' }}
          >
            <span className="font-semibold text-[13px]">Widget de Planos de Estudo</span>

            <div className="flex flex-wrap items-center gap-3">
              <div
                className="h-8 px-3 rounded-full inline-flex items-center gap-2"
                style={{ background: 'var(--osw-inset)', border: '1px solid var(--osw-hairline)' }}
              >
                <span className="text-[11.5px]" style={{ color: 'var(--osw-fg-muted)' }}>
                  Tamanho da fonte
                </span>
                <input
                  type="number"
                  min={12}
                  max={24}
                  value={fontSizePx}
                  onChange={(e) => {
                    const next = Math.max(12, Math.min(24, Number(e.target.value) || 17));
                    patchSt({
                      prepWidgetFontSizePx: next,
                      prepWidgetScalePct: Math.round((next / 17) * 100),
                    });
                  }}
                  className="w-10 text-right bg-transparent outline-none text-[12px] font-semibold tabular-nums"
                />
                <span className="text-[11px] opacity-65">px</span>
              </div>

              <div className="flex items-center gap-2">
                <span
                  className="text-[10.5px] font-semibold tracking-wider uppercase"
                  style={{ color: 'var(--osw-fg-muted)' }}
                >
                  SINCRONIZAR COM WIDGETS
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={syncWithWidgets}
                  aria-label="Sincronizar aparência com widgets"
                  onClick={() => patchSt({ prepSyncWithWidgets: !syncWithWidgets })}
                  className={`osw-sq-switch ${syncWithWidgets ? 'is-on' : ''}`}
                />
              </div>

              <button
                type="button"
                onClick={onTogglePreviewDark}
                className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
                style={{ background: 'var(--osw-inset)', border: '1px solid var(--osw-hairline)' }}
                title="Alternar tema da pré-visualização"
              >
                {previewDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={() =>
                  patchSt({
                    prepWidgetFontSizePx: 17,
                    prepWidgetScalePct: 100,
                    prepWidgetRadiusPx: 16,
                    prepWidgetOpacityPct: 95,
                    prepWidgetBlurPx: 14,
                    prepSyncWithWidgets: true,
                  })
                }
                className="px-3 h-8 rounded-lg text-[11.5px] font-medium cursor-pointer"
                style={{ background: 'var(--osw-inset)', border: '1px solid var(--osw-hairline)' }}
              >
                Redefinir
              </button>
            </div>
          </div>

          <div
            className="p-6 flex items-center justify-center transition-colors"
            style={{
              background: previewPalette['--bg'],
              color: previewPalette['--fg'],
            }}
          >
            <div
              className="w-full max-w-[600px] p-4 rounded-2xl border space-y-3"
              style={{
                background: syncWithWidgets
                  ? 'rgba(255,255,255,0.04)'
                  : previewPalette['--canvas-inset'],
                borderColor: previewPalette['--border'],
              }}
            >
              <div className="text-[11px] font-semibold tracking-wider uppercase opacity-75">
                CENTRAL DE ESTUDOS
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {demoPlans.map((plan) => (
                  <div
                    key={plan.name}
                    className="rounded-xl overflow-hidden border"
                    style={{
                      background: previewPalette['--canvas-inset'],
                      borderColor: previewPalette['--border'],
                      borderRadius: `${st.prepWidgetRadiusPx ?? 12}px`,
                    }}
                  >
                    <div
                      className="px-2.5 py-2 flex items-center justify-between gap-1 text-white"
                      style={{ background: plan.color }}
                    >
                      <span
                        className="font-semibold truncate"
                        style={{ fontSize: `${Math.round(11 * widgetFontScale)}px` }}
                      >
                        {plan.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full bg-black/35 text-[9px] font-semibold whitespace-nowrap">
                        {plan.days}
                      </span>
                    </div>
                    <div className="p-2.5 space-y-2">
                      <div className="flex items-baseline gap-1">
                        <span
                          className="font-bold tabular-nums leading-none"
                          style={{
                            color: plan.color,
                            fontSize: `${Math.round(17 * widgetFontScale)}px`,
                          }}
                        >
                          {plan.perDay}
                        </span>
                        <span className="text-[9.5px] opacity-65">cards/day</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="flex-1 h-1 rounded-full bg-black/25 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${plan.pct}%`, background: plan.color }}
                          />
                        </div>
                        <span className="text-[9px] opacity-65 tabular-nums">{plan.progress}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Aparência avançada + Frases Motivacionais */}
      <div
        className="p-5 rounded-[18px] space-y-4"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <div className="font-semibold text-[13.5px]">Aparência dos Cards da Central de Estudos</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <OswSlider
            label="Raio de Arredondamento"
            value={st.prepWidgetRadiusPx ?? 16}
            min={8}
            max={28}
            suffix=" px"
            onChange={(v) => patchSt({ prepWidgetRadiusPx: v })}
          />
          <OswSlider
            label="Opacidade dos Planos"
            value={st.prepWidgetOpacityPct ?? 95}
            min={45}
            max={100}
            suffix="%"
            onChange={(v) => patchSt({ prepWidgetOpacityPct: v })}
          />
          <OswSlider
            label="Desfoque (Blur)"
            value={st.prepWidgetBlurPx ?? 14}
            min={0}
            max={28}
            suffix=" px"
            onChange={(v) => patchSt({ prepWidgetBlurPx: v })}
          />
        </div>
      </div>

      <div
        className="p-5 rounded-[18px] space-y-3"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <div className="font-semibold text-[13.5px]">Frases Motivacionais Rotativas</div>
        <div className="flex gap-2">
          <input
            type="text"
            value={newQuote}
            onChange={(e) => setNewQuote(e.target.value)}
            placeholder="Adicionar frase motivacional para dias de revisão..."
            className="flex-1 h-9 px-3.5 rounded-full text-[12px] outline-none"
            style={{ background: 'var(--osw-inset)' }}
          />
          <button
            type="button"
            onClick={() => {
              if (!newQuote.trim()) return;
              patchSt({ prepQuotes: [...quotes, newQuote.trim()] });
              setNewQuote('');
            }}
            className="px-4 h-9 rounded-full text-[12px] font-semibold cursor-pointer"
            style={{ background: 'var(--osw-accent)', color: 'var(--osw-accent-fg)' }}
          >
            Adicionar
          </button>
        </div>

        <div className="space-y-1.5">
          {quotes.map((q, idx) => (
            <div
              key={idx}
              className="p-2.5 rounded-[12px] flex items-center justify-between gap-2 text-xs"
              style={{ background: 'var(--osw-panel)' }}
            >
              <span className="truncate">&ldquo;{q}&rdquo;</span>
              <button
                type="button"
                onClick={() => patchSt({ prepQuotes: quotes.filter((_, i) => i !== idx) })}
                className="p-1 rounded-full text-red-400 hover:bg-red-500/15 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. NOTAS HASHI (`hashi`) VISUAL & EXPIRY SETTINGS
// ============================================================================
export const HashiSettingsPage: React.FC<{
  settings: UserSettings;
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
}> = ({ settings, previewPalette, previewDark, onTogglePreviewDark, onCommit }) => {
  const def = createDefaultUserSettings();
  const st = { ...def.studyTools!, ...(settings.studyTools || {}) };

  const patchSt = (patch: Partial<typeof st>) => {
    onCommit({ ...settings, studyTools: { ...st, ...patch } });
  };

  const paperStyle = st.hashiPaperStyle || 'plain';
  const patternStyle: React.CSSProperties =
    paperStyle === 'lined'
      ? {
          backgroundImage:
            'repeating-linear-gradient(transparent, transparent 23px, rgba(148,163,184,0.22) 24px)',
        }
      : paperStyle === 'dotted'
        ? {
            backgroundImage: 'radial-gradient(rgba(148,163,184,0.32) 1.2px, transparent 1.2px)',
            backgroundSize: '16px 16px',
          }
        : paperStyle === 'grid'
          ? {
              backgroundImage:
                'linear-gradient(to right, rgba(148,163,184,0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.16) 1px, transparent 1px)',
              backgroundSize: '18px 18px',
            }
          : {};

  return (
    <div className="space-y-5">
      <OswPreviewCard
        title="Visualização do Papel — Notas Hashi"
        previewDark={previewDark}
        onToggleDark={onTogglePreviewDark}
        onReset={() =>
          patchSt({
            hashiFontSizePx: 14,
            hashiPaperStyle: 'plain',
            hashiPaperBg: '',
            hashiPaperFg: '',
            hashiCustomCss: '',
            hashiDefaultExpiry: 'never',
            hashiTrashGraceDays: 14,
          })
        }
        background={previewPalette['--bg']}
        foreground={previewPalette['--fg']}
      >
        <div
          className="w-full max-w-md p-4 rounded-2xl border space-y-2"
          style={{
            ...patternStyle,
            backgroundColor: st.hashiPaperBg || previewPalette['--canvas-inset'],
            color: st.hashiPaperFg || previewPalette['--fg'],
            borderColor: previewPalette['--border'],
          }}
        >
          <div className="flex items-center justify-between text-[10.5px] opacity-75">
            <span className="font-bold">Mnemônicos · Prioridade Alta</span>
            <span>#gramatica</span>
          </div>
          <p style={{ fontSize: `${st.hashiFontSizePx ?? 14}px` }} className="leading-relaxed">
            Exemplo de folha <b>{paperStyle}</b> com fonte de {st.hashiFontSizePx ?? 14}px para suas anotações rápidas.
          </p>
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
          <span>Estilo do Papel</span>
          <OswSegmented
            value={paperStyle}
            onChange={(v) => patchSt({ hashiPaperStyle: v })}
            options={[
              { value: 'plain', label: 'Liso' },
              { value: 'lined', label: 'Pautado' },
              { value: 'dotted', label: 'Pontilhado' },
              { value: 'grid', label: 'Quadriculado' },
            ]}
          />
        </div>

        <div
          className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
          style={{ background: 'var(--osw-panel)' }}
        >
          <span>Auto-Expiração Padrão ao Criar Nota</span>
          <OswSegmented
            value={st.hashiDefaultExpiry || 'never'}
            onChange={(v) => patchSt({ hashiDefaultExpiry: v })}
            options={[
              { value: 'never', label: 'Nunca' },
              { value: '7d', label: '7 Dias' },
              { value: '30d', label: '30 Dias' },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <OswSlider
            label="Tamanho da Fonte das Notas"
            value={st.hashiFontSizePx ?? 14}
            min={12}
            max={24}
            suffix=" px"
            onChange={(v) => patchSt({ hashiFontSizePx: v })}
          />
          <OswSlider
            label="Período de Graça na Lixeira"
            value={st.hashiTrashGraceDays ?? 14}
            min={1}
            max={60}
            suffix=" dias"
            onChange={(v) => patchSt({ hashiTrashGraceDays: v })}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <OswColorField
            label="Cor de Fundo do Papel"
            value={st.hashiPaperBg || ''}
            fallback={previewPalette['--canvas-inset']}
            onChange={(hex) => patchSt({ hashiPaperBg: hex })}
            onReset={() => patchSt({ hashiPaperBg: '' })}
          />
          <OswColorField
            label="Cor do Texto da Nota"
            value={st.hashiPaperFg || ''}
            fallback={previewPalette['--fg']}
            onChange={(hex) => patchSt({ hashiPaperFg: hex })}
            onReset={() => patchSt({ hashiPaperFg: '' })}
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium block">CSS Customizado para Notas Hashi (Opcional)</label>
          <textarea
            rows={2}
            value={st.hashiCustomCss || ''}
            onChange={(e) => patchSt({ hashiCustomCss: e.target.value })}
            placeholder="ex: border-left: 3px solid var(--accent-color); letter-spacing: 0.01em;"
            className="w-full p-3 rounded-[14px] font-mono text-xs outline-none"
            style={{ background: 'var(--osw-panel)', border: '1px solid var(--osw-hairline)' }}
          />
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. POMODORO DEDICATED SETTINGS PAGE (`pomodoro`)
// ============================================================================
export const PomodoroSettingsPage: React.FC<{
  settings: UserSettings;
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
  onUploadAsset: (file: File, onUrl: (url: string) => void) => Promise<void>;
  onToast: (msg: string) => void;
}> = ({
  settings,
  previewPalette,
  previewDark,
  onTogglePreviewDark,
  onCommit,
  onUploadAsset,
  onToast,
}) => {
  const def = createDefaultUserSettings();
  const st = {
    ...def.studyTools!,
    ...(settings.studyTools || {}),
    pomodoroColors: {
      ...def.studyTools!.pomodoroColors!,
      ...(settings.studyTools?.pomodoroColors || {}),
    },
  };

  const patchSt = (patch: Partial<typeof st>) => {
    onCommit({ ...settings, studyTools: { ...st, ...patch } });
  };

  const dyn = st.pomodoroDynamicMode !== false;
  const cols = st.pomodoroColors!;

  const chimeOptions: Array<{ value: PomodoroChimeKind; label: string }> = [
    { value: 'soft_bell', label: 'Sino Suave' },
    { value: 'zen_bowl', label: 'Tigela Zen' },
    { value: 'woodblock', label: 'Madeira' },
    { value: 'custom', label: 'Áudio Próprio' },
    { value: 'off', label: 'Mudo' },
  ];

  return (
    <div className="space-y-5">
      <OswPreviewCard
        title="Visualização — Ilha Flutuante Pomodoro"
        previewDark={previewDark}
        onToggleDark={onTogglePreviewDark}
        onReset={() => {
          onCommit({
            ...settings,
            pomodoroWorkMinutes: 25,
            pomodoroBreakMinutes: 5,
            studyTools: {
              ...st,
              pomodoroLongBreakMinutes: 15,
              pomodoroCyclesBeforeLong: 4,
              pomodoroDailyGoalCycles: 4,
              pomodoroAutoStartNext: false,
              pomodoroIslandStyle: 'minimal',
              pomodoroDynamicMode: true,
              pomodoroOpacityPct: 94,
              pomodoroBlurPx: 16,
              pomodoroColors: def.studyTools!.pomodoroColors,
            },
          });
        }}
        background={previewPalette['--bg']}
        foreground={previewPalette['--fg']}
      >
        <div
          className="px-5 py-3 rounded-full border shadow-xl flex items-center gap-3"
          style={{
            background: dyn ? previewPalette['--canvas-inset'] : cols.bg,
            color: dyn ? previewPalette['--fg'] : cols.digits,
            borderColor: previewPalette['--border'],
            opacity: (st.pomodoroOpacityPct ?? 94) / 100,
          }}
        >
          <Timer
            className="w-4 h-4"
            style={{ color: dyn ? previewPalette['--accent-color'] : cols.icon }}
          />
          <span className="font-mono font-bold text-base tabular-nums">
            {String(settings.pomodoroWorkMinutes || 25).padStart(2, '0')}:00
          </span>
          <span
            className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold"
            style={{
              background: dyn ? previewPalette['--accent-color'] : cols.accent,
              color: '#111827',
            }}
          >
            {st.pomodoroIslandStyle === 'dashboard' ? 'Dashboard' : 'Minimal'}
          </span>
        </div>
      </OswPreviewCard>

      {/* Durations & Auto-start */}
      <div
        className="p-5 rounded-[18px] space-y-4"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <OswToggleRow
          title="Ativar Timer Pomodoro"
          desc="Exibe ou remove o Pomodoro do aplicativo. No celular ele aparece integrado na barra superior/revisor (nunca cobrindo os cartões); no computador aparece como ilha discreta."
          checked={Boolean(st.pomodoroEnabled)}
          onChange={(v) => {
            patchSt({ pomodoroEnabled: v });
            onToast(v ? 'Pomodoro ativado!' : 'Pomodoro removido da tela.');
          }}
        />

        <div
          className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
          style={{ background: 'var(--osw-panel)' }}
        >
          <span>Estilo Padrão no Computador</span>
          <OswSegmented
            value={st.pomodoroIslandStyle || 'minimal'}
            onChange={(v) => patchSt({ pomodoroIslandStyle: v })}
            options={[
              { value: 'minimal', label: 'Minimal (Compacta)' },
              { value: 'dashboard', label: 'Dashboard (Gráfico)' },
              { value: 'off', label: 'Recolhida' },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <OswSlider
            label="Tempo de Foco"
            value={settings.pomodoroWorkMinutes || 25}
            min={5}
            max={90}
            step={5}
            suffix=" min"
            onChange={(v) => onCommit({ ...settings, pomodoroWorkMinutes: v })}
          />
          <OswSlider
            label="Pausa Curta"
            value={settings.pomodoroBreakMinutes || 5}
            min={1}
            max={30}
            suffix=" min"
            onChange={(v) => onCommit({ ...settings, pomodoroBreakMinutes: v })}
          />
          <OswSlider
            label="Pausa Longa"
            value={st.pomodoroLongBreakMinutes || 15}
            min={5}
            max={45}
            step={5}
            suffix=" min"
            onChange={(v) => patchSt({ pomodoroLongBreakMinutes: v })}
          />
          <OswSlider
            label="Sessões até Pausa Longa"
            value={st.pomodoroCyclesBeforeLong || 4}
            min={2}
            max={8}
            suffix=" ciclos"
            onChange={(v) => patchSt({ pomodoroCyclesBeforeLong: v })}
          />
        </div>

        <OswToggleRow
          title="Auto-iniciar Próxima Fase"
          desc="Transita automaticamente entre Foco e Pausa sem exigir clique manual."
          checked={Boolean(st.pomodoroAutoStartNext)}
          onChange={(v) => patchSt({ pomodoroAutoStartNext: v })}
        />
      </div>

      {/* Start/End Sounds + Test + Custom Upload + Ambient */}
      <div
        className="p-5 rounded-[18px] space-y-4"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <div className="font-semibold text-[13.5px]">Sons de Início, Fim e Ambiente</div>

        {/* Start Sound */}
        <div
          className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
          style={{ background: 'var(--osw-panel)' }}
        >
          <span className="font-medium">Som ao Iniciar Foco</span>
          <div className="flex flex-wrap items-center gap-2">
            <OswSegmented
              compact
              value={st.pomodoroStartChime || 'soft_bell'}
              onChange={(v) => patchSt({ pomodoroStartChime: v })}
              options={chimeOptions}
            />
            <button
              type="button"
              onClick={() =>
                playPomodoroChime(
                  st.pomodoroStartChime || 'soft_bell',
                  st.pomodoroCustomStartSoundUrl
                )
              }
              className="px-3 h-8 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={{ background: 'var(--osw-inset)' }}
            >
              <Volume2 className="w-3.5 h-3.5" /> Testar Som
            </button>
            {st.pomodoroStartChime === 'custom' && (
              <label
                className="px-3 h-8 rounded-full text-[11.5px] inline-flex items-center gap-1 cursor-pointer"
                style={{ background: 'var(--osw-accent)', color: 'var(--osw-accent-fg)' }}
              >
                <Upload className="w-3 h-3" /> Enviar Áudio
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      void onUploadAsset(f, (url) => {
                        patchSt({ pomodoroCustomStartSoundUrl: url });
                        onToast('Áudio de início importado!');
                      });
                    }
                  }}
                />
              </label>
            )}
          </div>
        </div>

        {/* End Sound */}
        <div
          className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
          style={{ background: 'var(--osw-panel)' }}
        >
          <span className="font-medium">Som ao Concluir Fase</span>
          <div className="flex flex-wrap items-center gap-2">
            <OswSegmented
              compact
              value={st.pomodoroEndChime || 'zen_bowl'}
              onChange={(v) => patchSt({ pomodoroEndChime: v, pomodoroChime: v })}
              options={chimeOptions}
            />
            <button
              type="button"
              onClick={() =>
                playPomodoroChime(
                  st.pomodoroEndChime || 'zen_bowl',
                  st.pomodoroCustomEndSoundUrl
                )
              }
              className="px-3 h-8 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={{ background: 'var(--osw-inset)' }}
            >
              <Volume2 className="w-3.5 h-3.5" /> Testar Som
            </button>
            {st.pomodoroEndChime === 'custom' && (
              <label
                className="px-3 h-8 rounded-full text-[11.5px] inline-flex items-center gap-1 cursor-pointer"
                style={{ background: 'var(--osw-accent)', color: 'var(--osw-accent-fg)' }}
              >
                <Upload className="w-3 h-3" /> Enviar Áudio
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      void onUploadAsset(f, (url) => {
                        patchSt({ pomodoroCustomEndSoundUrl: url });
                        onToast('Áudio de conclusão importado!');
                      });
                    }
                  }}
                />
              </label>
            )}
          </div>
        </div>

        <div
          className="p-3.5 rounded-[14px] flex flex-wrap items-center justify-between gap-3"
          style={{ background: 'var(--osw-panel)' }}
        >
          <span>Som Ambiente Contínuo no Foco</span>
          <OswSegmented
            value={st.pomodoroSoundscape || 'off'}
            onChange={(v) => patchSt({ pomodoroSoundscape: v })}
            options={[
              { value: 'off', label: 'Desligado' },
              { value: 'rain', label: 'Chuva Suave' },
              { value: 'brown_noise', label: 'Ruído Marrom' },
              { value: 'forest', label: 'Floresta' },
            ]}
          />
        </div>
      </div>

      {/* Island Appearance & Colors */}
      <div
        className="p-5 rounded-[18px] space-y-4"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <OswToggleRow
          title="Modo Dinâmico (Sincronizar Cores com o Tema Atual)"
          desc="Desative para personalizar Fundo, Destaque, Dígitos e Ícone da ilha Pomodoro."
          checked={dyn}
          onChange={(v) => patchSt({ pomodoroDynamicMode: v })}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <OswSlider
            label="Opacidade da Ilha"
            value={st.pomodoroOpacityPct ?? 94}
            min={35}
            max={100}
            suffix="%"
            onChange={(v) => patchSt({ pomodoroOpacityPct: v })}
          />
          <OswSlider
            label="Blur da Ilha"
            value={st.pomodoroBlurPx ?? 16}
            min={0}
            max={28}
            suffix=" px"
            onChange={(v) => patchSt({ pomodoroBlurPx: v })}
          />
        </div>

        {!dyn && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <OswColorField
              label="Fundo"
              value={cols.bg}
              onChange={(hex) => patchSt({ pomodoroColors: { ...cols, bg: hex } })}
            />
            <OswColorField
              label="Destaque"
              value={cols.accent}
              onChange={(hex) => patchSt({ pomodoroColors: { ...cols, accent: hex } })}
            />
            <OswColorField
              label="Dígitos"
              value={cols.digits}
              onChange={(hex) => patchSt({ pomodoroColors: { ...cols, digits: hex } })}
            />
            <OswColorField
              label="Ícone"
              value={cols.icon}
              onChange={(hex) => patchSt({ pomodoroColors: { ...cols, icon: hex } })}
            />
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 4. MENSAGENS DO MOCHI (`mochi`) DEDICATED PAGE
// ============================================================================
export const MochiMessagesSettingsPage: React.FC<{
  settings: UserSettings;
  previewPalette: ThemeTokens;
  previewDark: boolean;
  onTogglePreviewDark: () => void;
  onCommit: (next: UserSettings) => void;
  onUploadAsset: (file: File, onUrl: (url: string) => void) => Promise<void>;
  onToast: (msg: string) => void;
}> = ({
  settings,
  previewPalette,
  previewDark,
  onTogglePreviewDark,
  onCommit,
  onUploadAsset,
  onToast,
}) => {
  const [newMsg, setNewMsg] = useState('');
  const [sampleIdx, setSampleIdx] = useState(0);
  const def = createDefaultUserSettings();
  const gam = { ...def.gamification, ...settings.gamification };

  const patchGam = (patch: Partial<typeof gam>) => {
    onCommit({ ...settings, gamification: { ...gam, ...patch } });
  };

  const mochiName = gam.mochiName || 'Mochi';
  const mochiAvatar = gam.mochiAvatarUrl || '/assets/onigiri/nook/motivated_mochi.webp';
  const msgs = gam.mochiMessages.length > 0 ? gam.mochiMessages : def.gamification.mochiMessages;

  return (
    <div className="space-y-5">
      <OswPreviewCard
        title="Visualização ao Vivo — Mensagem do Mascote"
        previewDark={previewDark}
        onToggleDark={onTogglePreviewDark}
        extraRight={
          <button
            type="button"
            onClick={() => {
              const next = (sampleIdx + 1) % msgs.length;
              setSampleIdx(next);
              onToast(`${mochiName}: ${msgs[next]}`);
            }}
            className="px-3 h-8 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            style={{ background: 'var(--osw-accent)', color: 'var(--osw-accent-fg)' }}
          >
            <Bell className="w-3.5 h-3.5" /> Testar Notificação
          </button>
        }
        background={previewPalette['--bg']}
        foreground={previewPalette['--fg']}
      >
        <div
          className="px-4 py-3 rounded-2xl border shadow-xl flex items-center gap-3 max-w-md"
          style={{
            background: previewPalette['--canvas-inset'],
            borderColor: previewPalette['--border'],
            color: gam.mochiTextColor || previewPalette['--fg'],
          }}
        >
          <img
            src={resolveMediaUrl(mochiAvatar)}
            alt={mochiName}
            className="w-9 h-9 rounded-full object-contain shrink-0"
          />
          <div className="text-xs">
            <div className="text-[10px] font-bold uppercase opacity-70">{mochiName}</div>
            <div className="font-semibold">{msgs[sampleIdx % msgs.length]}</div>
          </div>
        </div>
      </OswPreviewCard>

      <div
        className="p-5 rounded-[18px] space-y-4"
        style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
      >
        <OswToggleRow
          title="Ativar Mensagens Motivacionais durante a Revisão"
          checked={gam.mochiEnabled}
          onChange={(v) => patchGam({ mochiEnabled: v })}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div
            className="p-3.5 rounded-[14px] space-y-1.5"
            style={{ background: 'var(--osw-panel)' }}
          >
            <label className="text-xs font-medium block">Nome do Mascote</label>
            <input
              type="text"
              value={mochiName}
              onChange={(e) => patchGam({ mochiName: e.target.value })}
              className="w-full h-9 px-3.5 rounded-full text-[12px] outline-none"
              style={{ background: 'var(--osw-inset)' }}
            />
          </div>

          <div
            className="p-3.5 rounded-[14px] flex items-center justify-between gap-2"
            style={{ background: 'var(--osw-panel)' }}
          >
            <div className="flex items-center gap-2.5">
              <img
                src={resolveMediaUrl(mochiAvatar)}
                alt="Mochi"
                className="w-9 h-9 rounded-lg object-contain"
              />
              <span className="text-xs font-medium">Avatar do Mochi</span>
            </div>
            <label
              className="px-3 h-8 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              style={{ background: 'var(--osw-inset)' }}
            >
              <Upload className="w-3.5 h-3.5" /> Trocar
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onUploadAsset(f, (url) => patchGam({ mochiAvatarUrl: url }));
                }}
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <OswSlider
            label="Frequência de Aparição"
            value={gam.mochiInterval || 15}
            min={3}
            max={50}
            suffix=" cartões"
            onChange={(v) => patchGam({ mochiInterval: v })}
          />
          <OswColorField
            label="Cor do Texto da Mensagem"
            value={gam.mochiTextColor || ''}
            fallback={previewPalette['--fg']}
            onChange={(hex) => patchGam({ mochiTextColor: hex })}
            onReset={() => patchGam({ mochiTextColor: '' })}
          />
        </div>

        {/* Full Message List Editor */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[12.5px]">
              Lista de Mensagens ({gam.mochiMessages.length})
            </span>
            <button
              type="button"
              onClick={() => {
                patchGam({ mochiMessages: [...def.gamification.mochiMessages] });
                onToast('Mensagens padrão da Mochi restauradas');
              }}
              className="px-3 py-1 rounded-full text-[11px] inline-flex items-center gap-1 cursor-pointer"
              style={{ background: 'var(--osw-inset)' }}
            >
              <RotateCcw className="w-3 h-3" /> Restaurar Padrões
            </button>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={newMsg}
              onChange={(e) => setNewMsg(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newMsg.trim()) {
                  patchGam({ mochiMessages: [...gam.mochiMessages, newMsg.trim()] });
                  setNewMsg('');
                }
              }}
              placeholder="Nova mensagem motivacional..."
              className="flex-1 h-9 px-3.5 rounded-full text-[12px] outline-none"
              style={{ background: 'var(--osw-inset)' }}
            />
            <button
              type="button"
              onClick={() => {
                if (!newMsg.trim()) return;
                patchGam({ mochiMessages: [...gam.mochiMessages, newMsg.trim()] });
                setNewMsg('');
              }}
              className="px-4 h-9 rounded-full text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              style={{ background: 'var(--osw-accent)', color: 'var(--osw-accent-fg)' }}
            >
              <Plus className="w-3.5 h-3.5" /> Adicionar
            </button>
          </div>

          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {gam.mochiMessages.map((msg, idx) => (
              <div
                key={idx}
                className="p-2 rounded-[12px] flex items-center gap-2"
                style={{ background: 'var(--osw-panel)' }}
              >
                <input
                  type="text"
                  value={msg}
                  onChange={(e) => {
                    const copy = [...gam.mochiMessages];
                    copy[idx] = e.target.value;
                    patchGam({ mochiMessages: copy });
                  }}
                  className="flex-1 h-8 px-3 rounded-full text-[12px] outline-none bg-transparent"
                />
                <button
                  type="button"
                  onClick={() =>
                    patchGam({
                      mochiMessages: gam.mochiMessages.filter((_, i) => i !== idx),
                    })
                  }
                  className="p-1.5 rounded-full text-red-400 hover:bg-red-500/15 cursor-pointer"
                  title="Excluir frase"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
