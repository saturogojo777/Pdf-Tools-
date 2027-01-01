import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { renderPageThumbnailUrl } from '@/engine/render';
import { enqueueRender } from '@/lib/renderQueue';
import { Icon } from './Icon';
import { Skeleton } from './Controls';
import { useBlobImage } from '@/hooks/useBlobImage';
import { getPageThumb, storeFromUrl } from '@/lib/thumbStore';

interface PageThumbProps {
  bytes: Uint8Array | null;
  pageIndex: number;
  /** CSS width bucket used to request a correctly sized render. */
  targetWidth?: number;
  selected?: boolean;
  dimmed?: boolean;
  rotation?: number;
  onPress?: () => void;
  testId: string;
  label?: string;
  badge?: ReactNode;
  overlay?: ReactNode;
  className?: string;
  rounded?: string;
  /** Defer the pdf.js render until the thumbnail scrolls into view (default on). */
  lazy?: boolean;
  /**
   * Library document id. With it the thumbnail is served from the persisted page cache and every
   * fresh render is written back, so a page grid only pays for pdf.js once per page per device.
   */
  docId?: string;
}

/** A real pdf.js thumbnail with shimmer placeholder and graceful failure state. */
export function PageThumb({
  bytes,
  pageIndex,
  targetWidth = 148,
  selected = false,
  dimmed = false,
  rotation = 0,
  onPress,
  testId,
  label,
  badge,
  overlay,
  className = '',
  rounded = 'rounded-xl',
  lazy = true,
  docId,
}: PageThumbProps) {
  const [visible, setVisible] = useState(!lazy);
  const [fromCache, setFromCache] = useState(false);
  const shellRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!lazy || visible) return;
    const node = shellRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '240px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [lazy, visible]);

  const loadThumb = useCallback(async () => {
    if (!bytes || !visible) throw new Error('thumbnail not requested');
    if (docId) {
      try {
        const cached = await getPageThumb(docId, pageIndex);
        // A cached preview is only valid for the exact bytes it was made from.
        if (cached && cached.forSize === bytes.byteLength) {
          setFromCache(true);
          return URL.createObjectURL(new Blob([new Uint8Array(cached.bytes)], { type: 'image/jpeg' }));
        }
      } catch {
        /* fall through to a live render */
      }
    }
    setFromCache(false);
    const url = await enqueueRender(() => renderPageThumbnailUrl(bytes, pageIndex, targetWidth * 2));
    // Write back what we just paid for, without blocking the paint.
    if (docId) void storeFromUrl(docId, pageIndex, url, bytes.byteLength);
    return url;
  }, [bytes, pageIndex, targetWidth, visible, docId]);

  // Same lifecycle rule as the full page: the URL a live <img> points at is only released once its
  // replacement has decoded, so scrolling the rail never leaves a blank or broken thumbnail behind.
  const thumb = useBlobImage(loadThumb, [loadThumb]);
  const src = thumb.src;
  const failed = thumb.failed && Boolean(bytes) && visible;

  const content = (
    <>
      <span className={`absolute inset-0 ${rounded} bg-white`} aria-hidden="true" />
      {src ? (
        <img
          src={src}
          alt=""
          draggable={false}
          data-testid={fromCache ? `${testId}-cached` : undefined}
          onLoad={thumb.onImageLoad}
          onError={thumb.onImageError}
          className={`absolute inset-0 h-full w-full ${rounded} object-contain transition-opacity duration-200`}
          style={{ opacity: dimmed ? 0.35 : 1, transform: `rotate(${rotation}deg)` }}
        />
      ) : failed ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-muted">
          <Icon name="warning" size={16} />
          <span className="text-[9px] font-medium">No preview</span>
        </span>
      ) : (
        <Skeleton className={`absolute inset-0 ${rounded}`} testId={`${testId}-skeleton`} />
      )}

      {dimmed ? <span className={`absolute inset-0 ${rounded} bg-canvas/55`} aria-hidden="true" /> : null}
      {selected ? (
        <span className={`pointer-events-none absolute inset-0 ${rounded} ring-2 ring-accent ring-offset-0`} aria-hidden="true">
          <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white shadow-sm">
            <Icon name="check" size={12} strokeWidth={3} />
          </span>
        </span>
      ) : null}
      {badge ? <span className="absolute left-1.5 top-1.5">{badge}</span> : null}
      {overlay}
    </>
  );

  const shellClass = `relative aspect-[3/4] w-full overflow-hidden ${rounded} border ${
    selected ? 'border-accent' : 'border-line'
  } bg-card ${className}`;

  if (!onPress) {
    return (
      <div ref={shellRef} className={shellClass} data-testid={testId} aria-label={label}>
        {content}
      </div>
    );
  }

  return (
    <button
      ref={shellRef as unknown as React.RefObject<HTMLButtonElement>}
      type="button"
      onClick={onPress}
      data-testid={testId}
      aria-label={label}
      aria-pressed={selected}
      className={`${shellClass} active:scale-[0.985] transition-transform`}
    >
      {content}
    </button>
  );
}
