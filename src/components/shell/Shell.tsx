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
      <div className="flex min-h-[44px] items-center gap-1.5">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Go back"
            data-testid="header-back"
            className="-ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink transition-colors hover:bg-card"
          >
            <Icon name="chevron-left" size={22} strokeWidth={2} />
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          {eyebrow ? (
            <p className="text-[10px] font-semibold uppercase tracking-[0.09em] text-muted">{eyebrow}</p>
          ) : null}
          <h1 className="truncate text-[17px] font-semibold leading-[22px] tracking-[-0.015em] text-ink">{title}</h1>
          {subtitle ? <p className="truncate text-meta leading-4 text-muted">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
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
 * Standard tool page: scrolling content with a viewport-anchored action bar, so the
 * primary CTA sits in the thumb zone on every device regardless of content length.
 * The bar is `fixed` inside the 430px phone column and padded for safe areas.
 */
export function ToolScreen({ title, subtitle, onBack, children, footer, actions, testId, eyebrow }: ToolScreenProps) {
  return (
    <>
      <div className="min-h-full" data-testid={testId}>
        <ScreenHeader title={title} subtitle={subtitle} onBack={onBack} actions={actions} eyebrow={eyebrow} />
        <div className={`px-4 pt-3.5 ${footer ? 'pb-[calc(env(safe-area-inset-bottom,0px)+116px)]' : 'pb-5'}`}>
          {children}
        </div>
      </div>
      {footer ? (
        <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-line/80 bg-canvas px-4 pb-[calc(env(safe-area-inset-bottom,0px)+10px)] pt-2.5">
          {footer}
        </div>
      ) : null}
    </>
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
