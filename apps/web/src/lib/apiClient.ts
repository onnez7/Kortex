import type {
  AnkiWebSyncStatus,
  ApkgImportResult,
  BugReportItem,
  DownloadArtifactItem,
  SharedDeckImportResult,
  SharedDeckSummary,
  SocialOverviewResponse,
  SocialProfileSummary,
  SyncPullResponse,
  SyncPushRequest,
} from '@kortex/shared';

const STORAGE_SERVER_URL = 'kortex_server_url';
const STORAGE_AUTH_TOKEN = 'kortex_auth_token';
const STORAGE_USERNAME = 'kortex_username';
const LEGACY_SERVER_URL = 'omusubi_server_url';
const LEGACY_AUTH_TOKEN = 'omusubi_auth_token';
const LEGACY_USERNAME = 'omusubi_username';

export const DEFAULT_TUNNEL_URL = 'https://anki.orizn.digital';
export const ORIZN_ACADEMY_URL = 'https://academy.orizn.digital';

/**
 * Returns true when running inside a native desktop (Electron) or mobile (Capacitor) shell.
 * Native apps work 100% offline without requiring an account unless the user chooses to sync.
 */
export function isNativeAppShell(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    kortexDesktop?: { isElectron?: boolean };
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  if (w.kortexDesktop?.isElectron) return true;
  if (w.Capacitor?.isNativePlatform?.()) return true;
  return window.location.protocol === 'kortex-app:' || window.location.protocol === 'capacitor:';
}

/**
 * Returns true when accessed on the public/homelab web browser deployment (e.g. `anki.orizn.digital`),
 * where authentication via Orizn Academy is mandatory before loading the workspace.
 */
export function isPublicWebDeployment(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('forceAuthGate') === '1') return true;
  if (isNativeAppShell()) return false;
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return false;
  return true;
}

export function getServerBaseUrl(): string {
  const saved = localStorage.getItem(STORAGE_SERVER_URL) ?? localStorage.getItem(LEGACY_SERVER_URL);
  if (saved !== null) {
    return saved.replace(/\/$/, '');
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'anki.orizn.digital' || host === 'kortex.orizn.digital') {
      return '';
    }
    if (
      isNativeAppShell() ||
      window.location.protocol === 'kortex-app:' ||
      window.location.protocol === 'capacitor:' ||
      (window.location.protocol === 'https:' && host === 'localhost')
    ) {
      return DEFAULT_TUNNEL_URL;
    }
  }
  return '';
}

export function setServerBaseUrl(url: string): void {
  const clean = url.trim().replace(/\/$/, '');
  localStorage.setItem(STORAGE_SERVER_URL, clean);
  localStorage.removeItem(LEGACY_SERVER_URL);
}

export function getAuthToken(): string {
  return localStorage.getItem(STORAGE_AUTH_TOKEN) || localStorage.getItem(LEGACY_AUTH_TOKEN) || '';
}

export function getStoredUsername(): string {
  return localStorage.getItem(STORAGE_USERNAME) || localStorage.getItem(LEGACY_USERNAME) || '';
}

export function setAuthSession(token: string, username: string): void {
  localStorage.setItem(STORAGE_AUTH_TOKEN, token);
  localStorage.setItem(STORAGE_USERNAME, username);
  localStorage.removeItem(LEGACY_AUTH_TOKEN);
  localStorage.removeItem(LEGACY_USERNAME);
}

export function clearAuthSession(): void {
  localStorage.removeItem(STORAGE_AUTH_TOKEN);
  localStorage.removeItem(STORAGE_USERNAME);
  localStorage.removeItem(LEGACY_AUTH_TOKEN);
  localStorage.removeItem(LEGACY_USERNAME);
}

export async function logoutApi(): Promise<void> {
  const base = getServerBaseUrl();
  const token = getAuthToken();
  try {
    await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      credentials: 'include',
    });
  } catch {
    // Ignore network error so offline logout always succeeds
  } finally {
    clearAuthSession();
  }
}

export async function logoutAllDevicesApi(): Promise<void> {
  const base = getServerBaseUrl();
  const token = getAuthToken();
  try {
    await fetch(`${base}/api/auth/logout-all`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      credentials: 'include',
    });
  } catch {
    // Ignore network error so local session cleanup always succeeds
  } finally {
    clearAuthSession();
  }
}

export function getMediaBaseUrl(): string {
  const base = getServerBaseUrl();
  return `${base}/api/media`;
}

export function resolveMediaUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return '';
  const trimmed = pathOrUrl.trim();
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/assets/')
  ) {
    return trimmed;
  }

  const base = getServerBaseUrl();
  const token = getAuthToken();
  // On same-origin web browsers (`base === ''`), rely on the HttpOnly session cookie instead of leaking `?token=` in URLs
  const needsQueryToken = Boolean(token && (base !== '' || isNativeAppShell()));

  // Heal previously saved absolute /api/media/ or /api/social/media/ URLs that may carry a stale token
  const apiMediaMatch = /(\/api\/(?:social\/)?media\/[^?#]+)(?:\?([^#]*))?/i.exec(trimmed);
  if (apiMediaMatch) {
    const cleanPath = apiMediaMatch[1];
    const params = new URLSearchParams(apiMediaMatch[2] || '');
    params.delete('token');
    if (needsQueryToken) params.set('token', token);
    const qs = params.toString();
    return `${base}${cleanPath}${qs ? `?${qs}` : ''}`;
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  // Never attach `?token=<JWT>` to protocol-relative URLs (`//evil.test/...` or `/\evil.test/...`)
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '';
  }

  const hashIdx = trimmed.indexOf('#');
  const beforeHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  const hashPart = hashIdx >= 0 ? trimmed.slice(hashIdx) : '';

  const normalized = beforeHash.startsWith('/')
    ? beforeHash
    : `/api/media/${encodeURIComponent(beforeHash)}`;
  const sep = normalized.includes('?') ? '&' : '?';
  return needsQueryToken
    ? `${base}${normalized}${sep}token=${encodeURIComponent(token)}${hashPart}`
    : `${base}${normalized}${hashPart}`;
}

export class ApiHttpError extends Error {
  public readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
  }
}

async function apiFetch<T>(endpoint: string, init: RequestInit = {}): Promise<T> {
  const base = getServerBaseUrl();
  const token = getAuthToken();
  const headers = new Headers(init.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${base}${endpoint}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let errMsg = `Erro HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) errMsg = body.error;
    } catch {
      // Ignore non-JSON error
    }
    throw new ApiHttpError(res.status, errMsg);
  }
  return (await res.json()) as T;
}

export async function loginApi(
  username: string,
  password: string,
  mode: 'login' | 'register' = 'login',
  botTrap = ''
): Promise<{
  token: string;
  user: { id: string; username: string; displayName?: string; provider?: string };
}> {
  const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
  const result = await apiFetch<{
    token: string;
    user: { id: string; username: string; displayName?: string; provider?: string };
  }>(endpoint, {
    method: 'POST',
    body: JSON.stringify({ username, password, botTrap }),
  });
  setAuthSession(result.token, result.user.username);
  return result;
}

export async function syncWithServerApi(payload: SyncPushRequest): Promise<SyncPullResponse> {
  return apiFetch<SyncPullResponse>('/api/sync', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function uploadMediaFileApi(file: File): Promise<{ filename: string; url: string }> {
  const base = getServerBaseUrl();
  const token = getAuthToken();
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${base}/api/media`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error('Falha ao enviar arquivo de mídia.');
  }
  return (await res.json()) as { filename: string; url: string };
}

export async function uploadApkgChunkedApi(
  file: File,
  options: {
    preserveScheduling: boolean;
    deckPrefix?: string;
    onProgress?: (pct: number, phase: string) => void;
  }
): Promise<ApkgImportResult> {
  const CHUNK_SIZE = 10 * 1024 * 1024;
  const base = getServerBaseUrl();
  const token = getAuthToken();

  options.onProgress?.(2, 'Iniciando sessão de upload no servidor...');
  const initRes = await apiFetch<{ uploadId: string }>('/api/apkg/upload/init', {
    method: 'POST',
    body: '{}',
  });

  const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(file.size, start + CHUNK_SIZE);
    const slice = await file.slice(start, end).arrayBuffer();

    const res = await fetch(
      `${base}/api/apkg/upload/chunk?uploadId=${encodeURIComponent(initRes.uploadId)}&index=${i}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: slice,
        credentials: 'include',
      }
    );
    if (!res.ok) {
      throw new Error(`Falha ao enviar parte ${i + 1}/${totalChunks} do pacote.`);
    }
    const pct = Math.round(((i + 1) / totalChunks) * 80);
    options.onProgress?.(pct, `Enviando parte ${i + 1} de ${totalChunks}...`);
  }

  options.onProgress?.(82, 'Iniciando extração rápida em segundo plano...');
  const completeRes = await apiFetch<
    ApkgImportResult | { async: true; jobId: string }
  >('/api/apkg/upload/complete', {
    method: 'POST',
    body: JSON.stringify({
      uploadId: initRes.uploadId,
      preserveScheduling: options.preserveScheduling,
      deckPrefix: options.deckPrefix,
      async: true,
    }),
  });

  if ('async' in completeRes && completeRes.async && completeRes.jobId) {
    while (true) {
      await new Promise((r) => setTimeout(r, 650));
      const st = await apiFetch<{
        status: 'processing' | 'done' | 'error';
        pct: number;
        phase: string;
        result?: ApkgImportResult;
        error?: string;
      }>(`/api/apkg/upload/status/${encodeURIComponent(completeRes.jobId)}`);

      options.onProgress?.(st.pct || 85, st.phase || 'Processando cartões e mídias...');
      if (st.status === 'done' && st.result) {
        options.onProgress?.(100, 'Sincronizando baralhos importados...');
        return st.result;
      }
      if (st.status === 'error') {
        throw new Error(st.error || 'Falha ao extrair arquivo .apkg no servidor.');
      }
    }
  }

  options.onProgress?.(100, 'Importação concluída!');
  return completeRes as ApkgImportResult;
}

export async function checkServerMediaApi(): Promise<{
  totalStored: number;
  unusedFiles: string[];
  missingFiles: string[];
}> {
  return apiFetch('/api/maintenance/check-media');
}

export async function cleanServerMediaApi(filenames: string[]): Promise<{ removed: number }> {
  return apiFetch('/api/maintenance/clean-media', {
    method: 'POST',
    body: JSON.stringify({ filenames }),
  });
}

export async function checkServerDbApi(): Promise<{
  integrityOk: boolean;
  orphanedCardsCleaned: number;
  activeNotes: number;
  activeCards: number;
}> {
  return apiFetch('/api/maintenance/check-db', {
    method: 'POST',
    body: '{}',
  });
}

export async function triggerServerBackupApi(): Promise<{ filename: string; createdAt: number }> {
  return apiFetch<{ filename: string; createdAt: number }>('/api/admin/backup', {
    method: 'POST',
    body: '{}',
  });
}

export function getApkgExportUrl(deckId?: string, format: 'apkg' | 'colpkg' = 'apkg'): string {
  const base = getServerBaseUrl();
  const token = getAuthToken();
  const params = new URLSearchParams();
  if (deckId) params.set('deckId', deckId);
  if (format === 'colpkg') params.set('format', 'colpkg');
  const needsQueryToken = Boolean(base) || isNativeAppShell();
  if (needsQueryToken && token) params.set('token', token);
  return `${base}/api/apkg/export?${params.toString()}`;
}

export async function downloadApkgExportApi(
  deckId?: string,
  format: 'apkg' | 'colpkg' = 'apkg'
): Promise<void> {
  const base = getServerBaseUrl();
  const token = getAuthToken();
  const params = new URLSearchParams();
  if (deckId) params.set('deckId', deckId);
  if (format === 'colpkg') params.set('format', 'colpkg');
  const headers = new Headers();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(`${base}/api/apkg/export?${params.toString()}`, {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    let errMsg = `Erro HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) errMsg = body.error;
    } catch {
      // ignore
    }
    throw new ApiHttpError(res.status, errMsg);
  }
  const blob = await res.blob();
  const disp = res.headers.get('Content-Disposition') || '';
  const nameMatch = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(disp);
  let filename = format === 'colpkg' ? 'kortex-backup.colpkg' : 'kortex-deck.apkg';
  if (nameMatch) {
    try {
      filename = decodeURIComponent(nameMatch[1] || nameMatch[2]);
    } catch {
      filename = nameMatch[1] || nameMatch[2];
    }
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  }
}

// ============================================================================
// Manual-Only AnkiWeb Sync API (NEVER automatic — button-triggered with 60s cooldown)
// ============================================================================

export async function getAnkiWebStatusApi(): Promise<AnkiWebSyncStatus> {
  return apiFetch<AnkiWebSyncStatus>('/api/ankiweb/status');
}

export async function connectAnkiWebApi(
  username: string,
  password: string
): Promise<AnkiWebSyncStatus> {
  return apiFetch<AnkiWebSyncStatus>('/api/ankiweb/connect', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export async function disconnectAnkiWebApi(): Promise<AnkiWebSyncStatus> {
  return apiFetch<AnkiWebSyncStatus>('/api/ankiweb/disconnect', {
    method: 'DELETE',
  });
}

export interface AnkiWebPullResponse {
  ok: boolean;
  imported: ApkgImportResult;
  status: AnkiWebSyncStatus;
}

export async function pullFromAnkiWebApi(
  onProgress?: (phase: string) => void
): Promise<AnkiWebPullResponse> {
  onProgress?.('Iniciando sincronização completa com o AnkiWeb...');
  const startRes = await apiFetch<AnkiWebPullResponse | { async: true; jobId: string }>(
    '/api/ankiweb/pull',
    {
      method: 'POST',
      body: JSON.stringify({ async: true }),
    }
  );

  if ('async' in startRes && startRes.async && startRes.jobId) {
    while (true) {
      await new Promise((r) => setTimeout(r, 900));
      const st = await apiFetch<{
        status: 'processing' | 'done' | 'error';
        phase: string;
        result?: AnkiWebPullResponse;
        error?: string;
      }>(`/api/ankiweb/job/${encodeURIComponent(startRes.jobId)}`);

      if (st.phase) onProgress?.(st.phase);
      if (st.status === 'done' && st.result) {
        return st.result;
      }
      if (st.status === 'error') {
        throw new Error(st.error || 'Falha ao baixar coleção do AnkiWeb.');
      }
    }
  }

  return startRes as AnkiWebPullResponse;
}

export async function pushToAnkiWebApi(forceFull = false): Promise<{
  ok: boolean;
  status: AnkiWebSyncStatus;
}> {
  return apiFetch('/api/ankiweb/push', {
    method: 'POST',
    body: JSON.stringify({ forceFull }),
  });
}

// ============================================================================
// Duolingo-Style Social Profile, Public Directory, Friend Streaks & Nudges API
// ============================================================================

export async function getSocialOverviewApi(): Promise<SocialOverviewResponse> {
  return apiFetch<SocialOverviewResponse>('/api/social/overview');
}

export async function updateSocialProfileApi(patch: {
  handle?: string;
  bio?: string;
  isPublic?: boolean;
  displayName?: string;
  avatarUrl?: string;
  bannerUrl?: string;
}): Promise<{ profile: SocialProfileSummary }> {
  return apiFetch<{ profile: SocialProfileSummary }>('/api/social/profile', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function searchSocialUsersApi(
  query: string
): Promise<{ users: SocialProfileSummary[] }> {
  return apiFetch<{ users: SocialProfileSummary[] }>(
    `/api/social/search?q=${encodeURIComponent(query)}`
  );
}

export async function getPublicUserProfileApi(
  handleOrId: string
): Promise<{ profile: SocialProfileSummary }> {
  return apiFetch<{ profile: SocialProfileSummary }>(
    `/api/social/users/${encodeURIComponent(handleOrId)}`
  );
}

export async function followUserApi(targetUserId: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/social/follow/${encodeURIComponent(targetUserId)}`, {
    method: 'POST',
    body: '{}',
  });
}

export async function unfollowUserApi(targetUserId: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/social/follow/${encodeURIComponent(targetUserId)}`, {
    method: 'DELETE',
  });
}

export async function sendNudgeApi(
  targetUserId: string,
  kind: 'encourage' | 'congrats' | 'streak_alert' = 'encourage',
  message?: string
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/social/nudge/${encodeURIComponent(targetUserId)}`, {
    method: 'POST',
    body: JSON.stringify({ kind, message }),
  });
}

export async function markNudgesSeenApi(): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/api/social/nudges/seen', {
    method: 'POST',
    body: '{}',
  });
}

export async function submitBugReportApi(payload: {
  category: string;
  title: string;
  description: string;
  pageUrl?: string;
  userAgent?: string;
}): Promise<{ report: BugReportItem }> {
  return apiFetch<{ report: BugReportItem }>('/api/bug-reports', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function listBugReportsApi(): Promise<{
  isAdmin: boolean;
  reports: BugReportItem[];
}> {
  return apiFetch<{ isAdmin: boolean; reports: BugReportItem[] }>('/api/bug-reports');
}

export async function updateBugReportStatusApi(
  id: string,
  status: 'open' | 'resolved'
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/bug-reports/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function deleteBugReportApi(id: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/bug-reports/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------- Deck Sharing ----------

export function buildShareDeckUrl(code: string): string {
  const isHttpOrigin =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
    !isNativeAppShell();
  const base = isHttpOrigin ? window.location.origin : getServerBaseUrl() || DEFAULT_TUNNEL_URL;
  return `${base.replace(/\/$/, '')}/share/${encodeURIComponent(code)}`;
}

export async function getSharedDeckPublicApi(code: string): Promise<{ ok: boolean; share: SharedDeckSummary }> {
  const base = getServerBaseUrl();
  const res = await fetch(`${base}/api/shares/${encodeURIComponent(code)}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error((err as { error?: string }).error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<{ ok: boolean; share: SharedDeckSummary }>;
}

export async function listMyDeckSharesApi(): Promise<{ ok: boolean; shares: SharedDeckSummary[] }> {
  return apiFetch<{ ok: boolean; shares: SharedDeckSummary[] }>('/api/shares');
}

export async function createDeckShareApi(payload: {
  deckId: string;
  title?: string;
  description?: string;
  defaultParentPrefix?: string;
  includeSubdecks?: boolean;
}): Promise<{ ok: boolean; share: SharedDeckSummary }> {
  return apiFetch<{ ok: boolean; share: SharedDeckSummary }>('/api/shares', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createBulkSubdeckSharesApi(payload: {
  parentDeckId: string;
  defaultParentPrefix?: string;
  includeSubdecks?: boolean;
}): Promise<{ ok: boolean; shares: SharedDeckSummary[] }> {
  return apiFetch<{ ok: boolean; shares: SharedDeckSummary[] }>('/api/shares/bulk-subdecks', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateDeckShareApi(
  code: string,
  patch: {
    title?: string;
    description?: string;
    defaultParentPrefix?: string;
    includeSubdecks?: boolean;
    isPublic?: boolean;
  }
): Promise<{ ok: boolean; share: SharedDeckSummary }> {
  return apiFetch<{ ok: boolean; share: SharedDeckSummary }>(`/api/shares/${encodeURIComponent(code)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function deleteDeckShareApi(code: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/shares/${encodeURIComponent(code)}`, {
    method: 'DELETE',
  });
}

export async function importSharedDeckApi(
  code: string,
  targetParentPrefix?: string
): Promise<SharedDeckImportResult> {
  return apiFetch<SharedDeckImportResult>(`/api/shares/${encodeURIComponent(code)}/import`, {
    method: 'POST',
    body: JSON.stringify(
      targetParentPrefix !== undefined ? { targetParentPrefix } : {}
    ),
  });
}

export async function listDownloadsApi(): Promise<{ ok: boolean; files: DownloadArtifactItem[] }> {
  const base = getServerBaseUrl();
  const res = await fetch(`${base}/api/downloads`);
  if (!res.ok) {
    return { ok: false, files: [] };
  }
  return res.json() as Promise<{ ok: boolean; files: DownloadArtifactItem[] }>;
}

export function getDownloadFileUrl(relativeOrFilename: string): string {
  const base = getServerBaseUrl();
  if (relativeOrFilename.startsWith('http://') || relativeOrFilename.startsWith('https://')) {
    return relativeOrFilename;
  }
  if (relativeOrFilename.startsWith('/')) {
    return `${base}${relativeOrFilename}`;
  }
  return `${base}/api/downloads/${encodeURIComponent(relativeOrFilename)}`;
}
