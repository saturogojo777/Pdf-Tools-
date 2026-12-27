import type { ReactNode } from 'react';
import { useCallback, useState } from 'react';
import type { ToolOutput } from '@/engine/types';
import { saveFile, shareFile } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { useLibrary } from '@/state/library';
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
            className="flex h-8 w-8 -mr-1 items-center justify-center rounded-lg text-muted hover:text-ink"
          >
            <Icon name="close" size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function ErrorBanner({ error }: { error: ToolErrorState | null }) {
  if (!error) return null;
  return (
    <div className="rounded-2xl border border-danger/30 bg-danger-soft p-3" role="alert" data-testid="tool-error">
      <div className="flex items-start gap-2.5">
        <Icon name="warning" size={16} className="mt-[1px] shrink-0 text-danger" />
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-ink">{error.title}</p>
          <p className="mt-0.5 text-[11.5px] leading-[16px] text-muted">{error.message}</p>
        </div>
      </div>
    </div>
  );
}

export function RunningPanel({
  progress,
  label,
  testId = 'tool-progress',
}: {
  progress: number;
  label: string;
  testId?: string;
}) {
  return (
    <div className="rounded-2xl border border-line bg-card p-3" data-testid={testId}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-70" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
          </span>
          {label || 'Processing locally'}
        </span>
        <span className="flex items-center gap-1 text-[10.5px] text-muted">
          <Icon name="cloud-off" size={11} />
          on device
        </span>
      </div>
      <ProgressBar value={progress} label="Progress" testId={`${testId}-bar`} />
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
      {running ? <ProgressBar value={progress} label={label || 'Working locally…'} testId="footer-progress" /> : null}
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
      } catch {
        toast.push({ title: 'Could not save the file', message: 'Check available storage and try again.', tone: 'error' });
        throw new Error('save failed');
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
      const meta = await add({
        name: output.fileName,
        bytes: output.bytes,
        pageCount: output.pageCount,
        kind: 'output',
      });
      navigate(`/reader?id=${meta.id}`);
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
