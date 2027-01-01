import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { spring } from '@/lib/motion';
import { Icon, type IconName } from './Icon';

/* ---------------------------------------------------------------- Segmented */

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  badge?: string;
}

interface SegmentedProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  testId: string;
  ariaLabel: string;
  compact?: boolean;
}

export function Segmented<T extends string>({ options, value, onChange, testId, ariaLabel, compact }: SegmentedProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex w-full gap-1 rounded-2xl border border-line bg-surface p-1 ${compact ? '' : 'min-h-[46px]'}`}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={`${ariaLabel}: ${option.label}`}
            data-testid={`${testId}-${option.value}`}
            onClick={() => onChange(option.value)}
            className={`relative flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-[13px] font-semibold transition-colors ${
              active ? 'text-white' : 'text-muted'
            }`}
          >
            {active ? (
              <motion.span
                layoutId={`${testId}-active`}
                transition={spring.layout}
                className="absolute inset-0 rounded-xl bg-accent shadow-accent"
              />
            ) : null}
            <span className="relative z-10 flex items-center gap-1.5">
              {option.icon ? <Icon name={option.icon} size={15} /> : null}
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------- Toggle */

interface ToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  testId: string;
}

export function Toggle({ checked, onChange, label, description, testId }: ToggleProps) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <p className="text-[14px] font-medium leading-5 text-ink">{label}</p>
        {description ? <p className="mt-0.5 text-meta text-muted">{description}</p> : null}
      </div>
      {/* The 30px track sits inside a 48px hit area so the switch stays thumb-sized but tappable. */}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        data-testid={testId}
        onClick={() => onChange(!checked)}
        className="relative flex h-12 w-[56px] shrink-0 items-center"
      >
        <span
          aria-hidden="true"
          className={`absolute inset-x-0 top-1/2 h-[30px] -translate-y-1/2 rounded-full border transition-colors ${
            checked ? 'border-accent/60 bg-accent' : 'border-line bg-surface'
          }`}
        />
        <motion.span
          layout
          transition={spring.lift}
          className={`relative h-[22px] w-[22px] rounded-full shadow-sm ${
            checked ? 'ml-[26px] bg-white' : 'ml-[4px] bg-muted/80'
          }`}
        />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ Stepper */

interface StepperProps {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  label: string;
  testId: string;
  suffix?: string;
}

export function Stepper({ value, min, max, onChange, label, testId, suffix }: StepperProps) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[13px] font-medium text-muted">{label}</span>
      <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          data-testid={`${testId}-decrease`}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
          className="flex h-12 w-12 items-center justify-center rounded-lg text-ink transition-colors disabled:text-muted/40"
        >
          <Icon name="close" size={14} className="rotate-45" />
        </button>
        <span className="tnum min-w-[52px] text-center text-[14px] font-semibold text-ink" aria-label={`${label}: ${value}`}>
          {value}
          {suffix ? <span className="ml-1 text-meta font-normal text-muted">{suffix}</span> : null}
        </span>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          data-testid={`${testId}-increase`}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
          className="flex h-12 w-12 items-center justify-center rounded-lg text-ink transition-colors disabled:text-muted/40"
        >
          <Icon name="plus" size={14} />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- Slider */

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  display: string;
  testId: string;
}

export function Slider({ label, value, min, max, step = 1, onChange, display, testId }: SliderProps) {
  return (
    <label className="block">
      <span className="mb-2 flex items-center justify-between">
        <span className="text-[13px] font-medium text-muted">{label}</span>
        <span className="tnum text-[13px] font-semibold text-ink">{display}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        data-testid={testId}
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-6 w-full"
      />
    </label>
  );
}

/* ---------------------------------------------------------------- Progress */

interface ProgressProps {
  value: number;
  label?: string;
  testId?: string;
  tone?: 'accent' | 'success';
  /** Hides the "label … 42 %" row when another panel already shows the same status text. */
  showLabel?: boolean;
}

/** Real determinate progress with an accessible value. */
export function ProgressBar({ value, label, testId = 'progress-bar', tone = 'accent', showLabel = true }: ProgressProps) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="w-full">
      {label && showLabel ? (
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <span className="truncate text-meta text-muted">{label}</span>
          <span className="tnum text-meta font-semibold text-ink">{percent}%</span>
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={label ?? 'Progress'}
        data-testid={testId}
        className="h-1.5 w-full overflow-hidden rounded-full bg-line/70"
      >
        <motion.div
          className={`h-full rounded-full ${tone === 'success' ? 'bg-success' : 'bg-gradient-to-r from-accent to-[#818CF8]'}`}
          animate={{ width: `${percent}%` }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
        />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Skeleton */

export function Skeleton({ className = '', testId }: { className?: string; testId?: string }) {
  return <div aria-hidden="true" data-testid={testId} className={`shimmer rounded-lg bg-line/60 ${className}`} />;
}

/* ------------------------------------------------------------------- Field */

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: 'text' | 'password';
  testId: string;
  hint?: string;
  error?: string;
  autoComplete?: string;
  minLength?: number;
  trailing?: ReactNode;
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
  testId,
  hint,
  error,
  autoComplete,
  minLength,
  trailing,
}: FieldProps) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-baseline justify-between">
        <span className="text-[13px] font-medium text-ink">{label}</span>
        {hint ? <span className="text-[11px] text-muted">{hint}</span> : null}
      </span>
      <span
        className={`flex min-h-[48px] items-center gap-2 rounded-xl border bg-surface px-3 transition-colors focus-within:border-accent ${
          error ? 'border-danger/60' : 'border-line'
        }`}
      >
        <input
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-label={label}
          aria-invalid={Boolean(error)}
          autoComplete={autoComplete}
          minLength={minLength}
          data-testid={testId}
          className="h-12 w-full min-w-0 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted/70"
        />
        {trailing}
      </span>
      {error ? (
        <span className="mt-1 block text-[11px] font-medium text-danger" data-testid={`${testId}-error`}>
          {error}
        </span>
      ) : null}
    </label>
  );
}

/* -------------------------------------------------------------------- Badge */

export function Badge({
  children,
  tone = 'neutral',
  testId,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'accent' | 'success' | 'warn' | 'danger';
  testId?: string;
}) {
  const tones: Record<string, string> = {
    neutral: 'border-line bg-surface text-muted',
    accent: 'border-accent/30 bg-accent-soft text-accentink',
    success: 'border-success/30 bg-success-soft text-success',
    warn: 'border-warn/30 bg-warn-soft text-warn',
    danger: 'border-danger/30 bg-danger-soft text-danger',
  };
  return (
    <span
      data-testid={testId}
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-[3px] text-[10px] font-semibold uppercase tracking-[0.06em] ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

/* --------------------------------------------------------------- EmptyState */

interface EmptyStateProps {
  icon: IconName;
  title: string;
  description: string;
  action?: ReactNode;
  secondary?: ReactNode;
  testId?: string;
  compact?: boolean;
}

export function EmptyState({ icon, title, description, action, secondary, testId, compact }: EmptyStateProps) {
  return (
    <div
      data-testid={testId}
      className={`flex flex-col items-center rounded-3xl border border-line bg-surface px-5 text-center ${
        compact ? 'py-6' : 'py-9'
      }`}
    >
      <span className="relative mb-3.5 flex h-14 w-14 items-center justify-center rounded-2xl border border-accent/25 bg-accent-soft text-accent">
        <span className="absolute -inset-2 rounded-3xl bg-accent/5" aria-hidden="true" />
        <Icon name={icon} size={24} className="relative" />
      </span>
      <p className="text-title text-ink">{title}</p>
      <p className="mt-1 max-w-[280px] text-meta leading-[17px] text-muted">{description}</p>
      {action ? <div className="mt-4 w-full max-w-[260px]">{action}</div> : null}
      {secondary ? <div className="mt-2">{secondary}</div> : null}
    </div>
  );
}
