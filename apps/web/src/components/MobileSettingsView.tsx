import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  Download,
  Hand,
  HardDrive,
  Monitor,
  Smartphone,
  Sparkles,
  Trash2,
  Vibrate,
  Volume2,
  Wifi,
} from 'lucide-react';
import {
  createDefaultMobileSettings,
  type MobileAppSettings,
  type MobileHapticsIntensity,
  type MobileInputMode,
  type MobileRatingOrder,
  type MobileRatingStyle,
  type MobileSwipeAction,
  type Note,
  type UserSettings,
} from '@kortex/shared';
import {
  getAppPlatform,
  scheduleMobileNotifications,
  sendTestNotification,
  triggerHaptic,
} from '../lib/nativeBridge.js';
import {
  cacheMediaFilesOffline,
  clearOfflineMediaCache,
  extractReferencedMediaFilenames,
  getOfflineMediaCacheStats,
  type OfflineMediaCacheStats,
} from '../lib/offlineMediaCache.js';

interface MobileSettingsViewProps {
  settings: UserSettings;
  notes?: Note[];
  compactDrawer?: boolean;
  onSave: (next: UserSettings) => void;
  onToast?: (msg: string) => void;
  onSwitchToClassicReviewer?: () => void;
}

const SWIPE_OPTIONS: Array<{ value: MobileSwipeAction; label: string }> = [
  { value: 'good', label: 'Bom (Good)' },
  { value: 'again', label: 'Não lembro (Again)' },
  { value: 'easy', label: 'Fácil (Easy)' },
  { value: 'hard', label: 'Difícil (Hard)' },
  { value: 'flip', label: 'Virar cartão' },
  { value: 'play_audio', label: 'Tocar áudio' },
  { value: 'undo', label: 'Desfazer revisão' },
  { value: 'bury', label: 'Enterrar cartão' },
  { value: 'flag', label: 'Marcar bandeira' },
  { value: 'none', label: 'Desativado' },
];

const AUDIO_SPEEDS = [0.75, 0.85, 1.0, 1.15, 1.25];

function SwitchRow({
  title,
  subtitle,
  checked,
  onToggle,
}: {
  title: string;
  subtitle?: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      className="p-3.5 rounded-[14px] flex items-center justify-between gap-3"
      style={{ background: 'var(--osw-panel, var(--surface-subtle))' }}
    >
      <div className="min-w-0">
        <div className="text-[13px] font-semibold leading-snug">{title}</div>
        {subtitle && (
          <div className="text-[11.5px] mt-0.5 leading-relaxed opacity-70">{subtitle}</div>
        )}
      </div>
      <button
        type="button"
        onClick={onToggle}
        role="switch"
        aria-checked={checked}
        className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer relative ${
          checked ? '' : 'opacity-65'
        }`}
        style={{
          background: checked ? 'var(--accent-color, #89b4fa)' : 'var(--border, #3c4158)',
        }}
      >
        <span
          className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

export const MobileSettingsView: React.FC<MobileSettingsViewProps> = ({
  settings,
  notes = [],
  compactDrawer = false,
  onSave,
  onToast,
  onSwitchToClassicReviewer,
}) => {
  const mobile: MobileAppSettings = useMemo(
    () => ({ ...createDefaultMobileSettings(), ...(settings.mobileSettings || {}) }),
    [settings.mobileSettings]
  );

  const platform = getAppPlatform();
  const [cacheStats, setCacheStats] = useState<OfflineMediaCacheStats>({
    supported: true,
    fileCount: 0,
    estimatedBytes: 0,
  });
  const [downloadingMedia, setDownloadingMedia] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{
    done: number;
    total: number;
    file: string;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const referencedMedia = useMemo(() => extractReferencedMediaFilenames(notes), [notes]);

  useEffect(() => {
    void getOfflineMediaCacheStats().then(setCacheStats);
  }, []);

  const updateMobile = (patch: Partial<MobileAppSettings>, toastLabel?: string) => {
    const nextMobile: MobileAppSettings = { ...mobile, ...patch };
    onSave({ ...settings, mobileSettings: nextMobile });
    if (toastLabel && onToast) onToast(toastLabel);
  };

  const handleNotificationChange = async (patch: Partial<MobileAppSettings>) => {
    const nextMobile: MobileAppSettings = { ...mobile, ...patch };
    onSave({ ...settings, mobileSettings: nextMobile });
    const res = await scheduleMobileNotifications(nextMobile);
    setStatusMessage(res.message);
    onToast?.(res.message);
  };

  const handleDownloadOfflineMedia = async () => {
    setDownloadingMedia(true);
    setStatusMessage(null);
    setDownloadProgress({ done: 0, total: referencedMedia.length, file: '' });
    try {
      const res = await cacheMediaFilesOffline(referencedMedia, {
        wifiOnly: mobile.downloadMediaWifiOnly,
        maxCacheMb: mobile.maxMediaCacheMb,
        onProgress: (done, total, file) => setDownloadProgress({ done, total, file }),
      });
      setStatusMessage(res.message);
      onToast?.(res.message);
      setCacheStats(await getOfflineMediaCacheStats());
    } finally {
      setDownloadingMedia(false);
      setDownloadProgress(null);
    }
  };

  const handleClearCache = async () => {
    await clearOfflineMediaCache();
    const updated = await getOfflineMediaCacheStats();
    setCacheStats(updated);
    const msg = 'Cache offline de áudio e imagens limpo.';
    setStatusMessage(msg);
    onToast?.(msg);
  };

  const cardSurfaceStyle: React.CSSProperties = compactDrawer
    ? {
        background: 'var(--surface-glass)',
        border: '1px solid var(--border-glass)',
      }
    : {
        background: 'var(--osw-surface)',
        border: '1px solid var(--osw-hairline)',
      };

  return (
    <div className={`space-y-4 ${compactDrawer ? 'pb-6' : 'pb-10'}`}>
      {/* Platform Header Banner */}
      <div className="p-4 rounded-[18px] flex flex-wrap items-center justify-between gap-3" style={cardSurfaceStyle}>
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: 'var(--accent-color)', color: 'var(--accent-fg)' }}
          >
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm">Configurações do Celular</div>
            <div className="text-[11.5px] opacity-70 truncate">
              Plataforma detectada:{' '}
              <b>
                {platform === 'android'
                  ? 'App Android Nativo'
                  : platform === 'ios'
                    ? 'App iOS Nativo'
                    : platform === 'desktop'
                      ? 'App Desktop (pré-visualizando perfil celular)'
                      : 'Navegador Web / PWA'}
              </b>
            </div>
          </div>
        </div>
        {onSwitchToClassicReviewer && (
          <button
            type="button"
            onClick={onSwitchToClassicReviewer}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 cursor-pointer hover:opacity-90"
            style={{ borderColor: 'var(--border)' }}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Usar Revisor Clássico</span>
          </button>
        )}
      </div>

      {statusMessage && (
        <div
          className="px-4 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2 border"
          style={{
            background: 'color-mix(in srgb, var(--accent-color) 12%, transparent)',
            borderColor: 'color-mix(in srgb, var(--accent-color) 35%, transparent)',
          }}
        >
          <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-color)' }} />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* SECTION 1: AVALIAÇÃO, BOTÕES & GESTOS */}
      <div className="p-4 sm:p-5 rounded-[18px] space-y-4" style={cardSurfaceStyle}>
        <div className="flex items-center gap-2 text-[11px] font-bold tracking-wider uppercase opacity-65">
          <Hand className="w-3.5 h-3.5" />
          <span>AVALIAÇÃO, BOTÕES & GESTOS</span>
        </div>

        <SwitchRow
          title="Usar Revisor Mobile-First no Celular"
          subtitle="Cartão 3D com orelha dobrada, player de áudio com onda sonora e botões ergonômicos."
          checked={mobile.useMobileReviewer}
          onToggle={() =>
            updateMobile({ useMobileReviewer: !mobile.useMobileReviewer }, 'Modo do revisor atualizado')
          }
        />

        {/* Input Mode */}
        <div className="space-y-1.5">
          <div className="text-xs font-semibold">Como você quer responder os cartões?</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                {
                  value: 'buttons_and_gestures',
                  title: 'Botões + Gestos',
                  desc: '4 botões embaixo + deslizar cartão',
                },
                {
                  value: 'buttons_only',
                  title: 'Somente Botões',
                  desc: 'Apenas os 4 botões de avaliação',
                },
                {
                  value: 'gestures_only',
                  title: 'Somente Gestos',
                  desc: 'Tela limpa apenas com swipe',
                },
              ] as Array<{ value: MobileInputMode; title: string; desc: string }>
            ).map((opt) => {
              const active = mobile.inputMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    void triggerHaptic('light', mobile.hapticsIntensity);
                    updateMobile({ inputMode: opt.value });
                  }}
                  className="p-3 rounded-xl text-left border transition-all cursor-pointer"
                  style={{
                    background: active
                      ? 'color-mix(in srgb, var(--accent-color) 16%, transparent)'
                      : 'var(--osw-panel, var(--surface-subtle))',
                    borderColor: active ? 'var(--accent-color)' : 'var(--border)',
                  }}
                >
                  <div className="text-xs font-bold">{opt.title}</div>
                  <div className="text-[11px] opacity-70 mt-0.5">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Rating Button Style + Order */}
        {mobile.inputMode !== 'gestures_only' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold">Estilo dos Botões de Avaliação</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { value: 'expressive_circles', label: 'Círculos + Rostinhos' },
                    { value: 'classic_pills', label: 'Botões Clássicos' },
                  ] as Array<{ value: MobileRatingStyle; label: string }>
                ).map((opt) => {
                  const active = mobile.ratingButtonStyle === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updateMobile({ ratingButtonStyle: opt.value })}
                      className="px-3 py-2.5 rounded-xl text-xs font-semibold border cursor-pointer"
                      style={{
                        background: active
                          ? 'color-mix(in srgb, var(--accent-color) 18%, transparent)'
                          : 'var(--osw-panel, var(--surface-subtle))',
                        borderColor: active ? 'var(--accent-color)' : 'var(--border)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold">Ordem dos Botões</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { value: 'easy_to_again', label: 'Fácil → Não lembro' },
                    { value: 'again_to_easy', label: 'Não lembro → Fácil' },
                  ] as Array<{ value: MobileRatingOrder; label: string }>
                ).map((opt) => {
                  const active = mobile.ratingButtonOrder === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updateMobile({ ratingButtonOrder: opt.value })}
                      className="px-3 py-2.5 rounded-xl text-xs font-semibold border cursor-pointer"
                      style={{
                        background: active
                          ? 'color-mix(in srgb, var(--accent-color) 18%, transparent)'
                          : 'var(--osw-panel, var(--surface-subtle))',
                        borderColor: active ? 'var(--accent-color)' : 'var(--border)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <SwitchRow
            title="Mostrar Intervalos FSRS nos Botões"
            subtitle="Exibe o tempo previsto (ex.: 10m, 1d, 4d) sob cada botão."
            checked={mobile.showIntervalsOnMobileButtons}
            onToggle={() =>
              updateMobile({ showIntervalsOnMobileButtons: !mobile.showIntervalsOnMobileButtons })
            }
          />
          <SwitchRow
            title="Efeito 3D + Orelha Dobrada no Cartão"
            subtitle="Gira o cartão em 3D com canto dobrado ao revelar o Verso."
            checked={mobile.cardFlipStyle === '3d_fold_card'}
            onToggle={() =>
              updateMobile({
                cardFlipStyle:
                  mobile.cardFlipStyle === '3d_fold_card' ? 'flat_card' : '3d_fold_card',
              })
            }
          />
        </div>

        {/* Swipe direction mapping */}
        {mobile.inputMode !== 'buttons_only' && (
          <div className="space-y-2 pt-1">
            <div className="text-xs font-semibold">Mapeamento dos Gestos de Arrastar (Swipe)</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  { key: 'swipeRight', label: 'Arrastar para Direita (→)' },
                  { key: 'swipeLeft', label: 'Arrastar para Esquerda (←)' },
                  { key: 'swipeUp', label: 'Arrastar para Cima (↑)' },
                  { key: 'swipeDown', label: 'Arrastar para Baixo (↓)' },
                ] as const
              ).map(({ key, label }) => (
                <label
                  key={key}
                  className="p-3 rounded-xl flex flex-col gap-1.5"
                  style={{ background: 'var(--osw-panel, var(--surface-subtle))' }}
                >
                  <span className="text-[11px] font-semibold opacity-75">{label}</span>
                  <select
                    value={mobile[key]}
                    onChange={(e) =>
                      updateMobile({ [key]: e.target.value as MobileSwipeAction })
                    }
                    className="oni-input px-2.5 py-2 text-xs font-medium"
                  >
                    {SWIPE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Tap actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label
            className="p-3 rounded-xl flex flex-col gap-1.5"
            style={{ background: 'var(--osw-panel, var(--surface-subtle))' }}
          >
            <span className="text-[11px] font-semibold opacity-75">Toque simples no cartão</span>
            <select
              value={mobile.tapCardAction}
              onChange={(e) =>
                updateMobile({
                  tapCardAction: e.target.value as MobileAppSettings['tapCardAction'],
                })
              }
              className="oni-input px-2.5 py-2 text-xs font-medium"
            >
              <option value="flip">Virar Frente / Verso</option>
              <option value="play_audio">Tocar Áudio</option>
              <option value="none">Nenhuma ação</option>
            </select>
          </label>
          <label
            className="p-3 rounded-xl flex flex-col gap-1.5"
            style={{ background: 'var(--osw-panel, var(--surface-subtle))' }}
          >
            <span className="text-[11px] font-semibold opacity-75">Toque duplo no cartão</span>
            <select
              value={mobile.doubleTapAction}
              onChange={(e) =>
                updateMobile({
                  doubleTapAction: e.target.value as MobileAppSettings['doubleTapAction'],
                })
              }
              className="oni-input px-2.5 py-2 text-xs font-medium"
            >
              <option value="play_audio">Tocar Áudio / TTS</option>
              <option value="flag">Marcar Bandeira</option>
              <option value="undo">Desfazer última revisão</option>
              <option value="none">Desativado</option>
            </select>
          </label>
        </div>

        <SwitchRow
          title="Zonas de Toque Rápido (Esquerda / Centro / Direita)"
          subtitle="No Verso: tocar à esquerda = Não lembro, centro = Difícil, direita = Bom."
          checked={mobile.tapZonesEnabled}
          onToggle={() => updateMobile({ tapZonesEnabled: !mobile.tapZonesEnabled })}
        />
      </div>

      {/* SECTION 2: TELA, ERGONOMIA & VIBRAÇÃO */}
      <div className="p-4 sm:p-5 rounded-[18px] space-y-4" style={cardSurfaceStyle}>
        <div className="flex items-center gap-2 text-[11px] font-bold tracking-wider uppercase opacity-65">
          <Vibrate className="w-3.5 h-3.5" />
          <span>TELA, FONTE, UMA MÃO & VIBRAÇÃO</span>
        </div>

        {/* Font scale slider with live preview */}
        <div
          className="p-3.5 rounded-[14px] space-y-2.5"
          style={{ background: 'var(--osw-panel, var(--surface-subtle))' }}
        >
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>Tamanho do Texto no Cartão</span>
            <span
              className="px-2 py-0.5 rounded-full text-[11px] font-bold"
              style={{
                background: 'color-mix(in srgb, var(--accent-color) 18%, transparent)',
                color: 'var(--accent-color)',
              }}
            >
              {mobile.cardFontScalePct}%
            </span>
          </div>
          <input
            type="range"
            min={80}
            max={160}
            step={5}
            value={mobile.cardFontScalePct}
            onChange={(e) => updateMobile({ cardFontScalePct: Number(e.target.value) })}
            className="w-full accent-[var(--accent-color)] cursor-pointer"
          />
          <div
            className="p-3 rounded-xl border text-center font-semibold transition-all"
            style={{
              borderColor: 'var(--border)',
              fontSize: `${Math.round(16 * (mobile.cardFontScalePct / 100))}px`,
            }}
          >
            Do you think Friends is cringey?
          </div>
        </div>

        {/* One-Handed + Haptics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold">Modo Uma Mão</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { value: 'off', label: 'Normal' },
                  { value: 'right', label: 'Destro' },
                  { value: 'left', label: 'Canhoto' },
                ] as const
              ).map((opt) => {
                const active = mobile.oneHandedMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updateMobile({ oneHandedMode: opt.value })}
                    className="py-2 rounded-xl text-xs font-semibold border cursor-pointer"
                    style={{
                      background: active
                        ? 'color-mix(in srgb, var(--accent-color) 18%, transparent)'
                        : 'var(--osw-panel, var(--surface-subtle))',
                      borderColor: active ? 'var(--accent-color)' : 'var(--border)',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-semibold">Vibração Tátil (Haptics)</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { value: 'off', label: 'Off' },
                  { value: 'light', label: 'Leve' },
                  { value: 'medium', label: 'Média' },
                  { value: 'strong', label: 'Forte' },
                ] as Array<{ value: MobileHapticsIntensity; label: string }>
              ).map((opt) => {
                const active = mobile.hapticsIntensity === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      updateMobile({ hapticsIntensity: opt.value });
                      void triggerHaptic('medium', opt.value);
                    }}
                    className="py-2 rounded-xl text-xs font-semibold border cursor-pointer"
                    style={{
                      background: active
                        ? 'color-mix(in srgb, var(--accent-color) 18%, transparent)'
                        : 'var(--osw-panel, var(--surface-subtle))',
                      borderColor: active ? 'var(--accent-color)' : 'var(--border)',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <SwitchRow
            title="Manter Tela Ligada ao Estudar"
            subtitle="Evita que o celular apague a tela enquanto você pensa na resposta."
            checked={mobile.keepScreenAwake}
            onToggle={() => updateMobile({ keepScreenAwake: !mobile.keepScreenAwake })}
          />
          <SwitchRow
            title="Modo Imersivo (Tela Cheia)"
            subtitle="Oculta a barra de status do sistema durante a sessão de revisão."
            checked={mobile.immersiveStudyMode}
            onToggle={() => updateMobile({ immersiveStudyMode: !mobile.immersiveStudyMode })}
          />
          <SwitchRow
            title="Usar Layout Desktop Completo no Celular"
            subtitle="Desative para usar o App Mobile Dedicado com barra inferior e cartão rápido."
            checked={Boolean(mobile.preferDesktopLayout)}
            onToggle={() =>
              updateMobile({ preferDesktopLayout: !mobile.preferDesktopLayout })
            }
          />
        </div>

        <SwitchRow
          title="Ativar Timer Pomodoro no Estudo"
          subtitle="Quando ativado no celular, aparece como um mini controle discreto na barra (nunca na frente dos cartões)."
          checked={Boolean(settings.studyTools?.pomodoroEnabled)}
          onToggle={() => {
            const nextEnabled = !settings.studyTools?.pomodoroEnabled;
            onSave({
              ...settings,
              studyTools: {
                ...settings.studyTools!,
                pomodoroEnabled: nextEnabled,
              },
            });
            onToast?.(nextEnabled ? 'Pomodoro ativado na barra discreta' : 'Pomodoro desativado');
          }}
        />
      </div>

      {/* SECTION 3: ÁUDIO, OFFLINE & DADOS MÓVEIS */}
      <div className="p-4 sm:p-5 rounded-[18px] space-y-4" style={cardSurfaceStyle}>
        <div className="flex items-center gap-2 text-[11px] font-bold tracking-wider uppercase opacity-65">
          <Volume2 className="w-3.5 h-3.5" />
          <span>ÁUDIO, CACHE OFFLINE & DADOS MÓVEIS</span>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-semibold">Velocidade Padrão do Áudio no Cartão</div>
          <div className="flex flex-wrap gap-1.5">
            {AUDIO_SPEEDS.map((spd) => {
              const active = Math.abs((mobile.defaultAudioSpeed || 1) - spd) < 0.01;
              return (
                <button
                  key={spd}
                  type="button"
                  onClick={() => updateMobile({ defaultAudioSpeed: spd })}
                  className="px-3.5 py-2 rounded-full text-xs font-bold border cursor-pointer"
                  style={{
                    background: active
                      ? 'var(--accent-color)'
                      : 'var(--osw-panel, var(--surface-subtle))',
                    color: active ? 'var(--accent-fg)' : 'inherit',
                    borderColor: active ? 'var(--accent-color)' : 'var(--border)',
                  }}
                >
                  {spd.toFixed(spd === 1 ? 1 : 2)}x
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <SwitchRow
            title="Reprodução Automática de Áudio"
            subtitle="Toca o áudio automaticamente ao exibir a Frente ou virar o Verso."
            checked={mobile.autoPlayAudio}
            onToggle={() => updateMobile({ autoPlayAudio: !mobile.autoPlayAudio })}
          />
          <SwitchRow
            title="Baixar Mídias Apenas no Wi-Fi"
            subtitle="Economiza seu 4G/5G ao sincronizar áudios e imagens dos baralhos."
            checked={mobile.downloadMediaWifiOnly}
            onToggle={() =>
              updateMobile({ downloadMediaWifiOnly: !mobile.downloadMediaWifiOnly })
            }
          />
        </div>

        {/* Offline Media Cache Box */}
        <div
          className="p-4 rounded-[14px] space-y-3 border"
          style={{
            background: 'var(--osw-panel, var(--surface-subtle))',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <HardDrive className="w-4 h-4" style={{ color: 'var(--accent-color)' }} />
              <div>
                <div className="text-xs font-bold">Armazenamento Offline de Mídias</div>
                <div className="text-[11px] opacity-70">
                  {cacheStats.fileCount} arquivos em cache (
                  {(cacheStats.estimatedBytes / (1024 * 1024)).toFixed(1)} MB) •{' '}
                  {referencedMedia.length} mídias encontradas na sua coleção
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={downloadingMedia}
                onClick={() => void handleDownloadOfflineMedia()}
                className="onigiri-btn-primary px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadingMedia ? 'Baixando...' : 'Baixar Mídias Offline'}</span>
              </button>
              {cacheStats.fileCount > 0 && (
                <button
                  type="button"
                  disabled={downloadingMedia}
                  onClick={() => void handleClearCache()}
                  className="px-3 py-2 rounded-xl text-xs font-semibold border text-red-400 border-red-400/30 hover:bg-red-500/10 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Limpar</span>
                </button>
              )}
            </div>
          </div>

          {downloadProgress && downloadProgress.total > 0 && (
            <div className="space-y-1">
              <div className="h-2 rounded-full overflow-hidden bg-black/25">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.round((downloadProgress.done / downloadProgress.total) * 100)}%`,
                    background: 'var(--accent-color)',
                  }}
                />
              </div>
              <div className="text-[11px] opacity-75 truncate">
                Baixando {downloadProgress.done}/{downloadProgress.total}: {downloadProgress.file}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 4: LEMBRETES, OFENSIVA & SYNC AUTOMÁTICO */}
      <div className="p-4 sm:p-5 rounded-[18px] space-y-4" style={cardSurfaceStyle}>
        <div className="flex items-center gap-2 text-[11px] font-bold tracking-wider uppercase opacity-65">
          <Bell className="w-3.5 h-3.5" />
          <span>LEMBRETES, OFENSIVA & SINCRONIZAÇÃO</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <SwitchRow
            title="Lembrete Diário de Estudo"
            subtitle="Notificação no celular no horário escolhido."
            checked={mobile.dailyReminderEnabled}
            onToggle={() =>
              void handleNotificationChange({
                dailyReminderEnabled: !mobile.dailyReminderEnabled,
              })
            }
          />
          <SwitchRow
            title="Alerta Salva-Ofensiva (21:30)"
            subtitle="Avisa à noite para você não perder sua sequência."
            checked={mobile.streakSaverAlert}
            onToggle={() =>
              void handleNotificationChange({ streakSaverAlert: !mobile.streakSaverAlert })
            }
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-[14px]" style={{ background: 'var(--osw-panel, var(--surface-subtle))' }}>
          <div className="flex items-center gap-3">
            <label className="text-xs font-semibold">Horário do Lembrete:</label>
            <input
              type="time"
              value={mobile.dailyReminderTime || '20:00'}
              onChange={(e) =>
                void handleNotificationChange({ dailyReminderTime: e.target.value })
              }
              className="oni-input px-3 py-1.5 text-xs font-semibold"
            />
          </div>
          <button
            type="button"
            onClick={async () => {
              const res = await sendTestNotification();
              setStatusMessage(res.message);
              onToast?.(res.message);
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 cursor-pointer hover:opacity-90"
            style={{ borderColor: 'var(--border)' }}
          >
            <BellRing className="w-3.5 h-3.5" style={{ color: 'var(--accent-color)' }} />
            <span>Testar Notificação</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <SwitchRow
            title="Sync ao Abrir o App"
            checked={mobile.autoSyncOnOpen}
            onToggle={() => updateMobile({ autoSyncOnOpen: !mobile.autoSyncOnOpen })}
          />
          <SwitchRow
            title="Sync ao Minimizar"
            checked={mobile.autoSyncOnBackground}
            onToggle={() =>
              updateMobile({ autoSyncOnBackground: !mobile.autoSyncOnBackground })
            }
          />
          <SwitchRow
            title="Sincronizar só no Wi-Fi"
            checked={mobile.syncWifiOnly}
            onToggle={() => updateMobile({ syncWifiOnly: !mobile.syncWifiOnly })}
          />
        </div>

        <div className="flex items-center gap-2 text-[11px] opacity-65 pt-1">
          <Wifi className="w-3.5 h-3.5 shrink-0" />
          <span>
            Suas revisões funcionam 100% offline no celular (IndexedDB) e sincronizam
            automaticamente com <b>anki.orizn.digital</b>.
          </span>
        </div>
      </div>

      {/* Tip for students */}
      {!compactDrawer && (
        <div
          className="p-4 rounded-[16px] flex items-center justify-between gap-3 border"
          style={{
            background: 'color-mix(in srgb, var(--accent-color) 10%, transparent)',
            borderColor: 'color-mix(in srgb, var(--accent-color) 28%, transparent)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-color)' }} />
            <div className="text-xs leading-relaxed">
              Quer instalar o <b>App Android (.apk)</b> ou <b>App Desktop</b>? Acesse a página de
              downloads direto no servidor.
            </div>
          </div>
          <a
            href="/downloads"
            className="onigiri-btn-primary px-3.5 py-2 rounded-xl text-xs shrink-0"
          >
            Abrir /downloads
          </a>
        </div>
      )}
    </div>
  );
};
