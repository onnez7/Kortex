import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  type IpcMainInvokeEvent,
  Menu,
  type NativeImage,
  nativeImage,
  net,
  protocol,
  screen,
  session,
  shell,
  Tray,
} from 'electron';

const APP_SCHEME = 'kortex-app';
const APP_HOST = 'app';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
const APP_TITLE = 'Kortex — Repetição Espaçada & FSRS';
const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 840;
const MIN_WIDTH = 390;
const MIN_HEIGHT = 640;
const MAX_APKG_READ_BYTES = 512 * 1024 * 1024;
const CLOSE_SYNC_TIMEOUT_MS = 6000;

interface WindowBoundsState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized?: boolean;
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let minimizeToTray = true;
let autoSyncOnClose = true;
let isQuitting = false;
let pendingCloseSync = false;
let closeFallbackTimer: NodeJS.Timeout | null = null;
let boundsSaveTimer: NodeJS.Timeout | null = null;
let registeredQuickAddAccelerator = '';

const pendingOpenFiles: string[] = [];
const allowedPackageFiles = new Set<string>();
const pendingDeepLinks: string[] = [];

function resolveAssetPath(filename: string): string {
  const candidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, 'assets', filename),
        path.join(__dirname, '..', 'assets', filename),
      ]
    : [path.resolve(__dirname, '..', 'assets', filename)];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

function resolveWebDistDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'web')
    : path.resolve(__dirname, '..', '..', 'web', 'dist');
}

function getWindowStateFilePath(): string {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowState(): WindowBoundsState {
  const fallback: WindowBoundsState = { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
  try {
    const raw = fs.readFileSync(getWindowStateFilePath(), 'utf-8');
    const parsed = JSON.parse(raw) as Partial<WindowBoundsState>;
    const width =
      typeof parsed.width === 'number' && parsed.width >= MIN_WIDTH
        ? Math.round(parsed.width)
        : DEFAULT_WIDTH;
    const height =
      typeof parsed.height === 'number' && parsed.height >= MIN_HEIGHT
        ? Math.round(parsed.height)
        : DEFAULT_HEIGHT;
    const state: WindowBoundsState = {
      width,
      height,
      isMaximized: Boolean(parsed.isMaximized),
    };
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      const visibleOnAnyDisplay = screen.getAllDisplays().some((d) => {
        const area = d.workArea;
        return (
          parsed.x! >= area.x - width + 80 &&
          parsed.x! <= area.x + area.width - 80 &&
          parsed.y! >= area.y - 20 &&
          parsed.y! <= area.y + area.height - 80
        );
      });
      if (visibleOnAnyDisplay) {
        state.x = Math.round(parsed.x);
        state.y = Math.round(parsed.y);
      }
    }
    return state;
  } catch {
    return fallback;
  }
}

function saveWindowState(win: BrowserWindow): void {
  if (win.isDestroyed() || win.isMinimized()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    const payload: WindowBoundsState = {
      width: Math.max(MIN_WIDTH, bounds.width),
      height: Math.max(MIN_HEIGHT, bounds.height),
      x: bounds.x,
      y: bounds.y,
      isMaximized,
    };
    fs.mkdirSync(path.dirname(getWindowStateFilePath()), { recursive: true });
    fs.writeFileSync(getWindowStateFilePath(), JSON.stringify(payload, null, 2), 'utf-8');
  } catch {
    // Non-fatal: window bounds persistence best-effort
  }
}

function scheduleSaveWindowState(win: BrowserWindow): void {
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
  boundsSaveTimer = setTimeout(() => {
    boundsSaveTimer = null;
    saveWindowState(win);
  }, 400);
}

let deepLinkListenerReady = false;

function showAndFocusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (app.isReady()) {
      createMainWindow();
    }
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function canonicalPackagePath(rawPath: string): string | null {
  const cleaned = rawPath.trim();
  if (!cleaned) return null;
  try {
    const resolved = fs.realpathSync(path.resolve(cleaned));
    const resolvedLower = resolved.toLowerCase();
    if (!resolvedLower.endsWith('.apkg') && !resolvedLower.endsWith('.colpkg')) return null;
    if (!fs.statSync(resolved).isFile()) return null;
    return resolved;
  } catch {
    return null;
  }
}

function queuePackageFile(rawPath: string, notifyRenderer: boolean): boolean {
  const canonical = canonicalPackagePath(rawPath);
  if (!canonical) return false;
  allowedPackageFiles.add(canonical);
  if (!pendingOpenFiles.includes(canonical)) {
    pendingOpenFiles.push(canonical);
  }
  if (notifyRenderer && mainWindow && !mainWindow.isDestroyed()) {
    showAndFocusMainWindow();
    mainWindow.webContents.send('kortex:open-files');
  }
  return true;
}

function queueDeepLink(rawUrl: string, notifyRenderer: boolean): boolean {
  const trimmed = rawUrl.trim();
  const lower = trimmed.toLowerCase();
  if (!lower.startsWith('kortex://') && !lower.startsWith('omusubi://')) return false;
  if (
    notifyRenderer &&
    deepLinkListenerReady &&
    mainWindow &&
    !mainWindow.isDestroyed() &&
    !mainWindow.webContents.isLoading()
  ) {
    showAndFocusMainWindow();
    mainWindow.webContents.send('kortex:deep-link', trimmed);
    return true;
  }
  if (!pendingDeepLinks.includes(trimmed)) {
    pendingDeepLinks.push(trimmed);
  }
  if (notifyRenderer && mainWindow && !mainWindow.isDestroyed()) {
    showAndFocusMainWindow();
  }
  return true;
}

function collectLaunchArgs(argv: string[], notifyRenderer: boolean): void {
  for (const arg of argv) {
    if (!arg || arg.startsWith('--')) continue;
    const lower = arg.toLowerCase();
    if (lower.startsWith('kortex://') || lower.startsWith('omusubi://')) {
      queueDeepLink(arg, notifyRenderer);
      continue;
    }
    queuePackageFile(arg, notifyRenderer);
  }
}

collectLaunchArgs(process.argv.slice(1), false);

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  queuePackageFile(filePath, app.isReady());
});

app.on('open-url', (event, url) => {
  event.preventDefault();
  queueDeepLink(url, app.isReady());
});

app.on('second-instance', (_event, argv) => {
  showAndFocusMainWindow();
  collectLaunchArgs(argv.slice(1), true);
});

function getDevServerUrl(): string | null {
  if (app.isPackaged) return null;
  const explicit = (process.env.KORTEX_DESKTOP_DEV_URL || '').trim();
  if (explicit) {
    try {
      const parsed = new URL(explicit);
      const allowedProtocol = parsed.protocol === 'http:' || parsed.protocol === 'https:';
      const allowedHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (allowedProtocol && allowedHost) {
        return parsed.origin;
      }
    } catch {
      return null;
    }
    return null;
  }
  if (process.argv.includes('--dev')) {
    return 'http://localhost:5173';
  }
  return null;
}

function isAllowedInternalNavigation(targetUrl: string): boolean {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.origin === APP_ORIGIN) return true;
    const devUrl = getDevServerUrl();
    if (devUrl && parsed.origin === new URL(devUrl).origin) return true;
    return false;
  } catch {
    return false;
  }
}

function openSafeExternalUrl(rawUrl: string): void {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      void shell.openExternal(parsed.toString()).catch(() => undefined);
    }
  } catch {
    // Ignore invalid external URLs
  }
}

function assertTrustedIpcSender(event: IpcMainInvokeEvent): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error('Janela principal indisponível.');
  }
  const frame = event.senderFrame;
  if (
    event.sender !== mainWindow.webContents ||
    !frame ||
    frame !== mainWindow.webContents.mainFrame ||
    !isAllowedInternalNavigation(frame.url)
  ) {
    throw new Error('Origem IPC não autorizada.');
  }
}

function startCloseSyncOrQuit(): boolean {
  if (isQuitting) return true;
  if (autoSyncOnClose && mainWindow && !mainWindow.isDestroyed()) {
    if (!pendingCloseSync) {
      pendingCloseSync = true;
      mainWindow.webContents.send('kortex:before-close');
      if (closeFallbackTimer) clearTimeout(closeFallbackTimer);
      closeFallbackTimer = setTimeout(() => {
        closeFallbackTimer = null;
        isQuitting = true;
        pendingCloseSync = false;
        app.quit();
      }, CLOSE_SYNC_TIMEOUT_MS);
    }
    return false;
  }
  isQuitting = true;
  return true;
}

function requestGracefulQuit(): void {
  if (startCloseSyncOrQuit()) {
    app.quit();
  }
}

function normalizeElectronAccelerator(raw: string): string {
  const parts = raw
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) return '';

  const mapped = parts.map((token, idx) => {
    const lower = token.toLowerCase();
    const isLast = idx === parts.length - 1;
    if (!isLast) {
      if (
        lower === 'ctrl' ||
        lower === 'control' ||
        lower === 'cmdorctrl' ||
        lower === 'commandorcontrol'
      ) {
        return 'CommandOrControl';
      }
      if (lower === 'cmd' || lower === 'command' || lower === 'meta') {
        return process.platform === 'darwin' ? 'Command' : 'Super';
      }
      if (lower === 'super' || lower === 'win') return 'Super';
      if (lower === 'alt' || lower === 'option') return 'Alt';
      if (lower === 'shift') return 'Shift';
      return '';
    }
    if (lower.length === 1) return lower.toUpperCase();
    if (lower === 'space' || lower === 'spacebar') return 'Space';
    if (lower === 'enter' || lower === 'return') return 'Return';
    if (lower === 'esc' || lower === 'escape') return 'Escape';
    if (/^f([1-9]|1\d|2[0-4])$/.test(lower)) return lower.toUpperCase();
    return token.charAt(0).toUpperCase() + token.slice(1);
  });

  if (mapped.some((segment) => !segment)) return '';
  return mapped.join('+');
}

function registerQuickAddShortcut(rawShortcut: string): boolean {
  const trimmed = rawShortcut.trim();
  if (!trimmed) {
    if (registeredQuickAddAccelerator) {
      try {
        globalShortcut.unregister(registeredQuickAddAccelerator);
      } catch {
        // Ignore already unregistered accelerators
      }
      registeredQuickAddAccelerator = '';
    }
    return true;
  }

  const accelerator = normalizeElectronAccelerator(trimmed);
  if (!accelerator) return false;
  if (accelerator === registeredQuickAddAccelerator) return true;

  const previous = registeredQuickAddAccelerator;
  if (previous) {
    try {
      globalShortcut.unregister(previous);
    } catch {
      // Ignore
    }
    registeredQuickAddAccelerator = '';
  }

  try {
    const ok = globalShortcut.register(accelerator, () => {
      showAndFocusMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('kortex:quick-add');
      }
    });
    if (ok) {
      registeredQuickAddAccelerator = accelerator;
      return true;
    }
  } catch {
    // Restore previous working shortcut below if new registration failed
  }

  if (previous) {
    try {
      const restored = globalShortcut.register(previous, () => {
        showAndFocusMainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('kortex:quick-add');
        }
      });
      if (restored) registeredQuickAddAccelerator = previous;
    } catch {
      // Ignore restore failure
    }
  }
  return false;
}

function buildAppContentSecurityPolicy(): string {
  return [
    `default-src 'self' ${APP_ORIGIN}`,
    `script-src 'self' ${APP_ORIGIN}`,
    `style-src 'self' 'unsafe-inline' ${APP_ORIGIN} https://fonts.googleapis.com`,
    `font-src 'self' data: blob: ${APP_ORIGIN} https: http://localhost:* http://127.0.0.1:*`,
    `img-src 'self' data: blob: ${APP_ORIGIN} https: http://localhost:* http://127.0.0.1:*`,
    `media-src 'self' data: blob: ${APP_ORIGIN} https: http://localhost:* http://127.0.0.1:*`,
    `connect-src 'self' ${APP_ORIGIN} https: http://localhost:* http://127.0.0.1:*`,
    `frame-src https://open.spotify.com https://embed.music.apple.com`,
    `worker-src 'self' blob: ${APP_ORIGIN}`,
    "form-action 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

function registerStaticAppProtocol(): void {
  const distRoot = path.resolve(resolveWebDistDir());
  const cspHeader = buildAppContentSecurityPolicy();

  protocol.handle(APP_SCHEME, async (request) => {
    const method = (request.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
    }
    let parsed: URL;
    try {
      parsed = new URL(request.url);
    } catch {
      return new Response('Bad Request', { status: 400 });
    }

    if (parsed.origin !== APP_ORIGIN) {
      return new Response('Forbidden', { status: 403 });
    }

    let decodedPath = '/';
    try {
      decodedPath = decodeURIComponent(parsed.pathname || '/');
    } catch {
      return new Response('Bad Request', { status: 400 });
    }

    const relative = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
    // Reject colons (Windows NTFS `::$DATA` ADS), control chars, and backslashes
    if (/[:\\\u0000-\u001f\u007f]/.test(relative)) {
      return new Response('Forbidden', { status: 403 });
    }
    let candidate = path.resolve(distRoot, relative);
    if (candidate !== distRoot && !candidate.startsWith(distRoot + path.sep)) {
      return new Response('Forbidden', { status: 403 });
    }

    try {
      const existsAsFile = fs.existsSync(candidate) && fs.statSync(candidate).isFile();
      if (!existsAsFile) {
        const ext = path.extname(relative).toLowerCase();
        if (relative.startsWith('assets/') || (ext && ext !== '.html' && !relative.startsWith('share/'))) {
          return new Response('Not Found', { status: 404 });
        }
        candidate = path.join(distRoot, 'index.html');
        if (!fs.existsSync(candidate)) {
          return new Response('Kortex web bundle não encontrado. Execute `pnpm --filter @kortex/web build`.', {
            status: 500,
            headers: { 'content-type': 'text/plain; charset=utf-8' },
          });
        }
      }

      const upstream = await net.fetch(pathToFileURL(candidate).toString());
      const headers = new Headers(upstream.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      const contentType = (headers.get('content-type') || '').toLowerCase();
      const extLower = path.extname(candidate).toLowerCase();
      if (
        extLower === '.html' ||
        extLower === '.svg' ||
        contentType.includes('text/html') ||
        contentType.includes('image/svg+xml')
      ) {
        headers.set('Content-Security-Policy', cspHeader);
      }
      return new Response(method === 'HEAD' ? null : upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers,
      });
    } catch {
      return new Response('Internal Server Error', { status: 500 });
    }
  });
}

function loadAppIcon(preferSmallTray = false): NativeImage {
  const filename = preferSmallTray
    ? process.platform === 'win32'
      ? 'icon.ico'
      : '32x32.png'
    : process.platform === 'win32'
      ? 'icon.ico'
      : 'icon.png';
  const img = nativeImage.createFromPath(resolveAssetPath(filename));
  if (preferSmallTray && process.platform !== 'win32' && !img.isEmpty()) {
    return img.resize({ width: 22, height: 22 });
  }
  return img;
}

function createSystemTray(): void {
  if (tray) return;
  try {
    const icon = loadAppIcon(true);
    tray = new Tray(icon);
    tray.setToolTip('Kortex — Repetição Espaçada & FSRS');

    const menu = Menu.buildFromTemplate([
      {
        label: 'Abrir Kortex',
        click: () => showAndFocusMainWindow(),
      },
      {
        label: 'Adicionar Cartão Rápido',
        click: () => {
          showAndFocusMainWindow();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('kortex:quick-add');
          }
        },
      },
      {
        label: 'Sincronizar Agora',
        click: () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('kortex:sync-now');
          }
        },
      },
      { type: 'separator' },
      {
        label: 'Sair do Kortex',
        click: () => {
          requestGracefulQuit();
        },
      },
    ]);

    tray.setContextMenu(menu);
    tray.on('click', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isVisible() && mainWindow.isFocused()) {
        if (minimizeToTray) mainWindow.hide();
      } else {
        showAndFocusMainWindow();
      }
    });
    tray.on('double-click', () => showAndFocusMainWindow());
  } catch {
    tray = null;
  }
}

function createMainWindow(): void {
  const state = loadWindowState();
  const win = new BrowserWindow({
    title: APP_TITLE,
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    autoHideMenuBar: true,
    icon: loadAppIcon(false),
    backgroundColor: '#171822',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  win.setMenuBarVisibility(false);

  const openedAtLogin =
    process.argv.includes('--autostart') ||
    (process.platform === 'darwin' && Boolean(app.getLoginItemSettings().wasOpenedAtLogin));
  const startedHidden = openedAtLogin && minimizeToTray && tray !== null;
  let shouldMaximizeOnShow = Boolean(state.isMaximized);
  win.once('ready-to-show', () => {
    if (!startedHidden) {
      if (shouldMaximizeOnShow) {
        shouldMaximizeOnShow = false;
        win.maximize();
      }
      win.show();
    }
  });
  win.on('show', () => {
    if (shouldMaximizeOnShow) {
      shouldMaximizeOnShow = false;
      win.maximize();
    }
  });
  win.webContents.on('did-start-loading', () => {
    deepLinkListenerReady = false;
  });

  win.on('resize', () => scheduleSaveWindowState(win));
  win.on('move', () => scheduleSaveWindowState(win));
  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
      deepLinkListenerReady = false;
    }
  });

  win.on('close', (event) => {
    saveWindowState(win);
    if (isQuitting) return;

    if (pendingCloseSync) {
      event.preventDefault();
      return;
    }

    if (minimizeToTray && tray !== null) {
      event.preventDefault();
      win.hide();
      return;
    }

    // On macOS, clicking the red close button closes the window without force-quitting the app
    if (process.platform === 'darwin') {
      return;
    }

    if (!startCloseSyncOrQuit()) {
      event.preventDefault();
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    openSafeExternalUrl(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (isAllowedInternalNavigation(targetUrl)) return;
    event.preventDefault();
    openSafeExternalUrl(targetUrl);
  });

  win.webContents.on('will-redirect', (details) => {
    if (!details.isMainFrame) return;
    if (isAllowedInternalNavigation(details.url)) return;
    details.preventDefault();
  });

  win.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  const devUrl = getDevServerUrl();
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadURL(`${APP_ORIGIN}/`);
  }

  mainWindow = win;
}

function setLinuxAutostart(enabled: boolean): void {
  const xdgConfig = process.env.XDG_CONFIG_HOME?.trim() || path.join(os.homedir(), '.config');
  const autostartDir = path.join(xdgConfig, 'autostart');
  const desktopFile = path.join(autostartDir, 'kortex.desktop');
  if (!enabled) {
    try {
      if (fs.existsSync(desktopFile)) fs.unlinkSync(desktopFile);
    } catch {
      // Ignore cleanup failure
    }
    return;
  }
  const rawExec = process.env.APPIMAGE || process.execPath;
  if (/[\r\n]/.test(rawExec)) return;
  const execPath = rawExec
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/`/g, '\\`')
    .replace(/%/g, '%%');
  const contents = [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=Kortex',
    'Comment=Kortex Spaced Repetition & FSRS',
    `Exec="${execPath}" --autostart`,
    'Terminal=false',
    'Categories=Education;',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
  fs.mkdirSync(autostartDir, { recursive: true });
  fs.writeFileSync(desktopFile, contents, 'utf-8');
}

function registerIpcHandlers(): void {
  ipcMain.handle('desktop:set-minimize-to-tray', (event, enabled: boolean) => {
    assertTrustedIpcSender(event);
    minimizeToTray = Boolean(enabled);
  });

  ipcMain.handle('desktop:set-auto-sync-on-close', (event, enabled: boolean) => {
    assertTrustedIpcSender(event);
    autoSyncOnClose = Boolean(enabled);
  });

  ipcMain.handle('desktop:confirm-exit', (event) => {
    assertTrustedIpcSender(event);
    if (closeFallbackTimer) {
      clearTimeout(closeFallbackTimer);
      closeFallbackTimer = null;
    }
    isQuitting = true;
    pendingCloseSync = false;
    app.quit();
  });

  ipcMain.handle('desktop:set-window-zoom', (event, zoomPct: number) => {
    assertTrustedIpcSender(event);
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const numeric = Number.isFinite(zoomPct) ? zoomPct : 100;
    const clamped = Math.min(130, Math.max(80, Math.round(numeric)));
    mainWindow.webContents.setZoomFactor(clamped / 100);
  });

  ipcMain.handle('desktop:set-launch-at-startup', (event, enabled: boolean) => {
    assertTrustedIpcSender(event);
    if (!app.isPackaged) return;
    const flag = Boolean(enabled);
    if (process.platform === 'linux') {
      try {
        setLinuxAutostart(flag);
      } catch {
        // Non-fatal
      }
      return;
    }
    try {
      const loginPath =
        process.platform === 'win32'
          ? process.env.PORTABLE_EXECUTABLE_FILE || process.execPath
          : undefined;
      app.setLoginItemSettings({
        openAtLogin: flag,
        ...(loginPath ? { path: loginPath } : {}),
        ...(process.platform === 'win32' ? { args: ['--autostart'] } : {}),
      });
    } catch {
      // Non-fatal on unsupported environments
    }
  });

  ipcMain.handle('desktop:set-global-shortcut', (event, shortcut: string) => {
    assertTrustedIpcSender(event);
    return registerQuickAddShortcut(typeof shortcut === 'string' ? shortcut : '');
  });

  ipcMain.handle('desktop:take-pending-open-files', (event) => {
    assertTrustedIpcSender(event);
    return pendingOpenFiles.splice(0, pendingOpenFiles.length);
  });

  ipcMain.handle('desktop:read-pending-apkg-file', async (event, rawPath: string) => {
    assertTrustedIpcSender(event);
    if (typeof rawPath !== 'string') return null;
    const canonical = canonicalPackagePath(rawPath);
    if (!canonical || !allowedPackageFiles.has(canonical)) return null;
    allowedPackageFiles.delete(canonical);
    try {
      const stat = await fs.promises.stat(canonical);
      if (stat.size <= 0 || stat.size > MAX_APKG_READ_BYTES) return null;
      return await fs.promises.readFile(canonical);
    } catch {
      return null;
    }
  });

  ipcMain.handle('desktop:take-pending-deep-links', (event) => {
    assertTrustedIpcSender(event);
    deepLinkListenerReady = true;
    return pendingDeepLinks.splice(0, pendingDeepLinks.length);
  });
}

function configureSessionPermissions(): void {
  const allowedPerms = new Set(['media', 'notifications', 'clipboard-sanitized-write']);
  const isTrustedPermOrigin = (rawUrl: string): boolean => {
    if (!rawUrl) return false;
    try {
      const origin = new URL(rawUrl).origin;
      if (origin === APP_ORIGIN) return true;
      const devUrl = getDevServerUrl();
      if (devUrl && origin === new URL(devUrl).origin) return true;
      return false;
    } catch {
      return false;
    }
  };
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const reqUrl = details?.requestingUrl || webContents.getURL();
    if (!isTrustedPermOrigin(reqUrl) || !allowedPerms.has(permission)) {
      callback(false);
      return;
    }
    if (
      permission === 'media' &&
      details &&
      'mediaTypes' in details &&
      Array.isArray(details.mediaTypes) &&
      details.mediaTypes.includes('video')
    ) {
      callback(false);
      return;
    }
    callback(true);
  });
  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details) => {
    if (!isTrustedPermOrigin(requestingOrigin) || !allowedPerms.has(permission)) {
      return false;
    }
    if (permission === 'media' && details?.mediaType === 'video') {
      return false;
    }
    return true;
  });
}

void app.whenReady().then(() => {
  app.setName('Kortex');
  if (app.isPackaged) {
    app.setAsDefaultProtocolClient('kortex');
  }
  configureSessionPermissions();
  registerStaticAppProtocol();
  registerIpcHandlers();
  createSystemTray();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    } else {
      showAndFocusMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && (!minimizeToTray || tray === null)) {
    app.quit();
  }
});

app.on('before-quit', (event) => {
  if (!startCloseSyncOrQuit()) {
    event.preventDefault();
  }
});

app.on('will-quit', () => {
  if (closeFallbackTimer) {
    clearTimeout(closeFallbackTimer);
    closeFallbackTimer = null;
  }
  if (boundsSaveTimer) {
    clearTimeout(boundsSaveTimer);
    boundsSaveTimer = null;
  }
  globalShortcut.unregisterAll();
});
