import type { ReactNode } from 'react';
import { useCallback, useState } from 'react';
import type { ToolOutput } from '@/engine/types';
import { saveFile, shareFile } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { useLibrary } from '@/state/library';
import { describeError } from '@/engine/errors';
import { useRouter } from '@/state/router';
import { useToast } from '@/state/toast';
import type { PickedPdf } from '@/hooks/usePdfSelection';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { ProgressBar } from '@/components/ui/Controls';
import type { ToolErrorState } from '@/hooks/useToolRun';

export function Rejections({ items, onDismiss }: { items: { name: string; message: string }[]; onDismiss: () => void }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-2 space-y-1.5" role="alert" data-testid="selection-errors">
      {items.map((item) => (
        <div
          key={`${item.name}-${item.message}`}
          className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2"
        >
          <Icon name="warning" size={14} className="mt-[1px] shrink-0 text-danger" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11.5px] font-semibold text-ink">{item.name}</p>
            <p className="text-[11px] leading-[15px] text-muted">{item.message}</p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss file error"
            data-testid="selection-error-dismiss"
            className="flex h-12 w-12 -mr-2 shrink-0 items-center justify-center rounded-lg text-muted"
          >
            <Icon name="close" size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Approved error state: inline card, plain-language cause, details on demand. */
export function ErrorBanner({ error }: { error: ToolErrorState | null }) {
  const [showDetails, setShowDetails] = useState(false);
  if (!error) return null;
  return (
    <div className="overflow-hidden rounded-2xl border border-danger/30 bg-danger-soft" role="alert" data-testid="tool-error">
      <div className="flex items-start gap-2.5 p-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-danger/30 bg-danger/15 text-danger">
          <Icon name="warning" size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold leading-[18px] text-ink">{error.title}</p>
          <p className="mt-0.5 text-[11.5px] leading-[16px] text-muted">{error.message}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setShowDetails((open) => !open)}
        aria-expanded={showDetails}
        aria-label={showDetails ? 'Hide technical details' : 'Show technical details'}
        data-testid="tool-error-details"
        className="flex min-h-[48px] w-full items-center justify-between border-t border-danger/20 px-3 text-[11px] font-semibold text-muted transition-colors"
      >
        Technical details
        <Icon name="chevron-right" size={13} className={showDetails ? 'rotate-90 transition-transform' : 'transition-transform'} />
      </button>
      {showDetails ? (
        <p className="border-t border-danger/20 px-3 py-2 font-mono text-[10.5px] leading-[15px] text-muted" data-testid="tool-error-code">
          code: {error.code} · logged on this device only
        </p>
      ) : null}
    </div>
  );
}

/**
 * Approved processing state: a determinate ring bound to the engine's own
 * progress fraction, the engine's own status label, and a plain-language
 * reassurance line. No fake spinner, no invented percentage.
 */
export function RunningPanel({
  progress,
  label,
  testId = 'tool-progress',
}: {
  progress: number;
  label: string;
  testId?: string;
}) {
  const clamped = Math.min(1, Math.max(0, progress));
  const percent = Math.round(clamped * 100);
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="rounded-2xl border border-line bg-surface p-3.5" data-testid={testId}>
      <div className="flex items-center gap-3.5">
        <div className="relative h-[64px] w-[64px] shrink-0" data-testid={`${testId}-ring`}>
          <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90" aria-hidden="true">
            <circle cx="32" cy="32" r={radius} fill="none" stroke="rgb(var(--pf-line))" strokeWidth="5" />
            <circle
              cx="32"
              cy="32"
              r={radius}
              fill="none"
              stroke="#6366F1"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - clamped)}
            />
          </svg>
          <span className="tnum absolute inset-0 flex items-center justify-center text-[15px] font-semibold text-ink">
            {percent}%
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold leading-[18px] text-ink">{label || 'Processing locally'}</p>
          <p className="mt-1 flex items-center gap-1 text-[10.5px] text-muted">
            <Icon name="shield" size={11} className="text-success" />
            On this device · nothing uploaded
          </p>
          <div className="mt-2">
            <ProgressBar value={clamped} testId={`${testId}-bar`} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Shared footer: progress while running, otherwise the tool's primary action. */
export function ToolFooter({
  running,
  progress,
  label,
  children,
  hint,
}: {
  running: boolean;
  progress: number;
  label: string;
  children?: ReactNode;
  hint?: string;
}) {
  return (
    <div className="space-y-2">
      {/* The engine's status text already lives in RunningPanel; the pinned bar only mirrors the
          fraction, so the same sentence is never printed twice on one screen. */}
      {running ? (
        <ProgressBar value={progress} label={label || 'Working locally…'} showLabel={false} testId="footer-progress" />
      ) : null}
      {children}
      {hint ? <p className="text-center text-[10.5px] leading-[14px] text-muted">{hint}</p> : null}
    </div>
  );
}

export function FileSummary({ file, testId }: { file: PickedPdf; testId?: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2" data-testid={testId}>
      <Icon name="page" size={14} className="shrink-0 text-accent" />
      <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">{file.name}</span>
      <span className="tnum shrink-0 text-[10.5px] text-muted">
        {file.pageCount} pages · {formatBytes(file.size)}
      </span>
    </div>
  );
}

/** Save → local download / device Documents, then mirror into the in-app library. */
export function useResultActions() {
  const { add } = useLibrary();
  const { navigate } = useRouter();
  const toast = useToast();
  const [saving, setSaving] = useState(false);

  const rememberInputs = useCallback(
    async (files: PickedPdf[]) => {
      for (const file of files) {
        try {
          await add({ name: file.name, bytes: file.bytes, pageCount: file.pageCount, kind: 'input' });
        } catch {
          /* library is best-effort; processing already succeeded */
        }
      }
    },
    [add],
  );

  const save = useCallback(
    async (output: ToolOutput) => {
      setSaving(true);
      try {
        const outcome = await saveFile({ name: output.fileName, bytes: output.bytes, mimeType: output.mimeType });
        if (output.mimeType === 'application/pdf') {
          await add({
            name: output.fileName,
            bytes: output.bytes,
            pageCount: output.pageCount,
            kind: 'output',
            mimeType: output.mimeType,
          });
        }
        toast.push({
          title:
            outcome === 'saved' ? 'Saved to device' : outcome === 'shared' ? 'Choose where to save' : 'Download started',
          message:
            outcome === 'shared'
              ? `${output.fileName} · pick Files, Drive or any app`
              : `${output.fileName} · ${formatBytes(output.size)}`,
          tone: 'success',
        });
      } catch (error) {
        // A full disk has its own copy and its own fix ("delete a PDF"); anything else keeps the
        // generic storage hint. Never rethrow into a `void onSave()` handler.
        const described = describeError(error);
        toast.push({
          title: described.code === 'STORAGE_FULL' ? described.title : 'Could not save the file',
          message: described.code === 'STORAGE_FULL' ? described.message : 'Check available storage and try again.',
          tone: 'error',
        });
      } finally {
        setSaving(false);
      }
    },
    [add, toast],
  );

  const share = useCallback(
    async (output: ToolOutput) => {
      const shared = await shareFile({ name: output.fileName, bytes: output.bytes, mimeType: output.mimeType });
      if (!shared) {
        await save(output);
        toast.push({
          title: 'Sharing not available here',
          message: 'The file was saved locally instead.',
          tone: 'info',
        });
      }
    },
    [save, toast],
  );

  const preview = useCallback(
    async (output: ToolOutput) => {
      if (output.mimeType !== 'application/pdf') {
        toast.push({ title: 'Preview unavailable', message: 'Save the archive to inspect the exported images.', tone: 'info' });
        return;
      }
      try {
        const meta = await add({
          name: output.fileName,
          bytes: output.bytes,
          pageCount: output.pageCount,
          kind: 'output',
        });
        navigate(`/reader?id=${meta.id}`);
      } catch (error) {
        const described = describeError(error);
        toast.push({ title: described.title, message: described.message, tone: 'error' });
      }
    },
    [add, navigate, toast],
  );

  return { save, share, preview, rememberInputs, saving };
}

/** Small empty-state secondary action used by every tool. */
export function SampleButton({
  onClick,
  loading,
  label = 'Load sample PDF',
  testId,
}: {
  onClick: () => void;
  loading: boolean;
  label?: string;
  testId: string;
}) {
  return (
    <Button
      label={loading ? 'Creating sample…' : label}
      icon="sparkles"
      variant="secondary"
      size="md"
      fullWidth
      loading={loading}
      loadingLabel="Creating sample…"
      testId={testId}
      onClick={onClick}
    />
  );
}
