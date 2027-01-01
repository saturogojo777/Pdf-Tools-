import { motion } from 'framer-motion';
import { useState, type ReactNode } from 'react';
import { checkVariants, spring } from '@/lib/motion';
import { formatBytes, formatPercent } from '@/lib/format';
import type { ToolOutput } from '@/engine/types';
import { Button } from './Button';
import { Icon } from './Icon';
import { PageThumb } from './PageThumb';
import { Sheet } from './Sheet';

interface ResultSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  result: ToolOutput | null;
  beforeSize?: number;
  onSave: () => Promise<void>;
  onShare: () => Promise<void>;
  onPreview?: () => void;
  saveLabel?: string;
  previewLabel?: string;
  children?: ReactNode;
}

/**
 * The success moment: animated check, honest before→after numbers, real actions.
 * Every action reports its own state; nothing here is decorative.
 */
export function ResultSheet({
  open,
  onClose,
  title,
  subtitle,
  result,
  beforeSize,
  onSave,
  onShare,
  onPreview,
  saveLabel = 'Save file',
  previewLabel = 'Preview',
  children,
}: ResultSheetProps) {
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  const [saved, setSaved] = useState(false);

  const savedBytes = beforeSize && result ? beforeSize - result.size : 0;
  const savedPercent = beforeSize && beforeSize > 0 ? (savedBytes / beforeSize) * 100 : 0;
  // A 0.4 % saving rounds to "−0 %" — printing that in success green claims a win the file does
  // not have. Anything under half a percent is reported as a neutral "No real gain".
  const realGain = savedBytes > 0 && savedPercent >= 0.5;
  const savedLabel = realGain
    ? `−${formatPercent(savedPercent, savedPercent < 10 ? 1 : 0)}`
    : savedBytes > 0
      ? 'No real gain'
      : 'No change';

  const run = async (kind: 'save' | 'share', action: () => Promise<void>) => {
    setBusy(kind);
    try {
      await action();
      if (kind === 'save') setSaved(true);
    } catch {
      /* the action already reported itself to the user (toast); keep the sheet usable */
    } finally {
      setBusy(null);
    }
  };

  const resultActions = (
    <div className="space-y-2">
      <Button
        label={saved ? 'Saved to Files' : saveLabel}
        icon={saved ? 'check-circle' : 'download'}
        size="lg"
        fullWidth
        testId="result-save"
        loading={busy === 'save'}
        loadingLabel="Saving…"
        onClick={() => void run('save', onSave)}
      />
      <div className="grid grid-cols-2 gap-2">
        <Button
          label="Share"
          icon="share"
          variant="secondary"
          size="md"
          testId="result-share"
          loading={busy === 'share'}
          loadingLabel="Opening…"
          onClick={() => void run('share', onShare)}
        />
        <Button
          label={previewLabel}
          icon="eye"
          variant="secondary"
          size="md"
          testId="result-preview"
          disabled={!onPreview}
          onClick={onPreview}
        />
      </div>
      <Button label="Done" variant="ghost" size="sm" fullWidth testId="result-done" onClick={onClose} />
      <p className="flex items-center justify-center gap-1.5 pt-0.5 text-[11px] text-muted">
        <Icon name="cloud-off" size={12} />
        Never uploaded · processed on device
      </p>
    </div>
  );

  return (
    <Sheet open={open} onClose={onClose} label={title} testId="result-sheet" footer={resultActions}>
      <div className="px-5 pt-2">
        <div className="flex items-start gap-3.5">
          <motion.span
            variants={checkVariants}
            initial="initial"
            animate="animate"
            className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-success/30 bg-success-soft text-success"
          >
            <motion.span
              className="absolute inset-0 rounded-2xl border border-success/40"
              initial={{ scale: 0.9, opacity: 0.7 }}
              animate={{ scale: 1.18, opacity: 0 }}
              transition={{ duration: 0.7, ease: 'easeOut' }}
            />
            <Icon name="check" size={24} strokeWidth={2.6} />
          </motion.span>
          <div className="min-w-0 pt-0.5">
            <h2 className="text-[19px] font-semibold leading-6 tracking-[-0.02em] text-ink" data-testid="result-title">
              {title}
            </h2>
            <p className="mt-1 text-meta leading-[17px] text-muted">
              {subtitle ?? result?.notes[0] ?? 'Processed entirely on this device.'}
            </p>
          </div>
        </div>

        {result ? (
          <div className="mt-5 grid grid-cols-3 gap-2" data-testid="result-metrics">
            <Stat label="Output" value={formatBytes(result.size)} testId="result-size" />
            <Stat label="Pages" value={`${result.pageCount}`} testId="result-pages" />
            {beforeSize ? (
              <Stat
                label="Saved"
                value={savedLabel}
                tone={realGain ? 'success' : 'muted'}
                testId="result-saved"
              />
            ) : (
              <Stat label="Privacy" value="Offline" tone="accent" testId="result-privacy" />
            )}
          </div>
        ) : null}

        {beforeSize && result ? (
          <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-line bg-card px-3 py-2">
            <span className="tnum text-meta text-muted">{formatBytes(beforeSize)}</span>
            <span className="h-px flex-1 bg-line" aria-hidden="true" />
            <span className="text-meta text-muted" aria-hidden="true">
              →
            </span>
            <span className="h-px flex-1 bg-line" aria-hidden="true" />
            <span className={`tnum text-meta font-semibold ${realGain ? 'text-success' : 'text-ink'}`}>
              {formatBytes(result.size)}
            </span>
          </div>
        ) : null}

        <div className="mt-4 flex items-center gap-3 rounded-2xl border border-line bg-card p-2.5">
          {result ? (
            <div className="w-[64px] shrink-0">
              <PageThumb
                bytes={result.mimeType === 'application/pdf' ? result.bytes : null}
                pageIndex={0}
                targetWidth={72}
                rounded="rounded-lg"
                testId="result-thumb"
                label="Output preview"
              />
            </div>
          ) : null}
          <ul className="min-w-0 flex-1 space-y-1">
            {(result?.notes ?? []).slice(0, 3).map((note) => (
              <li key={note} className="flex items-start gap-1.5 text-meta leading-[16px] text-muted">
                <Icon name="check" size={12} className="mt-[2px] shrink-0 text-success" strokeWidth={2.6} />
                <span className="truncate">{note}</span>
              </li>
            ))}
          </ul>
        </div>

        {children}

      </div>
    </Sheet>
  );
}

function Stat({
  label,
  value,
  tone = 'default',
  testId,
}: {
  label: string;
  value: string;
  tone?: 'default' | 'success' | 'accent' | 'muted';
  testId: string;
}) {
  const tones: Record<string, string> = {
    default: 'text-ink',
    success: 'text-success',
    accent: 'text-accentink',
    muted: 'text-muted',
  };
  return (
    <div className="rounded-xl border border-line bg-surface px-2.5 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-muted">{label}</p>
      <motion.p
        key={value}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={spring.lift}
        data-testid={testId}
        className={`tnum mt-0.5 text-[15px] font-semibold leading-5 ${tones[tone]}`}
      >
        {value}
      </motion.p>
    </div>
  );
}
