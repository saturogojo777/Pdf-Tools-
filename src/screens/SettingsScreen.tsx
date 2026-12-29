import { motion as fm } from 'framer-motion';
import { useState } from 'react';
import { formatBytes, pluralize } from '@/lib/format';
import { runSelfTest, type SelfTestReport, type SelfTestStep } from '@/lib/selfTest';
import { useLibrary } from '@/state/library';
import { useTheme, type MotionMode, type ThemeMode } from '@/state/theme';
import { useToast } from '@/state/toast';
import { Button } from '@/components/ui/Button';
import { Badge, Segmented } from '@/components/ui/Controls';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
const COMMIT_SHA = typeof __COMMIT_SHA__ !== 'undefined' ? __COMMIT_SHA__ : 'local';

export function SettingsScreen() {
  const { theme, motion: motionMode, setTheme, setMotion, reducedMotion } = useTheme();
  const { documents, totalBytes, clear } = useLibrary();
  const inputBytes = documents.filter((doc) => doc.kind === 'input').reduce((sum, doc) => sum + doc.size, 0);
  const outputBytes = documents.filter((doc) => doc.kind === 'output').reduce((sum, doc) => sum + doc.size, 0);
  const inputShare = totalBytes > 0 ? (inputBytes / totalBytes) * 100 : 0;
  const toast = useToast();
  const [confirmClear, setConfirmClear] = useState(false);
  const [test, setTest] = useState<SelfTestReport | null>(null);
  const [running, setRunning] = useState(false);
  const [liveSteps, setLiveSteps] = useState<SelfTestStep[]>([]);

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

  return (
    <div className="pb-8" data-testid="settings-screen">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-canvas/90 px-4 pb-3 pt-[max(env(safe-area-inset-top),16px)] backdrop-blur-xl">
        <h1 className="text-[27px] font-semibold tracking-[-0.028em] text-ink">Settings</h1>
        <p className="mt-0.5 text-meta text-muted">Appearance, storage, verification</p>
      </header>

      <div className="space-y-3 px-4 pt-3.5">
        <Section title="Appearance">
          <p className="mb-2 text-[12px] font-medium text-ink">Theme</p>
          <Segmented<ThemeMode>
            options={[
              { value: 'dark', label: 'Obsidian', icon: 'moon' },
              { value: 'light', label: 'Paper', icon: 'sun' },
            ]}
            value={theme}
            onChange={setTheme}
            testId="settings-theme"
            ariaLabel="Theme"
          />
          <div className="mt-4">
            <p className="mb-2 text-[12px] font-medium text-ink">Motion</p>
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
            <p className="mt-2 text-[11px] leading-[15px] text-muted">
              {reducedMotion
                ? 'Animations are minimised, including press springs and screen slides.'
                : 'Spring press feedback, staggered lists and 260ms screen transitions.'}
            </p>
          </div>
        </Section>

        <Section title="Storage">
          <div className="flex items-center justify-between">
            <div>
              <p className="tnum text-[15px] font-semibold text-ink">{formatBytes(totalBytes)}</p>
              <p className="text-meta text-muted">{pluralize(documents.length, 'file')} in private app storage</p>
            </div>
            <Badge tone={totalBytes > 0 ? 'accent' : 'neutral'} testId="settings-storage-badge">
              {totalBytes > 0 ? 'Local only' : 'Empty'}
            </Badge>
          </div>
          {totalBytes > 0 ? (
            <>
              <div
                className="mt-3 flex h-2 overflow-hidden rounded-full bg-line/70"
                role="img"
                aria-label={`${formatBytes(inputBytes)} of imported files, ${formatBytes(outputBytes)} created here`}
                data-testid="settings-storage-bar"
              >
                <span className="h-full bg-accent" style={{ width: `${inputShare}%` }} />
                <span className="h-full bg-success" style={{ width: `${100 - inputShare}%` }} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-muted">
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
                  Imported {formatBytes(inputBytes)}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                  Created here {formatBytes(outputBytes)}
                </span>
              </div>
            </>
          ) : null}
          <div className="mt-3">
            <Button
              label="Clear all files"
              icon="trash"
              variant="danger"
              size="md"
              fullWidth
              testId="settings-clear"
              disabled={documents.length === 0}
              onClick={() => setConfirmClear(true)}
            />
          </div>
          <p className="mt-2 text-[11px] leading-[15px] text-muted">
            Removing files here does not touch the original PDFs you imported from other apps.
          </p>
        </Section>

        <Section title="Verify on this device">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-ink">Offline self-test</p>
              <p className="mt-0.5 text-[11.5px] leading-[16px] text-muted">
                Runs merge, extract, AES-256 protect, unlock, numbering, pdf.js render and metadata reads on generated
                files. Nothing leaves the device.
              </p>
            </div>
            <Icon name="shield" size={18} className="mt-0.5 shrink-0 text-success" />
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
        </Section>

        <Section title="Privacy">
          <ul className="space-y-2">
            {[
              ['cloud-off', 'No uploads', 'Files are parsed and rewritten entirely on this device.'],
              ['shield', 'No accounts or analytics', 'There is no login, no telemetry and no tracking SDK.'],
              ['lock', 'Private storage', 'Imports and outputs live in the app’s private storage.'],
              ['info', 'No network needed', 'Every tool works in airplane mode; processing needs no connection.'],
            ].map(([icon, title, body]) => (
              <li key={title} className="flex items-start gap-2.5">
                <Icon name={icon as 'cloud-off'} size={14} className="mt-[2px] shrink-0 text-success" />
                <span>
                  <span className="block text-[12px] font-semibold text-ink">{title}</span>
                  <span className="mt-0.5 block text-[11px] leading-[15px] text-muted">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="About">
          <div className="space-y-2 text-[11.5px] leading-[17px] text-muted">
            <div className="flex items-center justify-between">
              <span>PageForge</span>
              <span className="tnum text-ink" data-testid="settings-version">
                v{APP_VERSION} · {COMMIT_SHA}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Engine</span>
              <span className="text-ink">pdf-lib 2.11 · pdf.js 4.10</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Archive</span>
              <span className="text-ink">JSZip 3.10</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Shell</span>
              <span className="text-ink">Capacitor 7 · React 19</span>
            </div>
            <p className="border-t border-line pt-2 text-[10.5px] leading-[15px]">
              Open-source licences: pdf-lib (MIT), pdf.js (Apache-2.0), JSZip (MIT, used under the MIT option),
              Inter (OFL-1.1), Capacitor and React (MIT). No GPL components are bundled.
            </p>
            <p className="text-[10.5px] leading-[15px]">
              Android builds are produced by GitHub Actions. See the README for APK downloads, wireless ADB and
              Maestro smoke tests.
            </p>
          </div>
        </Section>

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
            <Button label="Cancel" variant="ghost" size="md" fullWidth testId="settings-clear-cancel" onClick={() => setConfirmClear(false)} />
          </div>
        </div>
      </Sheet>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-3.5" aria-label={title}>
      <h2 className="mb-3 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted">{title}</h2>
      {children}
    </section>
  );
}
