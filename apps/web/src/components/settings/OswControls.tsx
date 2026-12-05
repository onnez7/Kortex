import React from 'react';
import { Moon, RotateCcw, Sun } from 'lucide-react';

export function OswSegmented<T extends string>({
  value,
  options,
  onChange,
  compact = false,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
  compact?: boolean;
}) {
  return (
    <div
      className="inline-flex items-center p-1 rounded-full gap-0.5 flex-wrap"
      style={{ background: 'var(--osw-inset)', border: '1px solid var(--osw-hairline-soft)' }}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`${
              compact ? 'px-3 py-1 text-[11.5px]' : 'px-3.5 py-1.5 text-[12px]'
            } rounded-full transition-all cursor-pointer whitespace-nowrap`}
            style={{
              background: active ? '#151515' : 'transparent',
              color: active ? '#ffffff' : 'var(--osw-fg-muted)',
              fontWeight: active ? 600 : 500,
              boxShadow: active ? '0 1px 3px rgba(0,0,0,0.35)' : undefined,
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export const OswSlider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, suffix = '', onChange }) => {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(1, max - min)) * 100));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[12.5px]">
        <span className="font-medium">{label}</span>
        <span className="font-semibold tabular-nums" style={{ color: 'var(--osw-fg-muted)' }}>
          {value}
          {suffix}
        </span>
      </div>
      <div
        className="relative h-9 rounded-[12px] overflow-hidden flex items-center px-3"
        style={{ background: 'var(--osw-inset)', border: '1px solid var(--osw-hairline)' }}
      >
        <div
          className="absolute inset-y-0 left-0 pointer-events-none transition-all duration-75"
          style={{ width: `${pct}%`, background: 'var(--osw-inset-hover)' }}
        />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="relative z-10 w-full accent-[var(--osw-accent)] cursor-pointer opacity-85"
        />
      </div>
    </div>
  );
};

export const OswToggleRow: React.FC<{
  title: string;
  desc?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ title, desc, checked, onChange }) => (
  <div
    className="p-3.5 rounded-[14px] flex items-center justify-between gap-3"
    style={{ background: 'var(--osw-panel)' }}
  >
    <div className="min-w-0">
      <div className="font-medium text-[12.5px]">{title}</div>
      {desc && (
        <div className="text-[11px] mt-0.5" style={{ color: 'var(--osw-fg-muted)' }}>
          {desc}
        </div>
      )}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={title}
      onClick={() => onChange(!checked)}
      className={`osw-sq-switch ${checked ? 'is-on' : ''}`}
    />
  </div>
);

export const OswColorField: React.FC<{
  label: string;
  value: string;
  fallback?: string;
  onChange: (hex: string) => void;
  onReset?: () => void;
}> = ({ label, value, fallback = '#89b4fa', onChange, onReset }) => {
  const effective = value && value.startsWith('#') ? value.slice(0, 7) : fallback;
  return (
    <div
      className="p-3 rounded-[14px] flex items-center justify-between gap-2.5"
      style={{ background: 'var(--osw-panel)' }}
    >
      <span className="font-medium text-[12px] truncate">{label}</span>
      <div className="flex items-center gap-2 shrink-0">
        <span className="font-mono text-[11px] opacity-70">{effective.toUpperCase()}</span>
        <input
          type="color"
          value={effective}
          onChange={(e) => onChange(e.target.value)}
          className="w-7 h-7 rounded-full border-0 bg-transparent cursor-pointer"
        />
        {onReset && value && (
          <button
            type="button"
            onClick={onReset}
            className="w-6 h-6 rounded-full flex items-center justify-center opacity-65 hover:opacity-100 cursor-pointer"
            style={{ background: 'var(--osw-inset)' }}
            title="Restaurar cor padrão"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
  );
};

export const OswPreviewCard: React.FC<{
  title?: string;
  previewDark: boolean;
  onToggleDark: () => void;
  onReset?: () => void;
  extraRight?: React.ReactNode;
  background: string;
  foreground: string;
  children: React.ReactNode;
}> = ({
  title = 'Visualização',
  previewDark,
  onToggleDark,
  onReset,
  extraRight,
  background,
  foreground,
  children,
}) => (
  <div
    className="rounded-[18px] overflow-hidden"
    style={{ background: 'var(--osw-surface)', border: '1px solid var(--osw-hairline)' }}
  >
    <div
      className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
      style={{ borderBottom: '1px solid var(--osw-hairline)' }}
    >
      <span className="font-semibold text-[12.5px]">{title}</span>
      <div className="flex flex-wrap items-center gap-2">
        {extraRight}
        <button
          type="button"
          onClick={onToggleDark}
          className="w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
          style={{ background: 'var(--osw-inset)', border: '1px solid var(--osw-hairline)' }}
          title="Alternar modo claro/escuro na pré-visualização"
        >
          {previewDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
        </button>
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="px-3 h-8 rounded-lg text-[11.5px] font-medium cursor-pointer"
            style={{ background: 'var(--osw-inset)', border: '1px solid var(--osw-hairline)' }}
          >
            Redefinir
          </button>
        )}
      </div>
    </div>
    <div
      className="p-6 flex items-center justify-center transition-colors min-h-[164px]"
      style={{ background, color: foreground }}
    >
      {children}
    </div>
  </div>
);
