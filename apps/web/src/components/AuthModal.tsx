import React, { useState } from 'react';
import { Cloud, ExternalLink, LogOut, Server, ShieldCheck, X } from 'lucide-react';
import {
  DEFAULT_TUNNEL_URL,
  getAuthToken,
  getServerBaseUrl,
  getStoredUsername,
  isPublicWebDeployment,
  loginApi,
  logoutAllDevicesApi,
  ORIZN_ACADEMY_URL,
  setServerBaseUrl,
} from '../lib/apiClient.js';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnected: (username: string) => Promise<void>;
  onDisconnected: () => void;
  onLogoutAllDevices?: () => Promise<void>;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onConnected,
  onDisconnected,
  onLogoutAllDevices,
}) => {
  const [serverUrl, setServerUrl] = useState(getServerBaseUrl());
  const [username, setUsername] = useState(getStoredUsername() || '');
  const [password, setPassword] = useState('');
  const [botTrap, setBotTrap] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const isAuth = Boolean(getAuthToken());
  const isWeb = isPublicWebDeployment();

  const handleClose = () => {
    setPassword('');
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      setServerBaseUrl(serverUrl);
      const res = await loginApi(username, password, 'login', botTrap);
      setPassword('');
      await onConnected(res.user.username);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao conectar ao servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
      <div className="oni-modal-card w-full max-w-md p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cloud className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
            <h2 className="text-lg font-bold">Conta Kortex & Sync</h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar"
            className="p-1.5 rounded-xl hover:bg-[var(--highlight-bg)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isAuth ? (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 space-y-1">
              <div>
                Conectado como <b>{getStoredUsername()}</b> em{' '}
                <code>{getServerBaseUrl() || window.location.origin}</code>.
              </div>
              <div className="opacity-80">
                Sessão persistente Offline-First ativa: você pode revisar sem internet e tudo será
                sincronizado automaticamente quando reconectar.
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={async () => {
                  setLoading(true);
                  try {
                    if (onLogoutAllDevices) {
                      await onLogoutAllDevices();
                    } else {
                      await logoutAllDevicesApi();
                      onDisconnected();
                    }
                    onClose();
                  } finally {
                    setLoading(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-amber-500/40 text-amber-400 hover:bg-amber-500/15 cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Encerrar em todos os dispositivos</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  onDisconnected();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-red-500/40 text-red-400 hover:bg-red-500/15 cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sair da conta</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            {/* Honeypot */}
            <input
              type="text"
              name="website_url"
              value={botTrap}
              onChange={(e) => setBotTrap(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              style={{ position: 'absolute', left: '-9999px', opacity: 0, pointerEvents: 'none' }}
            />

            {!isWeb && (
              <div>
                <label
                  htmlFor="kortex-auth-server"
                  className="oni-eyebrow flex items-center gap-1.5 mb-1"
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>SERVIDOR / CLOUDFLARE TUNNEL</span>
                </label>
                <input
                  id="kortex-auth-server"
                  type="text"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder={`Automático (${DEFAULT_TUNNEL_URL})`}
                  className="oni-input w-full px-3 py-2"
                />
              </div>
            )}

            <div>
              <label htmlFor="kortex-auth-username" className="oni-eyebrow block mb-1">
                E-MAIL OU USUÁRIO (ORIZN ACADEMY)
              </label>
              <input
                id="kortex-auth-username"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="voce@exemplo.com"
                className="oni-input w-full px-3 py-2"
              />
            </div>

            <div>
              <label htmlFor="kortex-auth-password" className="oni-eyebrow block mb-1">
                SENHA
              </label>
              <input
                id="kortex-auth-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Sua senha da Orizn Academy"
                className="oni-input w-full px-3 py-2"
              />
            </div>

            <div
              className="p-2.5 rounded-xl flex items-center justify-between gap-2"
              style={{ background: 'var(--surface-input)' }}
            >
              <span className="inline-flex items-center gap-1.5 opacity-80">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Requer conta válida na Orizn Academy</span>
              </span>
              <a
                href={ORIZN_ACADEMY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline shrink-0"
                style={{ color: 'var(--accent-color)' }}
              >
                <span>Abrir Academy</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            {error && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-400">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              {!isWeb && (
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 rounded-xl border cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                >
                  Usar Offline neste Dispositivo
                </button>
              )}
              <button
                type="submit"
                disabled={loading}
                className="onigiri-btn-primary px-5 py-2 rounded-xl shadow cursor-pointer"
              >
                {loading ? 'Validando...' : 'Entrar & Sincronizar'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
