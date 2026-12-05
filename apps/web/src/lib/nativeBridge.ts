import type {
  DesktopAppSettings,
  MobileAppSettings,
  MobileHapticsIntensity,
} from '@kortex/shared';

export type AppRuntimePlatform = 'android' | 'ios' | 'desktop' | 'web';

interface CapacitorPluginRegistry {
  App?: {
    addListener?: (
      eventName: string,
      cb: (data: Record<string, unknown>) => void
    ) => Promise<{ remove: () => Promise<void> }>;
    exitApp?: () => Promise<void>;
  };
  Haptics?: {
    impact?: (opts: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void>;
    notification?: (opts: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void>;
    vibrate?: (opts?: { duration?: number }) => Promise<void>;
  };
  StatusBar?: {
    setStyle?: (opts: { style: 'DARK' | 'LIGHT' | 'DEFAULT' }) => Promise<void>;
    setBackgroundColor?: (opts: { color: string }) => Promise<void>;
    show?: () => Promise<void>;
    hide?: () => Promise<void>;
  };
  KeepAwake?: {
    keepAwake?: () => Promise<void>;
    allowSleep?: () => Promise<void>;
  };
  Network?: {
    getStatus?: () => Promise<{ connected: boolean; connectionType: string }>;
  };
  Share?: {
    share?: (opts: { title?: string; text?: string; url?: string; dialogTitle?: string }) => Promise<void>;
  };
  LocalNotifications?: {
    requestPermissions?: () => Promise<{ display: string }>;
    schedule?: (opts: { notifications: Array<Record<string, unknown>> }) => Promise<void>;
    cancel?: (opts: { notifications: Array<{ id: number }> }) => Promise<void>;
  };
  SplashScreen?: {
    hide?: () => Promise<void>;
  };
}

interface GlobalNativeWindow {
  __TAURI_INTERNALS__?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  __TAURI__?: {
    core?: {
      invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
    event?: {
      listen?: (
        event: string,
        handler: (event: { payload: unknown }) => void
      ) => Promise<() => void>;
    };
  };
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: CapacitorPluginRegistry;
  };
}

function getWin(): GlobalNativeWindow {
  return (typeof window !== 'undefined' ? window : {}) as unknown as GlobalNativeWindow;
}

function getPlugins(): CapacitorPluginRegistry {
  return getWin().Capacitor?.Plugins || {};
}

export function getAppPlatform(): AppRuntimePlatform {
  const w = getWin();
  if (w.__TAURI_INTERNALS__ || w.__TAURI__ || window?.location?.protocol === 'tauri:') {
    return 'desktop';
  }
  const capPlat = w.Capacitor?.getPlatform?.();
  if (capPlat === 'android') return 'android';
  if (capPlat === 'ios') return 'ios';
  if (w.Capacitor?.isNativePlatform?.()) return 'android';
  return 'web';
}

export function isNativeMobileRuntime(): boolean {
  const p = getAppPlatform();
  return p === 'android' || p === 'ios';
}

export function isTouchMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeMobileRuntime()) return true;
  const narrow = window.matchMedia?.('(max-width: 820px)').matches ?? window.innerWidth <= 820;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return narrow || (coarse && window.innerWidth <= 1024);
}

/**
 * Triggers haptic feedback via Capacitor Haptics plugin or Web Vibration API fallback.
 */
export async function triggerHaptic(
  kind: 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error' = 'light',
  intensity: MobileHapticsIntensity = 'medium'
): Promise<void> {
  if (intensity === 'off') return;
  const plugins = getPlugins();

  try {
    if (plugins.Haptics) {
      if (kind === 'success' || kind === 'warning' || kind === 'error') {
        await plugins.Haptics.notification?.({ type: kind.toUpperCase() as 'SUCCESS' | 'WARNING' | 'ERROR' });
        return;
      }
      let style: 'LIGHT' | 'MEDIUM' | 'HEAVY' =
        kind === 'heavy' ? 'HEAVY' : kind === 'medium' ? 'MEDIUM' : 'LIGHT';
      if (intensity === 'light') style = 'LIGHT';
      if (intensity === 'strong') style = 'HEAVY';
      await plugins.Haptics.impact?.({ style });
      return;
    }
  } catch {
    // Fallback to navigator.vibrate
  }

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    const scale = intensity === 'light' ? 0.65 : intensity === 'strong' ? 1.4 : 1;
    const baseMs = kind === 'heavy' || kind === 'error' ? 28 : kind === 'medium' ? 16 : 9;
    try {
      navigator.vibrate(Math.max(5, Math.round(baseMs * scale)));
    } catch {
      // Ignore browser gesture restrictions
    }
  }
}

let webWakeLockSentinel: { release?: () => Promise<void> } | null = null;

/**
 * Keeps the screen awake during mobile flashcard study sessions.
 */
export async function setKeepAwake(enabled: boolean): Promise<void> {
  const plugins = getPlugins();
  try {
    if (plugins.KeepAwake) {
      if (enabled) await plugins.KeepAwake.keepAwake?.();
      else await plugins.KeepAwake.allowSleep?.();
      return;
    }
  } catch {
    // Fallback to Web Wake Lock API
  }

  try {
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (enabled && nav.wakeLock && !webWakeLockSentinel) {
      webWakeLockSentinel = await nav.wakeLock.request('screen');
    } else if (!enabled && webWakeLockSentinel) {
      await webWakeLockSentinel.release?.();
      webWakeLockSentinel = null;
    }
  } catch {
    // Wake Lock unsupported or denied
  }
}

/**
 * Syncs native Android/iOS status bar & PWA theme-color with active Onigiri theme.
 */
export async function syncNativeStatusBar(bgHex: string, isDark: boolean, immersive = false): Promise<void> {
  if (typeof document !== 'undefined') {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && bgHex) meta.setAttribute('content', bgHex);
  }
  const plugins = getPlugins();
  if (!plugins.StatusBar) return;
  try {
    await plugins.StatusBar.setStyle?.({ style: isDark ? 'DARK' : 'LIGHT' });
    if (bgHex && /^#[0-9a-f]{6}$/i.test(bgHex)) {
      await plugins.StatusBar.setBackgroundColor?.({ color: bgHex });
    }
    if (immersive) {
      await plugins.StatusBar.hide?.();
    } else {
      await plugins.StatusBar.show?.();
    }
  } catch {
    // Ignore on platforms where StatusBar API is unavailable
  }
}

export async function hideNativeSplash(): Promise<void> {
  try {
    await getPlugins().SplashScreen?.hide?.();
  } catch {
    // Ignore
  }
}

export async function getNetworkStatus(): Promise<{ connected: boolean; isWifi: boolean; connectionType: string }> {
  const plugins = getPlugins();
  try {
    if (plugins.Network?.getStatus) {
      const s = await plugins.Network.getStatus();
      const ct = (s.connectionType || 'unknown').toLowerCase();
      return {
        connected: Boolean(s.connected),
        isWifi: ct === 'wifi' || ct === 'ethernet' || ct === 'unknown',
        connectionType: ct,
      };
    }
  } catch {
    // Fallback to browser navigator
  }

  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const conn = (navigator as unknown as { connection?: { type?: string } })?.connection;
  const ct = (conn?.type || 'unknown').toLowerCase();
  return {
    connected: online,
    isWifi: ct !== 'cellular',
    connectionType: ct,
  };
}

export async function shareContentNative(opts: {
  title: string;
  text?: string;
  url?: string;
}): Promise<boolean> {
  const plugins = getPlugins();
  try {
    if (plugins.Share?.share) {
      await plugins.Share.share({ ...opts, dialogTitle: opts.title });
      return true;
    }
  } catch {
    // Fallback
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share(opts);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

const DAILY_REMINDER_NOTIF_ID = 4101;
const STREAK_SAVER_NOTIF_ID = 4102;
const TEST_NOTIF_ID = 4199;

export async function scheduleMobileNotifications(mobile: MobileAppSettings): Promise<{
  ok: boolean;
  message: string;
}> {
  const plugins = getPlugins();
  if (!plugins.LocalNotifications) {
    return {
      ok: true,
      message: 'Preferências salvas (notificações locais ativas no App Android/iOS).',
    };
  }
  try {
    await plugins.LocalNotifications.cancel?.({
      notifications: [{ id: DAILY_REMINDER_NOTIF_ID }, { id: STREAK_SAVER_NOTIF_ID }],
    });

    if (!mobile.dailyReminderEnabled && !mobile.streakSaverAlert) {
      return { ok: true, message: 'Lembretes locais desativados.' };
    }

    const perm = await plugins.LocalNotifications.requestPermissions?.();
    if (perm && perm.display !== 'granted') {
      return {
        ok: false,
        message: 'Permissão de notificações negada no aparelho. Ative nas configurações do Android.',
      };
    }

    const [hhRaw, mmRaw] = (mobile.dailyReminderTime || '20:00').split(':');
    const hour = Math.max(0, Math.min(23, Number(hhRaw) || 20));
    const minute = Math.max(0, Math.min(59, Number(mmRaw) || 0));

    const notifications: Array<Record<string, unknown>> = [];
    if (mobile.dailyReminderEnabled) {
      notifications.push({
        id: DAILY_REMINDER_NOTIF_ID,
        title: 'Hora de revisar no Kortex!',
        body: 'Seus cartões de hoje estão esperando. Alguns minutos já mantêm sua memória forte.',
        schedule: { on: { hour, minute }, repeats: true, allowWhileIdle: true },
      });
    }
    if (mobile.streakSaverAlert) {
      notifications.push({
        id: STREAK_SAVER_NOTIF_ID,
        title: '🔥 Salve sua ofensiva de estudos!',
        body: 'Ainda dá tempo de revisar alguns cartões hoje e proteger sua sequência.',
        schedule: { on: { hour: 21, minute: 30 }, repeats: true, allowWhileIdle: true },
      });
    }

    if (notifications.length > 0) {
      await plugins.LocalNotifications.schedule?.({ notifications });
    }
    return { ok: true, message: 'Lembretes programados no dispositivo!' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Falha ao agendar notificações.',
    };
  }
}

export async function sendTestNotification(): Promise<{ ok: boolean; message: string }> {
  const plugins = getPlugins();
  if (plugins.LocalNotifications) {
    try {
      const perm = await plugins.LocalNotifications.requestPermissions?.();
      if (perm && perm.display !== 'granted') {
        return { ok: false, message: 'Ative a permissão de notificações para este aplicativo.' };
      }
      await plugins.LocalNotifications.schedule?.({
        notifications: [
          {
            id: TEST_NOTIF_ID,
            title: 'Kortex — Notificação de Teste',
            body: 'Tudo certo! Seus lembretes diários e alertas de ofensiva funcionarão assim.',
            schedule: { at: new Date(Date.now() + 2000), allowWhileIdle: true },
          },
        ],
      });
      return { ok: true, message: 'Notificação nativa agendada (chega em ~2s)!' };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Erro ao enviar teste.' };
    }
  }

  if (typeof Notification !== 'undefined') {
    try {
      const perm =
        Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (perm === 'granted') {
        new Notification('Kortex — Teste', {
          body: 'Notificações funcionando perfeitamente!',
        });
        return { ok: true, message: 'Notificação enviada no navegador!' };
      }
    } catch {
      // Fallback
    }
  }

  return {
    ok: true,
    message: 'Teste confirmado (ative no app instalado para notificações do sistema).',
  };
}

export function extractShareCodeFromUrlString(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    const m = /\/share\/([^/?#]+)/i.exec(parsed.pathname);
    if (m?.[1]) return decodeURIComponent(m[1]);
    if (
      (parsed.protocol === 'kortex:' || parsed.protocol === 'omusubi:') &&
      parsed.hostname === 'share'
    ) {
      const seg = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (seg) return decodeURIComponent(seg);
    }
    const q = parsed.searchParams.get('share');
    if (q) return q.trim();
  } catch {
    const m = /share\/([^/?#]+)/i.exec(rawUrl);
    if (m?.[1]) return decodeURIComponent(m[1]);
  }
  return null;
}

export function registerNativeLifecycle(handlers: {
  onDeepLink?: (url: string) => void;
  onBackButton?: () => boolean;
  onResume?: () => void;
  onPause?: () => void;
}): () => void {
  const plugins = getPlugins();
  const removers: Array<() => void> = [];
  let disposed = false;

  if (plugins.App?.addListener) {
    void plugins.App.addListener('appUrlOpen', (data) => {
      if (!disposed && typeof data.url === 'string' && handlers.onDeepLink) {
        handlers.onDeepLink(data.url);
      }
    }).then((h) => {
      if (disposed) void h.remove();
      else removers.push(() => void h.remove());
    });

    void plugins.App.addListener('backButton', () => {
      if (disposed) return;
      const handled = handlers.onBackButton?.() ?? false;
      if (!handled) {
        void plugins.App?.exitApp?.();
      }
    }).then((h) => {
      if (disposed) void h.remove();
      else removers.push(() => void h.remove());
    });

    void plugins.App.addListener('appStateChange', (data) => {
      if (disposed) return;
      if (data.isActive) handlers.onResume?.();
      else handlers.onPause?.();
    }).then((h) => {
      if (disposed) void h.remove();
      else removers.push(() => void h.remove());
    });
  }

  const onVisibility = () => {
    if (disposed) return;
    if (document.visibilityState === 'visible') handlers.onResume?.();
    else handlers.onPause?.();
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
    removers.push(() => document.removeEventListener('visibilitychange', onVisibility));
  }

  return () => {
    disposed = true;
    for (const r of removers) {
      try {
        r();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}

export async function invokeTauriCommand<T = unknown>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T | null> {
  if (getAppPlatform() !== 'desktop') return null;
  const w = getWin();
  const invoker = w.__TAURI__?.core?.invoke || w.__TAURI_INTERNALS__?.invoke;
  if (!invoker) return null;
  try {
    return await invoker<T>(cmd, args);
  } catch {
    return null;
  }
}

export async function listenTauriEvent(
  eventName: string,
  cb: () => void
): Promise<() => void> {
  if (getAppPlatform() !== 'desktop') return () => undefined;
  const w = getWin();
  const listenFn = w.__TAURI__?.event?.listen;
  if (!listenFn) return () => undefined;
  try {
    const unlisten = await listenFn(eventName, () => cb());
    return () => {
      try {
        unlisten();
      } catch {
        // ignore
      }
    };
  } catch {
    return () => undefined;
  }
}

let lastSyncedLaunchAtStartup: boolean | undefined;

export async function syncDesktopSettingsToNative(
  desktop?: DesktopAppSettings
): Promise<void> {
  if (!desktop) return;
  const clampedZoom = Math.min(130, Math.max(80, Math.round(desktop.windowZoomPct || 100)));
  if (getAppPlatform() !== 'desktop') {
    return;
  }

  await invokeTauriCommand('set_minimize_to_tray', { enabled: Boolean(desktop.minimizeToTray) });
  await invokeTauriCommand('set_auto_sync_on_close', { enabled: Boolean(desktop.autoSyncOnClose) });

  const zoomApplied = await invokeTauriCommand('set_window_zoom', { zoomPct: clampedZoom });
  if (zoomApplied === null && typeof document !== 'undefined') {
    document.documentElement.style.zoom = clampedZoom === 100 ? '' : `${clampedZoom}%`;
  }

  const launchFlag = Boolean(desktop.launchAtStartup);
  if (lastSyncedLaunchAtStartup !== launchFlag) {
    lastSyncedLaunchAtStartup = launchFlag;
    await invokeTauriCommand('set_launch_at_startup', { enabled: launchFlag });
  }
}

export async function consumeDesktopPendingOpenFiles(): Promise<
  Array<{ name: string; bytes: Uint8Array }>
> {
  const paths = await invokeTauriCommand<string[]>('take_pending_open_files');
  if (!Array.isArray(paths) || paths.length === 0) return [];
  const files: Array<{ name: string; bytes: Uint8Array }> = [];
  for (const filePath of paths) {
    const rawBytes = await invokeTauriCommand<number[]>('read_pending_apkg_file', {
      path: filePath,
    });
    if (Array.isArray(rawBytes) && rawBytes.length > 0) {
      const name = filePath.split(/[\\/]/).pop() || 'package.apkg';
      files.push({ name, bytes: new Uint8Array(rawBytes) });
    }
  }
  return files;
}
