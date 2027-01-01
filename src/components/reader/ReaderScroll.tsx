import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { enqueueRender } from '@/lib/renderQueue';
import { AnnotationLayer } from '@/components/reader/AnnotationLayer';
import type { Annotation, AnnotationTool } from '@/engine/annotate';
import { renderPageImageUrl, type PageGeometry } from '@/engine/render';
import { Skeleton } from '@/components/ui/Controls';
import { useBlobImage } from '@/hooks/useBlobImage';

/**
 * Continuous vertical scroll for the reader (Phase 3, B1).
 *
 * Only the pages around the current one keep a bitmap (three at most): the rest of the list is
 * measured space. Scrolling past a page releases its object URL, so a 239-page document scrolls
 * with a flat memory profile instead of holding 239 canvases.
 */

const WINDOW_BEFORE = 1;
const WINDOW_AFTER = 1;
const MAX_LIVE_PAGES = 3;
const DEFAULT_RATIO = 1.294; // A4 height / width, used until the real page box arrives

export interface ReaderScrollProps {
  bytes: Uint8Array;
  pageCount: number;
  pageSizes: PageGeometry[] | null;
  pageIndex: number;
  zoom: number;
  nightMode: boolean;
  onPageChange: (index: number) => void;
  onPageError?: (index: number) => void;
  /** Annotate mode: the overlay captures pointers and the list stops scrolling. */
  annotating?: boolean;
  tool?: AnnotationTool;
  annotations?: Annotation[];
  onAddAnnotation?: (annotation: Annotation) => void;
}

export function ReaderScroll({
  bytes,
  pageCount,
  pageSizes,
  pageIndex,
  zoom,
  nightMode,
  onPageChange,
  onPageError,
  annotating = false,
  tool = 'highlight',
  annotations = [],
  onAddAnnotation,
}: ReaderScrollProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef(new Map<number, HTMLDivElement>());
  const [width, setWidth] = useState(0);
  const lastReported = useRef(pageIndex);
  const frame = useRef<number | null>(null);

  // Track the real content width so page boxes keep their true aspect ratio on any screen.
  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const measure = () => setWidth(node.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const ratios = useMemo(
    () => Array.from({ length: pageCount }, (_, index) => {
      const size = pageSizes?.[index];
      if (!size || size.width <= 0) return DEFAULT_RATIO;
      return size.height / size.width;
    }),
    [pageCount, pageSizes],
  );

  const pageWidth = Math.max(1, width) * zoom;
  const heights = useMemo(() => ratios.map((ratio) => Math.round(pageWidth * ratio)), [ratios, pageWidth]);
  const offsets = useMemo(() => {
    const result: number[] = [];
    let running = 0;
    for (const height of heights) {
      result.push(running);
      running += height + 12;
    }
    return result;
  }, [heights]);
  const totalHeight = heights.reduce((sum, height) => sum + height + 12, 0);

  /** Scrolls the requested page into view (used by prev/next, the grid, the rail and search). */
  useEffect(() => {
    const node = containerRef.current;
    const target = itemRefs.current.get(pageIndex);
    if (!node || !target || lastReported.current === pageIndex) return;
    lastReported.current = pageIndex;
    const top = target.offsetTop - 6;
    if (typeof node.scrollTo === 'function') node.scrollTo({ top, behavior: 'auto' });
    else node.scrollTop = top;
  }, [pageIndex, heights]);

  const handleScroll = useCallback(() => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const node = containerRef.current;
      if (!node) return;
      const probe = node.scrollTop + node.clientHeight * 0.35;
      let next = 0;
      for (let index = 0; index < offsets.length; index += 1) {
        const offset = offsets[index];
        if (offset !== undefined && offset <= probe) next = index;
        else break;
      }
      if (next !== lastReported.current) {
        lastReported.current = next;
        onPageChange(next);
      }
    });
  }, [offsets, onPageChange]);

  const windowStart = Math.max(0, pageIndex - WINDOW_BEFORE);
  const windowEnd = Math.min(pageCount - 1, pageIndex + WINDOW_AFTER);
  const live: number[] = [];
  for (let index = windowStart; index <= windowEnd && live.length < MAX_LIVE_PAGES; index += 1) live.push(index);

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      data-testid="reader-page"
      data-scroll-mode="true"
      data-annotating={annotating ? 'true' : 'false'}
      className={`relative h-full overscroll-contain rounded-2xl bg-viewport ${
        annotating ? 'overflow-hidden' : 'overflow-auto'
      }`}
    >
      <div className="relative mx-auto" style={{ height: totalHeight, width: pageWidth || '100%' }}>
        {live.map((index) => (
          <div
            key={index}
            ref={(node) => {
              if (node) itemRefs.current.set(index, node);
              else itemRefs.current.delete(index);
            }}
            style={{ position: 'absolute', top: offsets[index] ?? 0, left: 0, width: '100%', height: heights[index] }}
            data-testid={`reader-page-${index}`}
            aria-label={`Page ${index + 1}`}
            aria-current={index === pageIndex ? 'true' : undefined}
          >
            <div className="relative h-full w-full">
              <PageImage
                bytes={bytes}
                pageIndex={index}
                nightMode={nightMode}
                onError={() => onPageError?.(index)}
              />
              <AnnotationLayer
                pageIndex={index}
                annotations={annotations}
                tool={tool}
                active={annotating && index === pageIndex}
                onAdd={(annotation) => onAddAnnotation?.(annotation)}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface PageImageProps {
  bytes: Uint8Array;
  pageIndex: number;
  nightMode: boolean;
  onError: () => void;
}

/** One live page bitmap. Released on unmount so memory tracks the viewport, not the document. */
function PageImage({ bytes, pageIndex, nightMode, onError }: PageImageProps) {
  const reportError = useRef(onError);
  reportError.current = onError;

  const loadPage = useCallback(
    () => enqueueRender(() => renderPageImageUrl(bytes, pageIndex, { scale: 1.6, pixelRatio: 1, quality: 0.88 })),
    [bytes, pageIndex],
  );
  const page = useBlobImage(loadPage, [loadPage]);

  useEffect(() => {
    if (page.failed) reportError.current();
  }, [page.failed]);

  if (page.failed) {
    return (
      <div
        className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-xl bg-card text-center"
        data-testid={`reader-page-error-${pageIndex}`}
      >
        <p className="text-[11px] text-muted">Page {pageIndex + 1} could not be rendered.</p>
        <button
          type="button"
          onClick={page.retry}
          data-testid={`reader-page-retry-${pageIndex}`}
          className="flex h-12 items-center justify-center rounded-xl border border-line bg-surface px-3 text-[11.5px] font-semibold text-ink"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!page.src) return <Skeleton className="h-full w-full rounded-xl" testId={`reader-page-skeleton-${pageIndex}`} />;

  return (
    <img
      src={page.src}
      alt={`Page ${pageIndex + 1}`}
      draggable={false}
      onLoad={page.onImageLoad}
      onError={page.onImageError}
      data-testid={`reader-page-image-${pageIndex}`}
      className="h-full w-full select-none rounded-xl bg-white shadow-lift"
      style={{ filter: nightMode ? 'invert(1) hue-rotate(180deg)' : undefined }}
    />
  );
}
