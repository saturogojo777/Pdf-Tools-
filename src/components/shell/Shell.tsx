import type { ReactNode } from 'react';
import { Icon } from '../ui/Icon';

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  actions?: ReactNode;
  testId?: string;
  eyebrow?: string;
}

export function ScreenHeader({ title, subtitle, onBack, actions, testId, eyebrow }: ScreenHeaderProps) {
  return (
    <header
      className="sticky top-0 z-30 border-b border-line/80 bg-canvas/88 px-3 pb-2.5 pt-[max(env(safe-area-inset-top),10px)] backdrop-blur-xl"
      data-testid={testId ?? 'screen-header'}
    >
      <div className="flex min-h-[48px] items-center gap-1.5">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Go back"
            data-testid="header-back"
            className="-ml-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-ink transition-colors"
          >
            <Icon name="chevron-left" size={22} strokeWidth={2} />
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          {eyebrow ? (
            <p className="text-[10px] font-semibold uppercase tracking-[0.09em] text-muted">{eyebrow}</p>
          ) : null}
          {/*
            Two lines instead of one truncated line: a long file name next to five header actions
            used to read "p…" on a 390 px phone, which tells the user nothing at all.
          */}
          <h1 className="break-words text-[17px] font-semibold leading-[21px] tracking-[-0.015em] text-ink line-clamp-2">
            {title}
          </h1>
          {subtitle ? <p className="mt-0.5 truncate text-meta leading-4 text-muted">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-0.5">{actions}</div> : null}
      </div>
    </header>
  );
}

interface ToolScreenProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
  children: ReactNode;
  footer?: ReactNode;
  actions?: ReactNode;
  testId: string;
  eyebrow?: string;
}

/**
 * Standard tool page: sticky header, scrolling body, sticky action bar. The bar
 * pins to the bottom of the scrollport once the content is tall enough, keeping
 * the primary CTA in the thumb zone on phones.
 */
export function ToolScreen({ title, subtitle, onBack, children, footer, actions, testId, eyebrow }: ToolScreenProps) {
  return (
    <div className="flex min-h-full flex-col" data-testid={testId}>
      <ScreenHeader title={title} subtitle={subtitle} onBack={onBack} actions={actions} eyebrow={eyebrow} />
      <div className="flex-1 px-4 pb-5 pt-3.5">{children}</div>
      {footer ? (
        <div className="sticky bottom-0 z-30 border-t border-line/80 bg-canvas px-4 pb-[calc(env(safe-area-inset-bottom,0px)+14px)] pt-2.5">
          {footer}
        </div>
      ) : null}
    </div>
  );
}

export function SectionHeader({
  title,
  action,
  testId,
}: {
  title: string;
  action?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="mb-2.5 flex items-center justify-between px-0.5" data-testid={testId}>
      <h2 className="text-[11px] font-semibold uppercase tracking-[0.09em] text-muted">{title}</h2>
      {action}
    </div>
  );
}
