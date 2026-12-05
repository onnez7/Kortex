import React, { useState } from 'react';
import { Download, ExternalLink, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import type { SharedDeckSummary } from '@kortex/shared';
import { loginApi, ORIZN_ACADEMY_URL } from '../lib/apiClient.js';

interface WebAuthGateProps {
  onAuthenticated: (username: string) => Promise<void>;
  pendingShare?: SharedDeckSummary | null;
}

export const WebAuthGate: React.FC<WebAuthGateProps> = ({ onAuthenticated, pendingShare }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [botTrap, setBotTrap] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await loginApi(username, password, 'login', botTrap);
      await onAuthenticated(res.user.username);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível autenticar com a Orizn Academy.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-4"
      style={{ background: '#16222a', color: '#eef4f1' }}
    >
      <div
        className="w-full max-w-[430px] rounded-[24px] p-6 sm:p-8 space-y-6 shadow-2xl border"
        style={{
          background: '#1c2b35',
          borderColor: 'rgba(220, 234, 229, 0.12)',
        }}
      >
        <div className="flex flex-col items-center text-center space-y-3">
          <img
            src="/assets/kortex/logo-principal.svg"
            alt="Kortex"
            className="h-14 w-auto select-none"
          />
          <div>
            <h1 className="text-xl font-bold tracking-tight">Entrar no Kortex</h1>
            <p className="text-xs mt-1 leading-relaxed" style={{ color: '#9ab0aa' }}>
              Acesse com sua conta da <b>Orizn Academy</b> para sincronizar seus baralhos,
              estatísticas FSRS e ofensiva na nuvem.
            </p>
          </div>
        </div>

        {pendingShare && (
          <div
            className="p-3.5 rounded-xl border text-left space-y-1"
            style={{
              background: 'rgba(94, 234, 212, 0.1)',
              borderColor: 'rgba(94, 234, 212, 0.3)',
            }}
          >
            <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: '#5eead4' }}>
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Baralho compartilhado pronto para você!</span>
            </div>
            <div className="text-xs font-semibold truncate">{pendingShare.title}</div>
            <div className="text-[11px]" style={{ color: '#9ab0aa' }}>
              {pendingShare.cardCount} cartões • {pendingShare.deckCount} baralhos • por {pendingShare.ownerName}.
              Entre na sua conta para adicionar este baralho com 1 clique.
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* Anti-Bot Honeypot (hidden from humans) */}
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

          <div className="space-y-1.5">
            <label
              htmlFor="kortex-gate-username"
              className="block text-[11px] font-semibold uppercase tracking-wider opacity-75"
            >
              E-mail ou Usuário (Orizn Academy)
            </label>
            <input
              id="kortex-gate-username"
              type="text"
              required
              autoFocus
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="voce@exemplo.com"
              className="w-full px-3.5 py-2.5 rounded-xl text-sm outline-none border transition-colors"
              style={{
                background: '#131d24',
                borderColor: 'rgba(220, 234, 229, 0.14)',
                color: '#ffffff',
              }}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="kortex-gate-password"
              className="block text-[11px] font-semibold uppercase tracking-wider opacity-75"
            >
              Senha
            </label>
            <input
              id="kortex-gate-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Sua senha da Orizn Academy"
              className="w-full px-3.5 py-2.5 rounded-xl text-sm outline-none border transition-colors"
              style={{
                background: '#131d24',
                borderColor: 'rgba(220, 234, 229, 0.14)',
                color: '#ffffff',
              }}
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/35 text-red-300 leading-relaxed">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-opacity cursor-pointer disabled:opacity-55"
            style={{ background: '#5eead4', color: '#0f1c24' }}
          >
            <Lock className="w-4 h-4" />
            <span>{loading ? 'Validando na Orizn Academy...' : 'Entrar com Orizn Academy'}</span>
          </button>
        </form>

        <div
          className="pt-4 border-t space-y-2.5 text-[11.5px]"
          style={{ borderColor: 'rgba(220, 234, 229, 0.1)', color: '#9ab0aa' }}
        >
          <a
            href={ORIZN_ACADEMY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between px-3.5 py-2.5 rounded-xl hover:bg-white/5 transition-colors"
            style={{ background: 'rgba(255,255,255,0.03)' }}
          >
            <span className="inline-flex items-center gap-2 font-medium text-slate-200">
              <Sparkles className="w-3.5 h-3.5 text-[#5eead4]" />
              <span>Acessar Orizn Academy</span>
            </span>
            <ExternalLink className="w-3.5 h-3.5 opacity-70" />
          </a>

          <a
            href="/downloads"
            className="flex items-center justify-between px-3.5 py-2.5 rounded-xl hover:bg-white/5 transition-colors"
            style={{ background: 'rgba(255,255,255,0.03)' }}
          >
            <span className="inline-flex items-center gap-2 font-medium text-slate-200">
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>Baixar App (Android & Computador)</span>
            </span>
            <ExternalLink className="w-3.5 h-3.5 opacity-70" />
          </a>

          <div className="flex items-start gap-2 px-1 opacity-80 leading-relaxed">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            <span>
              Proteção Anti-Bot ativa. No app de PC ou Celular você pode estudar 100% offline sem
              internet e sincronizar automaticamente quando reconectar.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
