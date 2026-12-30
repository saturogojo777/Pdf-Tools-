import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Icon, type IconName } from './Icon';
import { spring } from '@/lib/motion';

export type StatusTone = 'success' | 'warn' | 'danger' | 'info';

interface StatusStripProps {
  tone: StatusTone;
  title: string;
  detail?: string;
  icon?: IconName;
  action?: { label: string; onClick: () => void; testId: string };
  onDismiss?: () => void;
  testId: string;
  children?: ReactNode;
}

const TONES: Record<StatusTone, { bar: string; icon: IconName; text: string; wrap: string }> = {
  success: { bar: 'bg-success', icon: 'check', text: 'text-success', wrap: 'border-success/30 bg-success-soft' },
  warn: { bar: 'bg-warn', icon: 'warning', text: 'text-warn', wrap: 'border-warn/30 bg-warn-soft' },
  danger: { bar: 'bg-danger', icon: 'warning', text: 'text-danger', wrap: 'border-danger/30 bg-danger-soft' },
  info: { bar: 'bg-accent', icon: 'info', text: 'text-accentink', wrap: 'border-accent/30 bg-accent-soft' },
};

/**
 * Approved status language: an inline strip with a 3px tone bar, an icon, a
 * message and at most one action. Tone is always doubled by an icon and words,
 * never carried by colour alone.
 */
export function StatusStrip({ tone, title, detail, icon, action, onDismiss, testId, children }: StatusStripProps) {
  const config = TONES[tone];
  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={spring.lift}
      role={tone === 'danger' ? 'alert' : 'status'}
      data-testid={testId}
      className={`relative overflow-hidden rounded-2xl border pl-3.5 pr-2 py-2.5 ${config.wrap}`}
    >
      <span className={`absolute inset-y-0 left-0 w-[3px] ${config.bar}`} aria-hidden="true" />
      <div className="flex items-start gap-2.5">
        <span className={`mt-[1px] shrink-0 ${config.text}`} aria-hidden="true">
          <Icon name={icon ?? config.icon} size={15} strokeWidth={2.2} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold leading-[17px] text-ink">{title}</p>
          {detail ? <p className="mt-0.5 text-[11px] leading-[15px] text-muted">{detail}</p> : null}
          {children}
        </div>
        {action ? (
          <button
            type="button"
            onClick={action.onClick}
            data-testid={action.testId}
            aria-label={action.label}
            className={`min-h-[48px] shrink-0 self-center rounded-lg px-2 text-[11.5px] font-semibold ${config.text}`}
          >
            {action.label}
          </button>
        ) : null}
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss message"
            data-testid={`${testId}-dismiss`}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:text-ink"
          >
            <Icon name="close" size={13} />
          </button>
        ) : null}
      </div>
    </motion.div>
  );
}
