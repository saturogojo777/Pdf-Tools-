import type { ReactNode } from 'react';
import { BottomNav } from './BottomNav';

interface AppShellProps {
  children: ReactNode;
  showNav: boolean;
  /** Tool/reader screens own their scroll area so the outer page never moves. */
  lockScroll?: boolean;
}

/**
 * Phone-first shell. On a wide desktop preview it stays a 430px column so the
 * mobile layout can be inspected and screenshotted exactly as shipped.
 */
export function AppShell({ children, showNav, lockScroll = false }: AppShellProps) {
  return (
    <div className="relative flex min-h-[100dvh] justify-center bg-canvas">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(120%_70%_at_50%_-10%,rgba(99,102,241,0.13),transparent_62%)]"
      />
      <div
        className="relative flex h-[100dvh] w-full max-w-[430px] flex-col overflow-hidden bg-canvas sm:border-x sm:border-line/80"
        data-testid="app-shell"
      >
        <main
          id="app-scroll"
          className={`relative min-h-0 flex-1 overscroll-contain ${lockScroll ? 'overflow-hidden' : 'overflow-y-auto'}`}
          data-testid="app-scroll"
        >
          {children}
        </main>
        {showNav ? <BottomNav /> : null}
      </div>
    </div>
  );
}
