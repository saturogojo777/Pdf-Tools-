import { motion as fm } from 'framer-motion';
import { useState } from 'react';
import { formatBytes, pluralize } from '@/lib/format';
import { runSelfTest, type SelfTestReport, type SelfTestStep } from '@/lib/selfTest';
import { useLibrary } from '@/state/library';
import { useTheme, type MotionMode, type ThemeMode } from '@/state/theme';
import { useToast } from '@/state/toast';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Controls';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
const COMMIT_SHA = typeof __COMMIT_SHA__ !== 'undefined' ? __COMMIT_SHA__ : 'local';
const STORAGE_CAP = 200 * 1024 * 1024;

/** Real device quota when Android reports it, otherwise the app's own budget. */
const storageLimit = (quota: number | null) => (quota && quota > 0 ? quota : STORAGE_CAP);

const THEME_META: Record<ThemeMode, { label: string; caption: string }> = {
  dark: { label: 'Obsidian', caption: 'Dark, low glare' },
  light: { label: 'Paper', caption: 'Bright, high contrast' },
};

const PRIVACY: { icon: IconName; title: string; body: string; tint: string }[] = [
  { icon: 'cloud-off', title: 'No uploads', body: 'Everything local', tint: 'text-success' },
  { icon: 'shield', title: 'No tracking', body: 'No analytics SDK', tint: 'text-accentink' },
  { icon: 'lock', title: 'Private storage', body: 'App sandbox only', tint: 'text-muted' },
  { icon: 'clock', title: 'Works offline', body: 'Airplane-mode ready', tint: 'text-warning' },
];

/**
 * Settings — approved option L: an expressive card dashboard. Appearance leads with
 * real theme previews, storage and verification share one visual language, privacy is a
 * 2×2 grid, and About stays one tap away instead of an endless scroll.
 */
export function SettingsScreen() {
  const { theme, motion: motionMode, setTheme, setMotion, reducedMotion } = useTheme();
  const { documents, totalBytes, clear, storage } = useLibrary();
  const inputBytes = documents.filter((doc) => doc.kind === 'input').reduce((sum, doc) => sum + doc.size, 0);
  const outputBytes = documents.filter((doc) => doc.kind === 'output').reduce((sum, doc) => sum + doc.size, 0);
  const toast = useToast();
  const [confirmClear, setConfirmClear] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [test, setTest] = useState<SelfTestReport | null>(null);
  const [running, setRunning] = useState(false);
  const [liveSteps, setLiveSteps] = useState<SelfTestStep[]>([]);

  const limit = storageLimit(storage.quota);
  const usagePercent = Math.min(100, (totalBytes / limit) * 100);

  const startTest = async () => {
    setRunning(true);
    setTest(null);
    setLiveSteps([]);
    try {
      const report = await runSelfTest((step) => setLiveSteps((current) => [...current, step]));
      setTest(report);
      toast.push({
        title: report.failed === 0 ? 'Self-test passed' : 'Self-test found issues',
        message: `${report.passed}/${report.steps.length} checks · ${report.totalMs} ms`,
        tone: report.failed === 0 ? 'success' : 'error',
      });
    } catch {
      toast.push({ title: 'Self-test could not run', tone: 'error' });
    } finally {
      setRunning(false);
    }
  };

  const status = running
    ? { tone: 'text-warning', title: 'Verifying…', detail: 'Running real engine jobs on this device' }
    : test
      ? test.failed === 0
        ? { tone: 'text-success', title: 'All checks passed', detail: `${test.passed}/${test.steps.length} · ${test.totalMs} ms` }
        : { tone: 'text-danger', title: 'Issues found', detail: `${test.failed} failed · ${test.totalMs} ms` }
      : { tone: 'text-success', title: 'Ready to verify', detail: 'Last run: never' };

  return (
    <div className="pb-8" data-testid="settings-screen">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-canvas/90 px-4 pb-2.5 pt-[max(env(safe-area-inset-top),16px)] backdrop-blur-xl">
        <h1 className="text-[27px] font-semibold tracking-[-0.028em] text-ink">Settings</h1>
        <p className="mt-0.5 text-[11.5px] text-muted">Appearance, storage, verification</p>
      </header>

      <div className="space-y-3 px-4 pt-3.5">
        <section className="rounded-3xl border border-line bg-surface p-3.5" aria-label="Appearance">
          <h2 className="mb-2.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted">Appearance</h2>
          <div className="grid grid-cols-2 gap-3">
            {(Object.keys(THEME_META) as ThemeMode[]).map((mode) => (
              <ThemeSwatch key={mode} mode={mode} selected={theme === mode} onSelect={() => setTheme(mode)} />
            ))}
          </div>
          <div className="mt-3.5">
            <Segmented<MotionMode>
              options={[
                { value: 'system', label: 'System' },
                { value: 'reduced', label: 'Reduced' },
                { value: 'full', label: 'Full' },
              ]}
              value={motionMode}
              onChange={setMotion}
              testId="settings-motion"
              ariaLabel="Motion preference"
            />
            <p className="mt-2 text-[11px] leading-[15px] text-muted" data-testid="settings-motion-note">
              {reducedMotion ? 'Animations are minimised across the app.' : 'Spring feedback, staggered lists, 260 ms screens.'}
            </p>
          </div>
        </section>

        <section className="rounded-3xl border border-line bg-surface p-3.5" aria-label="Storage">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[13px] font-semibold text-ink">Storage</h2>
            <p className="tnum text-[11px] text-muted" data-testid="settings-storage-quota">
              of {formatBytes(limit)} {storage.quota ? 'available' : 'budget'}
            </p>
          </div>
          <div
            className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-line/70"
            role="img"
            aria-label={`${Math.round(usagePercent)}% of the local storage ${storage.quota ? 'available on this device' : 'budget'} used`}
            data-testid="settings-storage-bar"
          >
            <fm.div
              className="h-full rounded-full bg-gradient-to-r from-accent to-[#818CF8]"
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(2, usagePercent)}%` }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
            />
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <div className="flex items-center gap-1.5 rounded-xl border border-accent/25 bg-accent-soft px-2.5 py-2">
              <Icon name="page" size={13} className="shrink-0 text-accentink" />
              <p className="tnum truncate text-[10.5px] font-semibold text-accentink">{formatBytes(inputBytes)} imported</p>
            </div>
            <div className="flex items-center gap-1.5 rounded-xl border border-success/25 bg-success-soft px-2.5 py-2">
              <Icon name="sparkles" size={13} className="shrink-0 text-success" />
              <p className="tnum truncate text-[10.5px] font-semibold text-success">{formatBytes(outputBytes)} created here</p>
            </div>
          </div>
          <p className="mt-2 text-[10.5px] text-muted">
            {pluralize(documents.length, 'file')} in private app storage · {formatBytes(totalBytes)}
          </p>
          {storage.mode === 'memory' ? (
            <p
              className="mt-2 rounded-xl border border-warn/30 bg-warn-soft px-2.5 py-2 text-[10.5px] font-medium leading-[15px] text-ink"
              data-testid="settings-storage-memory"
            >
              Session only: Android blocked on-device storage, so files vanish when PageForge closes. Free space or clear
              site data for the app, then reopen it.
            </p>
          ) : (
            <p className="mt-2 text-[10.5px] text-muted" data-testid="settings-storage-persist">
              {storage.persistent
                ? 'Android keeps these files permanently (persistent storage granted).'
                : 'Files stay in the app sandbox until you delete them or Android reclaims space.'}
            </p>
          )}
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            disabled={documents.length === 0}
            data-testid="settings-clear"
            aria-label="Clear all files from this device"
            className="mt-2 flex min-h-[48px] w-full items-center gap-2 border-t border-line pt-2 text-left text-[13px] font-semibold text-danger disabled:opacity-45"
          >
            <Icon name="trash" size={15} className="shrink-0" />
            Clear all files
            <Icon name="chevron-right" size={14} className="ml-auto shrink-0" />
          </button>
        </section>

        <section className="rounded-3xl border border-line bg-surface p-3.5" aria-label="Verify on this device">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full bg-current ${status.tone} ${running ? 'animate-pulse' : ''}`}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-ink" data-testid="settings-selftest-status">
                {status.title}
              </p>
              <p className="truncate text-[11px] text-muted">{status.detail}</p>
            </div>
            <Icon name="shield" size={16} className={`shrink-0 ${status.tone}`} />
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            {[
              { icon: 'merge', label: 'Merge' },
              { icon: 'lock', label: 'Protect' },
              { icon: 'image', label: 'Render' },
            ].map((group) => (
              <div
                key={group.label}
                className="flex flex-col items-center gap-1.5 rounded-2xl border border-line bg-card px-2 py-2.5"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accentink" aria-hidden="true">
                  <Icon name={group.icon as IconName} size={15} />
                </span>
                <span className="text-[10px] font-medium text-muted">{group.label}</span>
              </div>
            ))}
          </div>

          <div className="mt-3">
            <Button
              label={running ? 'Running checks…' : 'Run self-test'}
              icon="sparkles"
              size="md"
              fullWidth
              testId="settings-self-test"
              loading={running}
              loadingLabel="Running checks…"
              onClick={() => void startTest()}
            />
          </div>

          {(test ?? liveSteps.length > 0) ? (
            <div className="mt-3 space-y-1.5" data-testid="settings-self-test-results">
              {(test?.steps ?? liveSteps).map((step) => (
                <fm.div
                  key={step.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-center gap-2"
                >
                  <Icon
                    name={step.status === 'pass' ? 'check-circle' : 'warning'}
                    size={14}
                    className={step.status === 'pass' ? 'text-success' : 'text-danger'}
                  />
                  <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">{step.label}</span>
                  <span className="tnum text-[10.5px] text-muted/80">{step.ms} ms</span>
                </fm.div>
              ))}
              {test ? (
                <p className="pt-1 text-[11px] font-medium text-ink" data-testid="settings-self-test-summary">
                  {test.passed}/{test.steps.length} checks passed in {test.totalMs} ms
                </p>
              ) : null}
            </div>
          ) : null}
        </section>

        <section aria-label="Privacy" className="grid grid-cols-2 gap-3">
          {PRIVACY.map((item) => (
            <div key={item.title} className="rounded-2xl border border-line bg-surface p-3">
              <Icon name={item.icon} size={16} className={item.tint} />
              <p className="mt-2 text-[12.5px] font-semibold text-ink">{item.title}</p>
              <p className="mt-0.5 text-[10.5px] leading-[14px] text-muted">{item.body}</p>
            </div>
          ))}
        </section>

        <section className="rounded-3xl border border-line bg-surface" aria-label="About">
          <button
            type="button"
            onClick={() => setAboutOpen((open) => !open)}
            aria-expanded={aboutOpen}
            aria-label="About PageForge"
            data-testid="settings-about"
            className="flex min-h-[64px] w-full items-center gap-2.5 px-3.5 text-left"
          >
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-ink">About PageForge</p>
              <p className="tnum truncate text-[11px] text-muted" data-testid="settings-version">
                v{APP_VERSION} · {COMMIT_SHA}
              </p>
            </div>
            <Icon name="chevron-right" size={15} className={`shrink-0 text-muted transition-transform ${aboutOpen ? 'rotate-90' : ''}`} />
          </button>
          {aboutOpen ? (
            <div className="space-y-2 border-t border-line px-3.5 py-3 text-[11.5px] leading-[17px] text-muted" data-testid="settings-about-panel">
              {[
                ['Engine', 'pdf-lib 2.11 · pdf.js 4.10'],
                ['Archive', 'JSZip 3.10'],
                ['Shell', 'Capacitor 7 · React 19'],
                ['Licences', 'pdf-lib MIT · pdf.js Apache-2.0 · JSZip MIT · Inter OFL-1.1'],
              ].map(([label, value]) => (
                <div key={label} className="flex items-start justify-between gap-3">
                  <span className="shrink-0">{label}</span>
                  <span className="text-right text-ink">{value}</span>
                </div>
              ))}
              <p className="border-t border-line pt-2 text-[10.5px] leading-[15px]">
                No GPL components are bundled. Android builds are produced by GitHub Actions — see the README for APK
                downloads and the Maestro smoke test.
              </p>
            </div>
          ) : null}
        </section>

        <p className="pt-1 text-center text-[10px] text-muted/70">Built for private work. Nothing to sign up for.</p>
      </div>

      <Sheet open={confirmClear} onClose={() => setConfirmClear(false)} label="Clear all files" testId="settings-clear-sheet">
        <div className="px-5 pt-2">
          <p className="text-title text-ink">Clear {pluralize(documents.length, 'file')}?</p>
          <p className="mt-1 text-meta text-muted">
            This deletes {formatBytes(totalBytes)} of local PageForge data. Files saved elsewhere, like your Downloads
            folder, are not affected.
          </p>
          <div className="mt-4 space-y-2 pb-2">
            <Button
              label="Clear everything"
              icon="trash"
              variant="danger"
              size="lg"
              fullWidth
              testId="settings-clear-confirm"
              onClick={() => {
                void clear().then(() => {
                  setConfirmClear(false);
                  toast.push({ title: 'Local files cleared', tone: 'info' });
                });
              }}
            />
            <Button
              label="Cancel"
              variant="ghost"
              size="md"
              fullWidth
              testId="settings-clear-cancel"
              onClick={() => setConfirmClear(false)}
            />
          </div>
        </div>
      </Sheet>
    </div>
  );
}

/** A miniature of the app at 92px tall, so picking a theme is not a blind choice. */
function ThemeSwatch({
  mode,
  selected,
  onSelect,
}: {
  mode: ThemeMode;
  selected: boolean;
  onSelect: () => void;
}) {
  const meta = THEME_META[mode];
  const isDark = mode === 'dark';

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`${meta.label} theme — ${meta.caption}`}
      data-testid={`settings-theme-${mode}`}
      className={`rounded-2xl border p-1.5 text-left transition-colors ${
        selected ? 'border-accent ring-1 ring-accent' : 'border-line'
      }`}
    >
      <span
        className={`relative flex h-[92px] w-full items-end justify-center overflow-hidden rounded-xl border ${
          isDark ? 'border-line bg-[#0B0D12]' : 'border-[#DDE1EA] bg-[#F6F7FB]'
        }`}
        aria-hidden="true"
      >
        <span className={`absolute inset-x-2 top-2 h-1.5 rounded-full ${isDark ? 'bg-white/12' : 'bg-[#C9CFDB]'}`} />
        <span className={`mb-2 flex h-[58px] w-[42px] flex-col gap-1 rounded-[5px] p-1.5 ${isDark ? 'bg-white' : 'bg-white shadow-sm'}`}>
          <span className="h-1 w-4/5 rounded-full bg-[#B9C0CC]" />
          <span className="h-1 w-full rounded-full bg-[#DDE2EA]" />
          <span className="h-1 w-3/4 rounded-full bg-[#DDE2EA]" />
          <span className={`mt-auto h-2 w-full rounded-[2px] ${isDark ? 'bg-accent/70' : 'bg-accent/40'}`} />
        </span>
        {selected ? (
          <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white">
            <Icon name="check" size={12} strokeWidth={2.6} />
          </span>
        ) : null}
      </span>
      <span className="mt-1.5 flex items-baseline justify-between gap-1 px-0.5">
        <span className={`truncate text-[11px] font-semibold ${selected ? 'text-ink' : 'text-muted'}`}>{meta.label}</span>
      </span>
    </button>
  );
}
