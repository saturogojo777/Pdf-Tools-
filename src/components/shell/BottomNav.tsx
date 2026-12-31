import { motion } from 'framer-motion';
import { spring } from '@/lib/motion';
import { useRouter } from '@/state/router';
import { Icon, type IconName } from '../ui/Icon';

interface Tab {
  path: string;
  label: string;
  icon: IconName;
  testId: string;
}

const TABS: Tab[] = [
  { path: '/', label: 'Home', icon: 'home', testId: 'nav-home' },
  { path: '/tools', label: 'Tools', icon: 'tools', testId: 'nav-tools' },
  { path: '/files', label: 'Files', icon: 'files', testId: 'nav-files' },
  { path: '/settings', label: 'Settings', icon: 'settings', testId: 'nav-settings' },
];

/** Thumb-zone navigation: four 44px+ targets, active pill, safe-area padding. */
export function BottomNav() {
  const { path, navigate } = useRouter();

  return (
    <nav
      aria-label="Primary navigation"
      data-testid="bottom-nav"
      className="shrink-0 border-t border-line/90 bg-surface/95 backdrop-blur-xl"
    >
      <div className="grid grid-cols-4 gap-0.5 px-2 pb-[max(env(safe-area-inset-bottom),6px)] pt-1.5">
        {TABS.map((tab) => {
          const active = tab.path === '/' ? path === '/' : path.startsWith(tab.path);
          return (
            <button
              key={tab.path}
              type="button"
              onClick={() => navigate(tab.path)}
              data-testid={tab.testId}
              aria-label={tab.label}
              aria-current={active ? 'page' : undefined}
              className="relative flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-xl py-1"
            >
              {active ? (
                <motion.span
                  layoutId="nav-active-pill"
                  transition={spring.layout}
                  className="absolute inset-x-1.5 inset-y-0.5 rounded-2xl bg-accent shadow-accent"
                  aria-hidden="true"
                />
              ) : null}
              <span className={`relative z-10 transition-colors ${active ? 'text-white' : 'text-muted'}`}>
                <Icon name={tab.icon} size={20} strokeWidth={active ? 2.1 : 1.8} />
              </span>
              {/* The button carries the accessible name; hiding the visible label keeps the
                  accessibility tree (and UiAutomator/Maestro) from seeing the same text twice. */}
              <span
                aria-hidden="true"
                className={`relative z-10 text-[10px] font-semibold leading-[12px] tracking-[0.01em] transition-colors ${
                  active ? 'text-white' : 'text-muted'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
