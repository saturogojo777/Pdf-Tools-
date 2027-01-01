import type { ReactNode } from 'react';
import { shortName } from '@/lib/format';
import { Icon, type IconName } from './Icon';
import { PageThumb } from './PageThumb';
import { useStoredThumb } from '@/hooks/useStoredThumb';

interface FileRowProps {
  name: string;
  meta: string;
  bytes?: Uint8Array | null;
  /** Persisted page-1 preview; when present the row skips pdf.js entirely. */
  thumbUrl?: string | null;
  /** Library document id: lets the row use (and show) the saved preview without loading bytes. */
  docId?: string;
  /** Document size, so a replaced file does not reuse an old preview. */
  docSize?: number;
  icon?: IconName;
  badge?: ReactNode;
  actions?: ReactNode;
  handle?: ReactNode;
  onPress?: () => void;
  testId: string;
  compact?: boolean;
}

/** A document row with a real first-page thumbnail (or a fallback glyph). */
export function FileRow({
  name,
  meta,
  bytes,
  thumbUrl,
  docId,
  docSize,
  icon = 'page',
  badge,
  actions,
  handle,
  onPress,
  testId,
  compact,
}: FileRowProps) {
  const stored = useStoredThumb(docId && !thumbUrl && !bytes ? docId : undefined, docSize ?? null);
  const cachedUrl = thumbUrl ?? stored.url;

  const body = (
    <>
      {cachedUrl ? (
        <div className={`${compact ? 'w-8' : 'w-9'} shrink-0`}>
          <span className="relative block aspect-[3/4] w-full overflow-hidden rounded-lg border border-line bg-card">
            <img
              src={cachedUrl}
              alt=""
              draggable={false}
              onLoad={stored.onImageLoad}
              onError={stored.onImageError}
              className="absolute inset-0 h-full w-full object-contain"
              data-testid={`${testId}-thumb-cached`}
            />
          </span>
        </div>
      ) : bytes ? (
        <div className={`${compact ? 'w-8' : 'w-9'} shrink-0`}>
          <PageThumb
            bytes={bytes}
            pageIndex={0}
            targetWidth={44}
            rounded="rounded-lg"
            testId={`${testId}-thumb`}
            label={`${name} first page`}
            docId={docId}
          />
        </div>
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-accent" aria-hidden="true">
          <Icon name={icon} size={17} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[13.5px] font-semibold leading-[18px] text-ink">{shortName(name, 30)}</span>
          {badge}
        </span>
        <span className="tnum mt-0.5 block truncate text-[11px] leading-[14px] text-muted">{meta}</span>
      </span>
    </>
  );

  return (
    <div
      className="flex items-center gap-2.5 rounded-[18px] border border-line bg-surface p-2.5 shadow-card"
      data-testid={testId}
      aria-label={`${name}. ${meta}`}
    >
      {handle}
      {onPress ? (
        <button
          type="button"
          onClick={onPress}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          data-testid={`${testId}-open`}
          aria-label={`Open ${name}`}
        >
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-2.5">{body}</div>
      )}
      {actions ? <div className="flex shrink-0 items-center gap-0.5">{actions}</div> : null}
    </div>
  );
}
