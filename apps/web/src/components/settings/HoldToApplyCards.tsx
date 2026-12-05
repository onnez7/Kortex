import React, { useEffect, useRef, useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import type { AppLanguage, ThemeDefinition } from '@kortex/shared';

export const LANGUAGE_CARD_META: Record<
  AppLanguage,
  {
    short: string;
    badge: string;
    hello: string;
    native: string;
    save: string;
    search: string;
    modes: string;
    themes: string;
  }
> = {
  en: { short: 'US', badge: 'EN', hello: 'Hello', native: 'English', save: 'Save', search: 'Search', modes: 'Modes', themes: 'Themes' },
  'fr-FR': { short: 'FR', badge: 'FR-FR', hello: 'Bonjour', native: 'Français', save: 'Enregistrer', search: 'Rechercher', modes: 'Modes', themes: 'Thèmes' },
  'es-ES': { short: 'ES', badge: 'ES-ES', hello: '¡Hola!', native: 'Español', save: 'Guardar', search: 'Buscar', modes: 'Modos', themes: 'Temas' },
  'pt-BR': { short: 'BR', badge: 'PT-BR', hello: 'Olá', native: 'Português', save: 'Salvar', search: 'Buscar', modes: 'Modos', themes: 'Temas' },
  'de-DE': { short: 'DE', badge: 'DE-DE', hello: 'Hallo', native: 'Deutsch', save: 'Speichern', search: 'Suchen', modes: 'Modi', themes: 'Designs' },
  'zh-CN': { short: 'CN', badge: 'ZH-CN', hello: '你好', native: '简体中文', save: '保存', search: '搜索', modes: '模式', themes: '主题' },
  'ja-JP': { short: 'JP', badge: 'JA-JP', hello: 'こんにちは', native: '日本語', save: '保存', search: '検索', modes: 'モード', themes: 'テーマ' },
  'ko-KR': { short: 'KR', badge: 'KO-KR', hello: '안녕하세요', native: '한국어', save: '저장', search: '검색', modes: '모드', themes: '테마' },
};

export const LANGUAGE_DISPLAY_ORDER: AppLanguage[] = [
  'en',
  'fr-FR',
  'es-ES',
  'pt-BR',
  'de-DE',
  'zh-CN',
  'ja-JP',
  'ko-KR',
];

export const ThemeHoldCard: React.FC<{
  name: string;
  def: ThemeDefinition;
  active: boolean;
  holdLabel?: string;
  onApply: () => void;
  onRemove?: () => void;
}> = ({ name, def, active, onApply, onRemove }) => {
  const [justApplied, setJustApplied] = useState(false);
  const flashTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    },
    []
  );

  const handleActivate = () => {
    onApply();
    setJustApplied(true);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null;
      setJustApplied(false);
    }, 600);
  };

  const lightBg = def.light['--bg'];
  const accent = def.light['--accent-color'] || def.dark['--accent-color'];
  const darkBg = def.dark['--bg'];

  return (
    <div className="relative group/tile select-none">
      <button
        type="button"
        onClick={handleActivate}
        aria-pressed={active}
        aria-label={active ? `Tema ativo: ${name}` : `Aplicar tema ${name}`}
        className={`osw-theme-tile w-full text-left flex flex-col gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--osw-accent)] ${
          active ? 'is-active' : ''
        }`}
        title={active ? `Tema ativo: ${name}` : `Clique ou pressione Enter para aplicar "${name}"`}
      >
        <span className="osw-theme-art-wrap relative">
          <span className="osw-theme-peek osw-theme-peek-a" style={{ background: lightBg }} />
          <span className="osw-theme-peek osw-theme-peek-b" style={{ background: accent }} />
          <span className="osw-theme-art">
            <span className="osw-theme-band" style={{ background: lightBg }} />
            <span className="osw-theme-band" style={{ background: accent }} />
            <span className="osw-theme-band" style={{ background: darkBg }} />
          </span>
          {!active && (
            <span
              className={`pointer-events-none absolute inset-x-1.5 bottom-2 z-20 flex justify-center transition-opacity duration-150 ${
                justApplied
                  ? 'opacity-100'
                  : 'opacity-0 group-hover/tile:opacity-100 group-focus-within/tile:opacity-100'
              }`}
            >
              <span className="osw-theme-hold-pill">
                <span className="relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-semibold whitespace-nowrap">
                  <span>{justApplied ? 'Aplicado!' : 'Aplicar tema'}</span>
                </span>
              </span>
            </span>
          )}
        </span>

        <span className="px-0.5">
          <span className="block font-semibold text-[12.5px] truncate">{name}</span>
          <span
            className="flex items-center gap-1.5 text-[10.5px]"
            style={{ color: 'var(--osw-fg-faint)' }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: def.light['--accent-color'] }}
            />
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: def.dark['--accent-color'] }}
            />
            <span>Claro · Escuro</span>
          </span>
        </span>
      </button>

      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label={`Remover tema personalizado ${name}`}
          className="opacity-0 group-hover/tile:opacity-100 group-focus-within/tile:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-white absolute top-2 right-2 z-30 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer transition-opacity"
          title="Remover tema personalizado"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      )}
    </div>
  );
};

export const LanguageHoldCard: React.FC<{
  code: AppLanguage;
  meta: (typeof LANGUAGE_CARD_META)[AppLanguage];
  selected: boolean;
  holdLabel?: string;
  activeLabel: string;
  onHover: (code: AppLanguage | null) => void;
  onApply: () => void;
}> = ({ code, meta, selected, activeLabel, onHover, onApply }) => {
  const [justApplied, setJustApplied] = useState(false);
  const flashTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    },
    []
  );

  const handleActivate = () => {
    onApply();
    setJustApplied(true);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null;
      setJustApplied(false);
    }, 600);
  };

  return (
    <button
      type="button"
      onMouseEnter={() => onHover(code)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(code)}
      onBlur={() => onHover(null)}
      onClick={handleActivate}
      aria-pressed={selected}
      aria-label={selected ? `${activeLabel}: ${meta.native}` : `Aplicar idioma ${meta.native}`}
      className="group/lang p-4 rounded-[18px] text-left flex flex-col justify-between min-h-[144px] transition-all cursor-pointer relative overflow-hidden select-none hover:bg-[var(--osw-surface-alt)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--osw-accent)]"
      style={{
        background: selected ? 'var(--osw-accent-wash)' : 'var(--osw-surface)',
        border: `1px solid ${selected ? 'var(--osw-accent-line)' : 'var(--osw-hairline)'}`,
      }}
      title={selected ? `${activeLabel}: ${meta.native}` : `Clique ou pressione Enter para aplicar ${meta.native}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[14px] font-bold tracking-wide">{meta.short}</span>
        <span
          className="text-[10px] font-semibold uppercase tracking-wider"
          style={{ color: 'var(--osw-fg-faint)' }}
        >
          {meta.badge}
        </span>
      </div>

      <div className="text-[20px] font-semibold leading-snug my-2 truncate">{meta.hello}</div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px]" style={{ color: 'var(--osw-fg-muted)' }}>
          {meta.native}
        </span>
        {selected && (
          <span
            className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
            style={{ background: 'var(--osw-accent)', color: 'var(--osw-accent-fg)' }}
          >
            <Check className="w-3 h-3 stroke-[3]" />
          </span>
        )}
      </div>

      {!selected && (
        <span
          className={`pointer-events-none absolute inset-x-2 bottom-2.5 z-20 flex justify-center transition-opacity duration-150 ${
            justApplied
              ? 'opacity-100'
              : 'opacity-0 group-hover/lang:opacity-100 group-focus-visible/lang:opacity-100'
          }`}
        >
          <span className="osw-theme-hold-pill">
            <span className="relative z-10 inline-flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-semibold whitespace-nowrap">
              <span>{justApplied ? 'Aplicado!' : 'Aplicar'}</span>
            </span>
          </span>
        </span>
      )}
    </button>
  );
};
