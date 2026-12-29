import { useState } from 'react';
import type { ToolOutput } from '@/engine/types';
import { protectPdf, unlockPdf, verifyPassword, type ProtectPermissions } from '@/engine/security';
import { formatBytes, pluralize } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState, Field, Segmented, Toggle } from '@/components/ui/Controls';
import { Icon } from '@/components/ui/Icon';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, FileSummary, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

type Mode = 'protect' | 'unlock';

const strengthOf = (password: string): { label: string; pct: number; tone: string } => {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  if (score <= 1) return { label: 'Weak', pct: 25, tone: 'bg-danger' };
  if (score <= 3) return { label: 'Reasonable', pct: 60, tone: 'bg-warn' };
  return { label: 'Strong', pct: 100, tone: 'bg-success' };
};

export function ProtectTool() {
  const { back } = useRouter();
  const [mode, setMode] = useState<Mode>('protect');
  const selection = usePdfSelection({ allowEncrypted: mode === 'unlock' });
  const file = selection.primary;
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);

  const [userPassword, setUserPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [permissions, setPermissions] = useState<ProtectPermissions>({
    printing: true,
    copying: false,
    modifying: false,
    annotating: true,
  });
  const [unlockPassword, setUnlockPassword] = useState('');
  const [formError, setFormError] = useState<string | undefined>();
  const [verified, setVerified] = useState<boolean | null>(null);

  const running = tool.status === 'running';
  const strength = strengthOf(userPassword);

  const switchMode = (next: Mode) => {
    setMode(next);
    selection.clear();
    setFormError(undefined);
    setVerified(null);
    setUnlockPassword('');
    tool.reset();
  };

  const runProtect = async () => {
    if (!file) return;
    if (userPassword.trim().length < 4) {
      setFormError('Use at least 4 characters.');
      return;
    }
    if (userPassword !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }
    setFormError(undefined);
    const output = await tool.run((report) =>
      protectPdf(file.bytes, {
        userPassword,
        ownerPassword: ownerPassword || undefined,
        permissions,
        onProgress: report,
        fileName: `${file.name.replace(/\.pdf$/i, '')}-protected.pdf`,
      }),
    );
    if (output) setSheetOpen(true);
  };

  const checkPassword = async () => {
    if (!file) return;
    setVerified(null);
    try {
      const ok = await verifyPassword(file.bytes, unlockPassword);
      setVerified(ok);
      setFormError(ok ? undefined : 'That password does not open this file.');
    } catch {
      setVerified(false);
      setFormError('This file could not be read.');
    }
  };

  const runUnlock = async () => {
    if (!file) return;
    const output = await tool.run((report) =>
      unlockPdf(file.bytes, {
        password: unlockPassword,
        onProgress: report,
        fileName: `${file.name.replace(/\.pdf$/i, '')}-unlocked.pdf`,
      }),
    );
    if (output) setSheetOpen(true);
    setVerified(output ? true : false);
  };

  return (
    <ToolScreen
      title="Protect / Unlock"
      subtitle={mode === 'protect' ? 'AES-256 on device' : 'Remove a known password'}
      onBack={back}
      testId="protect-tool"
      footer={
        file ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint={mode === 'protect' ? 'There is no password recovery — store it safely' : 'You need the current password to unlock'}
          >
            {mode === 'protect' ? (
              <Button
                label="Protect PDF"
                icon="lock"
                size="lg"
                fullWidth
                disabled={running || userPassword.length === 0}
                loading={running}
                loadingLabel={tool.label || 'Encrypting…'}
                testId="protect-run"
                onClick={() => void runProtect()}
              />
            ) : (
              <Button
                label="Unlock PDF"
                icon="unlock"
                size="lg"
                fullWidth
                disabled={running || unlockPassword.length === 0 || !file.encrypted}
                loading={running}
                loadingLabel={tool.label || 'Decrypting…'}
                testId="unlock-run"
                onClick={() => void runUnlock()}
              />
            )}
          </ToolFooter>
        ) : null
      }
    >
      <div className="mb-3">
        <Segmented<Mode>
          options={[
            { value: 'protect', label: 'Protect', icon: 'lock' },
            { value: 'unlock', label: 'Unlock', icon: 'unlock' },
          ]}
          value={mode}
          onChange={switchMode}
          testId="protect-mode"
          ariaLabel="Protection mode"
        />
      </div>

      {selection.rejections.length > 0 ? (
        <div className="mb-3">
          <Rejections items={selection.rejections} onDismiss={() => selection.setRejections([])} />
        </div>
      ) : null}
      {tool.error ? (
        <div className="mb-3">
          <ErrorBanner error={tool.error} />
        </div>
      ) : null}

      {!file ? (
        <div className="space-y-3">
          <PdfPicker
            onFiles={selection.addFiles}
            testId="protect-picker"
            title={mode === 'protect' ? 'Choose a PDF to protect' : 'Choose a locked PDF'}
            hint={mode === 'protect' ? 'AES-256 encryption runs here' : 'Already-encrypted PDFs are accepted'}
          />
          {mode === 'protect' ? (
            <SampleButton onClick={() => void selection.addSample('invoice')} loading={selection.sampleLoading} testId="protect-sample" />
          ) : null}
          <EmptyState
            icon={mode === 'protect' ? 'lock' : 'unlock'}
            title={mode === 'protect' ? 'Password protection, offline' : 'Remove a known password'}
            description={
              mode === 'protect'
                ? 'Add a password that opens the file, and optionally restrict printing or copying. Encryption never leaves the device.'
                : 'If you know the current password, PageForge rebuilds the PDF without encryption. Wrong passwords fail safely.'
            }
            compact
            testId="protect-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="protect-file" />
          {file.encrypted ? (
            <div className="flex items-center gap-2 rounded-xl border border-warn/30 bg-warn-soft px-3 py-2" data-testid="protect-locked-badge">
              <Icon name="lock" size={13} className="text-warn" />
              <p className="text-[11px] text-muted">This file is encrypted · {formatBytes(file.size)}</p>
            </div>
          ) : null}

          {mode === 'protect' ? (
            <div className="space-y-3.5 rounded-2xl border border-line bg-surface p-3">
              <Field
                label="Open password"
                value={userPassword}
                onChange={(value) => {
                  setUserPassword(value);
                  setFormError(undefined);
                }}
                placeholder="At least 4 characters"
                type={showPassword ? 'text' : 'password'}
                testId="protect-password"
                autoComplete="new-password"
                trailing={
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    data-testid="protect-password-toggle"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:text-ink"
                  >
                    <Icon name={showPassword ? 'eye-off' : 'eye'} size={15} />
                  </button>
                }
              />
              {userPassword.length > 0 ? (
                <div>
                  {/* Approved strength meter: four segments, plus a non-colour label. */}
                  <div className="flex gap-1.5" data-testid="protect-strength-meter" aria-hidden="true">
                    {[0, 1, 2, 3].map((segment) => (
                      <span
                        key={segment}
                        className={`h-1.5 flex-1 rounded-full transition-colors ${
                          strength.pct > segment * 25 ? strength.tone : 'bg-line/70'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="mt-1.5 flex items-center justify-between text-[10.5px] text-muted">
                    <span data-testid="protect-strength">
                      Strength: <span className="font-semibold text-ink">{strength.label}</span>
                    </span>
                    <span className="tnum">{userPassword.length} characters</span>
                  </p>
                </div>
              ) : null}
              <Field
                label="Confirm password"
                value={confirmPassword}
                onChange={(value) => {
                  setConfirmPassword(value);
                  setFormError(undefined);
                }}
                placeholder="Repeat the password"
                type={showPassword ? 'text' : 'password'}
                testId="protect-confirm"
                autoComplete="new-password"
                error={formError}
              />
              <Field
                label="Owner password"
                value={ownerPassword}
                onChange={setOwnerPassword}
                placeholder="Optional · full access"
                type="password"
                testId="protect-owner"
                hint="Optional"
                autoComplete="new-password"
              />
              <div className="border-t border-line pt-1">
                <p className="py-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted">Viewer permissions</p>
                <Toggle
                  label="Allow printing"
                  checked={permissions.printing}
                  onChange={(value) => setPermissions((current) => ({ ...current, printing: value }))}
                  testId="protect-perm-printing"
                />
                <Toggle
                  label="Allow copying text"
                  checked={permissions.copying}
                  onChange={(value) => setPermissions((current) => ({ ...current, copying: value }))}
                  testId="protect-perm-copying"
                />
                <Toggle
                  label="Allow annotations"
                  checked={permissions.annotating}
                  onChange={(value) => setPermissions((current) => ({ ...current, annotating: value }))}
                  testId="protect-perm-annotating"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-line bg-surface p-3">
              {file.encrypted ? (
                <>
                  <Field
                    label="Current password"
                    value={unlockPassword}
                    onChange={(value) => {
                      setUnlockPassword(value);
                      setVerified(null);
                      setFormError(undefined);
                    }}
                    placeholder="Password used to lock this PDF"
                    type="password"
                    testId="unlock-password"
                    autoComplete="off"
                    error={formError}
                    trailing={
                      <button
                        type="button"
                        onClick={() => void checkPassword()}
                        aria-label="Verify password"
                        data-testid="unlock-verify"
                        className="flex h-9 shrink-0 items-center rounded-lg px-2 text-[11px] font-semibold text-accentink"
                      >
                        Verify
                      </button>
                    }
                  />
                  {verified ? (
                    <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-success" data-testid="unlock-verified">
                      <Icon name="check-circle" size={13} />
                      Password verified — ready to decrypt
                    </p>
                  ) : null}
                  <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2">
                    <Icon name="info" size={13} className="mt-[2px] shrink-0 text-muted" />
                    <p className="text-[10.5px] leading-[15px] text-muted">
                      Unlocking rebuilds the pages without encryption. Interactive form fields are flattened, and the
                      page count is preserved.
                    </p>
                  </div>
                </>
              ) : (
                <div className="flex items-start gap-2 rounded-xl border border-success/30 bg-success-soft px-3 py-2.5" data-testid="unlock-not-needed">
                  <Icon name="check-circle" size={15} className="mt-[1px] shrink-0 text-success" />
                  <p className="text-[11.5px] leading-[16px] text-muted">
                    This PDF is already open — there is no password to remove. {pluralize(file.pageCount, 'page')} ·{' '}
                    {formatBytes(file.size)}
                  </p>
                </div>
              )}
            </div>
          )}

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

          <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2">
            <Icon name="shield" size={13} className="mt-[2px] shrink-0 text-muted" />
            <p className="text-[10.5px] leading-[15px] text-muted">
              Encryption uses AES-256 in the PDF standard. PageForge stores no password and cannot recover a lost one.
            </p>
          </div>
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={mode === 'protect' ? 'PDF protected' : 'PDF unlocked'}
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        onPreview={mode === 'unlock' && tool.result ? () => void actions.preview(tool.result as ToolOutput) : undefined}
        previewLabel="Open decrypted PDF"
        saveLabel={mode === 'protect' ? 'Save protected PDF' : 'Save unlocked PDF'}
      />
    </ToolScreen>
  );
}
