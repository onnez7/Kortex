import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Coffee,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Volume2,
  X,
} from 'lucide-react';
import type { PomodoroDayLog, UserSettings } from '@kortex/shared';
import { playPomodoroChime, setAmbientSoundscape } from '../lib/soundEngine.js';

export type PomoPhase = 'focus' | 'short_break' | 'long_break';

interface PomodoroContextValue {
  enabled: boolean;
  phase: PomoPhase;
  secondsLeft: number;
  running: boolean;
  completedInSet: number;
  cyclesBeforeLong: number;
  pct: number;
  mm: string;
  ss: string;
  todayCycles: number;
  dailyGoalCycles: number;
  weeklyBars: Array<{ label: string; cycles: number }>;
  sheetOpen: boolean;
  setSheetOpen: (open: boolean) => void;
  togglePlay: () => void;
  switchPhase: (next: PomoPhase) => void;
  setEnabled: (nextEnabled: boolean) => void;
  settings: UserSettings;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
}

const PomodoroContext = createContext<PomodoroContextValue | null>(null);

const PT_DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function todayIsoStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function usePomodoro(): PomodoroContextValue | null {
  return useContext(PomodoroContext);
}

export const PomodoroProvider: React.FC<{
  settings: UserSettings;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
  children: React.ReactNode;
}> = ({ settings, onUpdateSettings, children }) => {
  const st = settings.studyTools;
  const enabled = Boolean(st?.pomodoroEnabled);
  const workSec = Math.max(1, settings.pomodoroWorkMinutes || 25) * 60;
  const shortSec = Math.max(1, settings.pomodoroBreakMinutes || 5) * 60;
  const longSec = Math.max(1, st?.pomodoroLongBreakMinutes || 15) * 60;
  const cyclesBeforeLong = Math.max(2, st?.pomodoroCyclesBeforeLong || 4);

  const [phase, setPhase] = useState<PomoPhase>('focus');
  const [secondsLeft, setSecondsLeft] = useState<number>(workSec);
  const [running, setRunning] = useState(false);
  const [completedInSet, setCompletedInSet] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const onUpdateRef = useRef(onUpdateSettings);
  onUpdateRef.current = onUpdateSettings;

  // Stop timer & close sheet cleanly if user disables Pomodoro
  useEffect(() => {
    if (!enabled) {
      setRunning(false);
      setSheetOpen(false);
      setAmbientSoundscape('off');
    }
  }, [enabled]);

  // Sync duration when idle and user edits focus/break minutes in Settings
  useEffect(() => {
    if (!running) {
      if (phase === 'focus') setSecondsLeft(workSec);
      else if (phase === 'short_break') setSecondsLeft(shortSec);
      else setSecondsLeft(longSec);
    }
  }, [workSec, shortSec, longSec, phase, running]);

  // Ambient soundscape while running focus
  useEffect(() => {
    if (
      enabled &&
      running &&
      phase === 'focus' &&
      st?.pomodoroSoundscape &&
      st.pomodoroSoundscape !== 'off'
    ) {
      setAmbientSoundscape(st.pomodoroSoundscape);
    } else {
      setAmbientSoundscape('off');
    }
    return () => setAmbientSoundscape('off');
  }, [enabled, running, phase, st?.pomodoroSoundscape]);

  // Global persistent countdown loop (pure tick; side effects run outside state updater for React 19 StrictMode safety)
  useEffect(() => {
    if (!enabled || !running) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [enabled, running]);

  // Handle cycle completion exactly once when secondsLeft reaches 0 while running
  useEffect(() => {
    if (!enabled || !running || secondsLeft > 0) return;

    const curSettings = settingsRef.current;
    const curTools = curSettings.studyTools!;
    playPomodoroChime(
      curTools.pomodoroEndChime || curTools.pomodoroChime || 'zen_bowl',
      curTools.pomodoroCustomEndSoundUrl
    );

    if (phase === 'focus') {
      const nextSetCount = completedInSet + 1;
      const isLong = nextSetCount % cyclesBeforeLong === 0;
      const nextPhase: PomoPhase = isLong ? 'long_break' : 'short_break';
      setCompletedInSet(nextSetCount);
      setPhase(nextPhase);
      setSecondsLeft(isLong ? longSec : shortSec);

      const iso = todayIsoStr();
      const prevHist: PomodoroDayLog[] = curTools.pomodoroHistory || [];
      const existingDay = prevHist.find((d) => d.date === iso);
      const nextHist = existingDay
        ? prevHist.map((d) =>
            d.date === iso
              ? {
                  ...d,
                  completedCycles: d.completedCycles + 1,
                  focusedMinutes: d.focusedMinutes + (curSettings.pomodoroWorkMinutes || 25),
                }
              : d
          )
        : [
            ...prevHist.slice(-60),
            {
              date: iso,
              completedCycles: 1,
              focusedMinutes: curSettings.pomodoroWorkMinutes || 25,
            },
          ];

      const ach = new Set(curSettings.gamification.achievementsEarned);
      ach.add('pomodoro_master');

      void onUpdateRef.current({
        ...curSettings,
        studyTools: { ...curTools, pomodoroHistory: nextHist },
        gamification: {
          ...curSettings.gamification,
          coins: curSettings.gamification.coins + 8,
          nookXp: curSettings.gamification.nookXp + 25,
          achievementsEarned: Array.from(ach),
        },
      });

      if (!curTools.pomodoroAutoStartNext) {
        setRunning(false);
      }
    } else {
      setPhase('focus');
      setSecondsLeft(workSec);
      if (!curTools.pomodoroAutoStartNext) {
        setRunning(false);
      }
    }
  }, [
    enabled,
    running,
    secondsLeft,
    phase,
    completedInSet,
    cyclesBeforeLong,
    workSec,
    shortSec,
    longSec,
  ]);

  const togglePlay = useCallback(() => {
    setRunning((r) => {
      if (!r) {
        const curTools = settingsRef.current.studyTools;
        playPomodoroChime(
          curTools?.pomodoroStartChime || curTools?.pomodoroChime || 'soft_bell',
          curTools?.pomodoroCustomStartSoundUrl
        );
      }
      return !r;
    });
  }, []);

  const switchPhase = useCallback(
    (next: PomoPhase) => {
      setRunning(false);
      setPhase(next);
      setSecondsLeft(next === 'focus' ? workSec : next === 'short_break' ? shortSec : longSec);
    },
    [workSec, shortSec, longSec]
  );

  const setEnabled = useCallback((nextEnabled: boolean) => {
    const cur = settingsRef.current;
    void onUpdateRef.current({
      ...cur,
      studyTools: {
        ...cur.studyTools!,
        pomodoroEnabled: nextEnabled,
      },
    });
  }, []);

  const totalPhaseSec = phase === 'focus' ? workSec : phase === 'short_break' ? shortSec : longSec;
  const pct = Math.min(
    100,
    Math.max(0, Math.round(((totalPhaseSec - secondsLeft) / totalPhaseSec) * 100))
  );
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  const todayIso = todayIsoStr();
  const todayCycles =
    (st?.pomodoroHistory || []).find((d) => d.date === todayIso)?.completedCycles || 0;
  const dailyGoalCycles = Math.max(1, st?.pomodoroDailyGoalCycles || 4);

  const weeklyBars = useMemo(() => {
    const map = new Map((st?.pomodoroHistory || []).map((d) => [d.date, d.completedCycles]));
    const out: Array<{ label: string; cycles: number }> = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const dt = new Date(now);
      dt.setDate(now.getDate() - i);
      const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`;
      out.push({
        label: i === 0 ? 'Hoje' : PT_DAYS[dt.getDay()],
        cycles: map.get(iso) || 0,
      });
    }
    return out;
  }, [st?.pomodoroHistory]);

  const value: PomodoroContextValue = useMemo(
    () => ({
      enabled,
      phase,
      secondsLeft,
      running,
      completedInSet,
      cyclesBeforeLong,
      pct,
      mm,
      ss,
      todayCycles,
      dailyGoalCycles,
      weeklyBars,
      sheetOpen,
      setSheetOpen,
      togglePlay,
      switchPhase,
      setEnabled,
      settings,
      onUpdateSettings,
    }),
    [
      enabled,
      phase,
      secondsLeft,
      running,
      completedInSet,
      cyclesBeforeLong,
      pct,
      mm,
      ss,
      todayCycles,
      dailyGoalCycles,
      weeklyBars,
      sheetOpen,
      togglePlay,
      switchPhase,
      setEnabled,
      settings,
      onUpdateSettings,
    ]
  );

  return <PomodoroContext.Provider value={value}>{children}</PomodoroContext.Provider>;
};

/**
 * Compact inline Pomodoro pill for MobileReviewer (sits inside the utility bar — NEVER floats over cards!).
 */
export const PomodoroInlinePill: React.FC = () => {
  const pomo = usePomodoro();
  if (!pomo || !pomo.enabled) return null;

  return (
    <div
      className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full border text-[11px] font-semibold"
      style={{
        background: 'color-mix(in srgb, var(--accent-color) 12%, transparent)',
        borderColor: 'color-mix(in srgb, var(--accent-color) 32%, transparent)',
        color: 'var(--fg)',
      }}
    >
      <button
        type="button"
        onClick={() => pomo.setSheetOpen(true)}
        className="inline-flex items-center gap-1 cursor-pointer"
        title="Abrir controles do Pomodoro"
      >
        {pomo.phase === 'focus' ? (
          <Timer className="w-3 h-3 shrink-0" style={{ color: 'var(--accent-color)' }} />
        ) : (
          <Coffee className="w-3 h-3 shrink-0 text-emerald-400" />
        )}
        <span className="font-mono tabular-nums font-bold">
          {pomo.mm}:{pomo.ss}
        </span>
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          pomo.togglePlay();
        }}
        className="w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
        style={{ background: 'var(--accent-color)', color: 'var(--accent-fg)' }}
        title={pomo.running ? 'Pausar Pomodoro' : 'Iniciar Pomodoro'}
      >
        {pomo.running ? (
          <Pause className="w-2.5 h-2.5" />
        ) : (
          <Play className="w-2.5 h-2.5 fill-current ml-0.5" />
        )}
      </button>
    </div>
  );
};

/**
 * Non-overlapping slim docked top bar for mobile dashboard/views (only renders when Pomodoro is enabled).
 */
export const PomodoroMobileTopBar: React.FC<{ hasTopSafeArea?: boolean }> = ({
  hasTopSafeArea = false,
}) => {
  const pomo = usePomodoro();
  if (!pomo || !pomo.enabled) return null;

  const phaseLabel =
    pomo.phase === 'focus' ? 'Foco' : pomo.phase === 'short_break' ? 'Pausa' : 'Pausa Longa';

  return (
    <div
      className={`${hasTopSafeArea ? 'kortex-mobile-safe-top ' : ''}sticky top-0 z-20 w-full px-3.5 py-2 border-b flex items-center justify-between gap-2 text-xs`}
      style={{
        background: 'var(--sidebar-glass)',
        borderColor: 'var(--border-glass)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
      }}
    >
      <button
        type="button"
        onClick={() => pomo.setSheetOpen(true)}
        className="flex items-center gap-2 min-w-0 cursor-pointer"
      >
        {pomo.phase === 'focus' ? (
          <Timer className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-color)' }} />
        ) : (
          <Coffee className="w-4 h-4 shrink-0 text-emerald-400" />
        )}
        <span className="font-mono font-bold text-sm tabular-nums">
          {pomo.mm}:{pomo.ss}
        </span>
        <span className="text-[11px] opacity-70 truncate">
          {phaseLabel} · {pomo.todayCycles}/{pomo.dailyGoalCycles}
        </span>
      </button>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={pomo.togglePlay}
          className="px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
          style={{ background: 'var(--accent-color)', color: 'var(--accent-fg)' }}
        >
          {pomo.running ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />}
          <span>{pomo.running ? 'Pausar' : 'Iniciar'}</span>
        </button>
        <button
          type="button"
          onClick={() => pomo.setSheetOpen(true)}
          className="p-1.5 rounded-full hover:bg-white/10 opacity-75 cursor-pointer"
          title="Expandir Pomodoro"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

interface GlobalPomodoroIslandProps {
  forceShowTrigger?: number;
  isMobileViewport?: boolean;
}

const PomodoroDashboardBody: React.FC<{
  pomo: PomodoroContextValue;
  accentCol: string;
  onClose?: () => void;
  showDisableBtn?: boolean;
}> = ({ pomo, accentCol, onClose, showDisableBtn = false }) => {
  const st = pomo.settings.studyTools;
  const maxWeekCycles = Math.max(4, ...pomo.weeklyBars.map((b) => b.cycles));

  return (
    <div className="space-y-3.5 text-xs">
      {/* Phase Tabs */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/20 text-[11px]">
        {(
          [
            { id: 'focus', label: 'Foco' },
            { id: 'short_break', label: 'Pausa' },
            { id: 'long_break', label: 'Longa' },
          ] as const
        ).map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => pomo.switchPhase(p.id)}
            className="py-1.5 rounded-lg font-semibold cursor-pointer"
            style={{
              background: pomo.phase === p.id ? accentCol : 'transparent',
              color: pomo.phase === p.id ? '#111827' : 'inherit',
            }}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Big Timer + Cycle Dots */}
      <div className="text-center space-y-2 py-1">
        <div className="text-4xl font-mono font-bold tabular-nums tracking-tight">
          {pomo.mm}:{pomo.ss}
        </div>
        <div className="flex items-center justify-center gap-1.5">
          {Array.from({ length: pomo.cyclesBeforeLong }).map((_, i) => {
            const filled = i < pomo.completedInSet % pomo.cyclesBeforeLong;
            return (
              <span
                key={i}
                className="w-2.5 h-2.5 rounded-full border"
                style={{
                  background: filled ? accentCol : 'transparent',
                  borderColor: accentCol,
                }}
              />
            );
          })}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="space-y-1">
        <div className="flex justify-between text-[10.5px] opacity-75">
          <span>
            Meta de Hoje: {pomo.todayCycles}/{pomo.dailyGoalCycles} ciclos
          </span>
          <span>{pomo.pct}%</span>
        </div>
        <div className="h-1.5 rounded-full overflow-hidden bg-black/25">
          <div
            className="h-full rounded-full transition-all"
            style={{ width: `${pomo.pct}%`, background: accentCol }}
          />
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={pomo.togglePlay}
          className="flex-1 py-2.5 rounded-xl font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          style={{ background: accentCol, color: '#111827' }}
        >
          {pomo.running ? (
            <Pause className="w-3.5 h-3.5" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current" />
          )}
          <span>{pomo.running ? 'Pausar' : 'Iniciar'}</span>
        </button>

        <button
          type="button"
          onClick={() => pomo.switchPhase(pomo.phase)}
          className="p-2.5 rounded-xl bg-black/20 hover:bg-black/30 cursor-pointer"
          title="Reiniciar fase"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <select
          value={st?.pomodoroSoundscape || 'off'}
          onChange={(e) =>
            void pomo.onUpdateSettings({
              ...pomo.settings,
              studyTools: {
                ...pomo.settings.studyTools!,
                pomodoroSoundscape: e.target.value as 'off' | 'rain' | 'brown_noise' | 'forest',
              },
            })
          }
          className="h-9 px-2 rounded-xl bg-black/20 text-[10.5px] outline-none"
          title="Som ambiente"
        >
          <option value="off">🔇 Ambiente</option>
          <option value="rain">🌧️ Chuva</option>
          <option value="brown_noise">🌊 Marrom</option>
          <option value="forest">🌲 Floresta</option>
        </select>
      </div>

      {/* Weekly Sessions History Bar Chart */}
      <div className="pt-2 border-t border-white/10 space-y-1.5">
        <div className="flex items-center justify-between text-[10px] opacity-70 uppercase font-semibold">
          <span>Histórico Semanal (Ciclos)</span>
          <Volume2 className="w-3 h-3" />
        </div>
        <div className="grid grid-cols-7 gap-1 items-end h-14 pt-2">
          {pomo.weeklyBars.map((b, idx) => {
            const h = b.cycles > 0 ? Math.max(18, Math.round((b.cycles / maxWeekCycles) * 100)) : 6;
            return (
              <div key={idx} className="flex flex-col items-center justify-end h-full gap-0.5">
                {b.cycles > 0 && (
                  <span className="text-[8.5px] font-bold tabular-nums">{b.cycles}</span>
                )}
                <div className="w-full flex-1 flex items-end">
                  <div
                    className="w-full rounded-t"
                    style={{
                      height: `${h}%`,
                      background: b.cycles > 0 ? accentCol : 'rgba(148,163,184,0.2)',
                    }}
                  />
                </div>
                <span className="text-[8.5px] opacity-65">{b.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {showDisableBtn && (
        <div className="pt-1 flex justify-end">
          <button
            type="button"
            onClick={() => {
              pomo.setEnabled(false);
              onClose?.();
            }}
            className="text-[11px] font-semibold text-red-400 hover:underline cursor-pointer"
          >
            Desativar Pomodoro
          </button>
        </div>
      )}
    </div>
  );
};

export const GlobalPomodoroIsland: React.FC<GlobalPomodoroIslandProps> = ({
  forceShowTrigger = 0,
  isMobileViewport = false,
}) => {
  const pomo = usePomodoro();
  const st = pomo?.settings.studyTools;
  const [expanded, setExpanded] = useState(false);
  const [minimized, setMinimized] = useState(() => st?.pomodoroIslandStyle === 'off');

  useEffect(() => {
    if (forceShowTrigger > 0 && pomo) {
      if (!pomo.enabled) pomo.setEnabled(true);
      if (isMobileViewport) {
        pomo.setSheetOpen(true);
      } else {
        setMinimized(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forceShowTrigger]);

  useEffect(() => {
    if (st?.pomodoroIslandStyle === 'dashboard') setExpanded(true);
    else if (st?.pomodoroIslandStyle === 'minimal') setExpanded(false);
    else if (st?.pomodoroIslandStyle === 'off' && !pomo?.running) setMinimized(true);
  }, [st?.pomodoroIslandStyle, pomo?.running]);

  if (!pomo || !pomo.enabled) return null;

  const dyn = st?.pomodoroDynamicMode !== false;
  const customCols = st?.pomodoroColors;
  const islandBg = dyn ? 'var(--sidebar-glass)' : customCols?.bg || '#1c1f2e';
  const accentCol = dyn ? 'var(--accent-color)' : customCols?.accent || '#89b4fa';
  const digitsCol = dyn ? 'var(--fg)' : customCols?.digits || '#f8fafc';
  const iconCol = dyn ? 'var(--accent-color)' : customCols?.icon || '#89b4fa';

  const shellStyle: React.CSSProperties = {
    background: islandBg,
    backdropFilter: `blur(${st?.pomodoroBlurPx ?? 16}px)`,
    WebkitBackdropFilter: `blur(${st?.pomodoroBlurPx ?? 16}px)`,
    opacity: (st?.pomodoroOpacityPct ?? 95) / 100,
    borderColor: 'var(--border-glass)',
    color: digitsCol,
  };

  // On mobile: NEVER show a floating island over cards — only render the bottom sheet when user taps the inline pill!
  if (isMobileViewport) {
    if (!pomo.sheetOpen) return null;
    return (
      <div
        className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-xs"
        onClick={() => pomo.setSheetOpen(false)}
      >
        <div
          className="w-full max-w-lg rounded-t-[28px] border-t p-5 pb-[max(env(safe-area-inset-bottom),20px)] shadow-2xl space-y-4"
          style={{
            background: 'var(--bg)',
            borderColor: 'var(--border)',
            color: 'var(--fg)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-sm flex items-center gap-2">
              <Timer className="w-4 h-4" style={{ color: accentCol }} />
              <span>Pomodoro Kortex</span>
            </span>
            <button
              type="button"
              onClick={() => pomo.setSheetOpen(false)}
              className="p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
              aria-label="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <PomodoroDashboardBody
            pomo={pomo}
            accentCol={accentCol}
            onClose={() => pomo.setSheetOpen(false)}
            showDisableBtn
          />
        </div>
      </div>
    );
  }

  // On Desktop: sleek corner island (only when enabled in settings)
  if (minimized && !pomo.running) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        className="fixed bottom-5 right-4 z-40 w-10 h-10 rounded-full shadow-lg border flex items-center justify-center hover:scale-105 transition-transform cursor-pointer"
        style={{
          background: 'var(--sidebar-glass)',
          borderColor: 'var(--border-glass)',
          color: 'var(--accent-color)',
        }}
        title="Abrir Ilha Pomodoro"
      >
        <Timer className="w-4 h-4" />
      </button>
    );
  }

  if (!expanded) {
    return (
      <div
        style={shellStyle}
        className="fixed bottom-5 right-4 z-40 px-3.5 py-2 rounded-full border shadow-xl flex items-center gap-2.5 text-xs select-none"
      >
        {pomo.phase === 'focus' ? (
          <Timer className="w-4 h-4 shrink-0" style={{ color: iconCol }} />
        ) : (
          <Coffee className="w-4 h-4 shrink-0 text-emerald-400" />
        )}
        <span className="font-mono font-bold text-sm tabular-nums">
          {pomo.mm}:{pomo.ss}
        </span>

        <button
          type="button"
          onClick={pomo.togglePlay}
          className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer"
          style={{ background: accentCol, color: '#111827' }}
          title={pomo.running ? 'Pausar' : 'Iniciar'}
        >
          {pomo.running ? (
            <Pause className="w-3.5 h-3.5" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="p-1 rounded-full opacity-70 hover:opacity-100 cursor-pointer"
          title="Expandir Dashboard Pomodoro"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>

        {!pomo.running && (
          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="p-1 rounded-full opacity-55 hover:opacity-100 cursor-pointer"
            title="Minimizar para botão discreto"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      style={shellStyle}
      className="fixed bottom-5 right-4 z-40 w-80 p-4 rounded-2xl border shadow-2xl space-y-3.5 text-xs"
    >
      <div className="flex items-center justify-between">
        <span className="font-bold flex items-center gap-1.5">
          <Timer className="w-4 h-4" style={{ color: iconCol }} />
          <span>Pomodoro Kortex</span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="p-1 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
            title="Modo Minimal"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          {!pomo.running && (
            <button
              type="button"
              onClick={() => setMinimized(true)}
              className="p-1 rounded-lg opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <PomodoroDashboardBody pomo={pomo} accentCol={accentCol} showDisableBtn />
    </div>
  );
};
