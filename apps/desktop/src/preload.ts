import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron';

function subscribeVoidChannel(channel: string, cb: () => void): () => void {
  const listener = (_event: IpcRendererEvent) => cb();
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

function subscribeStringChannel(channel: string, cb: (value: string) => void): () => void {
  const listener = (_event: IpcRendererEvent, value: unknown) => {
    if (typeof value === 'string' && value.length > 0) {
      cb(value);
    }
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const kortexDesktopApi = {
  isElectron: true as const,
  platform: process.platform,
  setMinimizeToTray: (enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('desktop:set-minimize-to-tray', Boolean(enabled)),
  setAutoSyncOnClose: (enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('desktop:set-auto-sync-on-close', Boolean(enabled)),
  confirmAppExit: (): Promise<void> => ipcRenderer.invoke('desktop:confirm-exit'),
  setWindowZoom: (zoomPct: number): Promise<void> =>
    ipcRenderer.invoke('desktop:set-window-zoom', zoomPct),
  setLaunchAtStartup: (enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('desktop:set-launch-at-startup', Boolean(enabled)),
  setGlobalQuickAddShortcut: (shortcut: string): Promise<boolean> =>
    ipcRenderer.invoke('desktop:set-global-shortcut', shortcut),
  takePendingOpenFiles: (): Promise<string[]> =>
    ipcRenderer.invoke('desktop:take-pending-open-files'),
  readPendingApkgFile: (filePath: string): Promise<Uint8Array | null> =>
    ipcRenderer.invoke('desktop:read-pending-apkg-file', filePath),
  takePendingDeepLinks: (): Promise<string[]> =>
    ipcRenderer.invoke('desktop:take-pending-deep-links'),
  onBeforeClose: (cb: () => void): (() => void) =>
    subscribeVoidChannel('kortex:before-close', cb),
  onQuickAdd: (cb: () => void): (() => void) => subscribeVoidChannel('kortex:quick-add', cb),
  onSyncNow: (cb: () => void): (() => void) => subscribeVoidChannel('kortex:sync-now', cb),
  onOpenApkgFiles: (cb: () => void): (() => void) =>
    subscribeVoidChannel('kortex:open-files', cb),
  onDeepLink: (cb: (url: string) => void): (() => void) =>
    subscribeStringChannel('kortex:deep-link', cb),
};

contextBridge.exposeInMainWorld('kortexDesktop', kortexDesktopApi);
