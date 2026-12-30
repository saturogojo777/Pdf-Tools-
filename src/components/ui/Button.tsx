import { motion, type HTMLMotionProps } from 'framer-motion';
import type { ReactNode } from 'react';
import { spring } from '@/lib/motion';
import { Icon, type IconName } from './Icon';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-accent text-white shadow-accent hover:bg-accent-strong disabled:bg-accent/40 disabled:shadow-none',
  secondary:
    'bg-card text-ink border border-line shadow-card hover:border-accent/40 disabled:text-muted',
  ghost: 'bg-transparent text-muted hover:text-ink hover:bg-card/70 disabled:text-muted/50',
  danger: 'bg-danger/12 text-danger border border-danger/30 hover:bg-danger/20',
  success: 'bg-success/12 text-success border border-success/30 hover:bg-success/20',
};

const SIZES: Record<Size, string> = {
  // 48 px minimum hit area per the Android guidance; only `lg` is visibly taller.
  sm: 'h-12 px-3 text-[13px] rounded-xl gap-1.5',
  md: 'h-12 px-4 text-[14px] rounded-xl gap-2',
  lg: 'h-[52px] px-5 text-[15px] rounded-2xl gap-2.5',
};

export interface ButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  label: string;
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  loadingLabel?: string;
  fullWidth?: boolean;
  testId: string;
  children?: ReactNode;
}

/** 44px+ touch target with 0.97 press feedback; disables itself while a task runs. */
export function Button({
  label,
  variant = 'primary',
  size = 'md',
  icon,
  iconRight,
  loading = false,
  loadingLabel,
  fullWidth = false,
  testId,
  disabled,
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;
  return (
    <motion.button
      type="button"
      whileTap={isDisabled ? undefined : { scale: 0.97 }}
      transition={spring.press}
      data-testid={testId}
      aria-label={rest['aria-label'] ?? loading ? (loadingLabel ?? label) : label}
      aria-busy={loading || undefined}
      disabled={isDisabled}
      className={`relative inline-flex select-none items-center justify-center overflow-hidden font-semibold tracking-[-0.01em] transition-colors disabled:cursor-not-allowed ${
        VARIANTS[variant]
      } ${SIZES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {loading ? null : icon ? <Icon name={icon} size={size === 'sm' ? 16 : 18} /> : null}
      <span className="truncate">{loading ? (loadingLabel ?? 'Working…') : label}</span>
      {loading ? null : iconRight ? <Icon name={iconRight} size={size === 'sm' ? 16 : 18} /> : null}
      {children}
      {loading ? (
        <span className="absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-white/15">
          <motion.span
            className="block h-full w-1/3 bg-white/85"
            animate={{ x: ['-110%', '330%'] }}
            transition={{ repeat: Infinity, duration: 1.1, ease: 'easeInOut' }}
          />
        </span>
      ) : null}
    </motion.button>
  );
}
