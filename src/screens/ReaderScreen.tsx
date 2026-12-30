import { motion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { inspectPdf, type InspectResult } from '@/engine/inspect';
import { describeError } from '@/engine/errors';
import { getDocumentProxy, renderPageToCanvas } from '@/engine/render';
import { describeSearch, findMatches, type PageText, type SearchOutcome } from '@/engine/textSearch';
import { layoutTextItems } from '@/engine/textLayout';
import { enqueueRender } from '@/lib/renderQueue';
import { clamp, formatBytes, formatDate, pluralize } from '@/lib/format';
import { getProgress, saveProgress } from '@/lib/progress';
import { saveFile } from '@/lib/download';
import { useLibrary } from '@/state/library';
import { useRouter } from '@/state/router';
import { useToast } from '@/state/toast';
import { Button } from '@/components/ui/Button';
import { EmptyState, Field, Skeleton } from '@/components/ui/Controls';
import { FileRow } from '@/components/ui/FileRow';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ScreenHeader } from '@/components/shell/Shell';

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

export function ReaderScreen() {
  const { query, back, navigate } = useRouter();
  const id = query.get('id');
  const { documents, readBytes, add, loading } = useLibrary();
  const toast = useToast();

  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [info, setInfo] = useState<InspectResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [metaOpen, setMetaOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pageTexts, setPageTexts] = useState<PageText[] | null>(null);
  const [indexing, setIndexing] = useState<{ page: number; total: number } | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchRun = useRef(0);
  const [loadingDoc, setLoadingDoc] = useState(false);

  const doc = useMemo(() => documents.find((entry) => entry.id === id) ?? null, [documents, id]);

  useEffect(() => {
    let cancelled = false;
    if (!id) {
      setBytes(null);
      setInfo(null);
      setError(null);
      return;
    }
    setLoadingDoc(true);
    setError(null);
    void (async () => {
      const data = await readBytes(id);
      if (cancelled) return;
      if (!data) {
        setError('That file is no longer on this device. Add it again from Files.');
        setLoadingDoc(false);
        return;
      }
      setBytes(data);
      try {
        const inspected = await inspectPdf(data);
        if (!cancelled) setInfo(inspected);
      } catch (caught) {
        if (!cancelled) setError(describeError(caught).message);
      } finally {
        if (!cancelled) setLoadingDoc(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, readBytes]);

  useEffect(() => {
    // Deep link wins, then the stored reading position, then page 1.
    const requested = Number(query.get('page') ?? '0');
    const stored = id ? getProgress(id)?.page ?? 0 : 0;
    const start = Number.isFinite(requested) && requested > 0 ? requested : stored;
    setPageIndex(start > 0 ? Math.max(0, Math.round(start) - 1) : 0);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [id, query]);

  const pageCount = info?.pageCount ?? doc?.pageCount ?? 0;

  useEffect(() => {
    if (!id || pageCount <= 0) return;
    saveProgress(id, pageIndex + 1, pageCount);
  }, [id, pageCount, pageIndex]);
  const resetZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const changePage = (next: number) => {
    setPageIndex(clamp(next, 0, Math.max(0, pageCount - 1)));
    resetZoom();
  };

  const addFiles = async (files: File[]) => {
    for (const file of files) {
      try {
        const data = new Uint8Array(await file.arrayBuffer());
        const inspected = await inspectPdf(data);
        const meta = await add({ name: file.name, bytes: data, pageCount: inspected.pageCount });
        navigate(`/reader?id=${meta.id}`, { replace: true });
        return;
      } catch (caught) {
        toast.push({ title: `Could not open ${file.name}`, message: describeError(caught).message, tone: 'error' });
      }
    }
  };

  if (!id) {
    return (
      <div className="min-h-full pb-6" data-testid="reader-screen">
        <ScreenHeader title="Reader & Inspector" subtitle="Open a document from this device" onBack={back} testId="reader-header" />
        <div className="space-y-3 px-4 pt-3">
          <PdfPicker onFiles={addFiles} testId="reader-picker" title="Open a PDF" hint="Renders locally with pdf.js" />
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">On this device</p>
          {documents.length > 0 ? (
            <div className="space-y-2">
              {documents.slice(0, 6).map((entry) => (
                <FileRow
                  key={entry.id}
                  name={entry.name}
                  meta={`${pluralize(entry.pageCount, 'page')} · ${formatBytes(entry.size)}`}
                  icon={entry.kind === 'output' ? 'sparkles' : 'page'}
                  onPress={() => navigate(`/reader?id=${entry.id}`)}
                  testId={`reader-pick-${entry.id.slice(0, 6)}`}
                />
              ))}
            </div>
          ) : loading ? (
            <Skeleton className="h-16" />
          ) : (
            <EmptyState
              icon="reader"
              title="No document open"
              description="Import a PDF or add one from Files. The reader keeps everything on this device."
              compact
              testId="reader-empty"
            />
          )}
        </div>
      </div>
    );
  }

  /** Builds the text index once per document, page by page, on demand. */
  const ensureTextIndex = useCallback(async () => {
    if (!bytes || pageTexts) return;
    const run = (searchRun.current += 1);
    setSearchError(null);
    setIndexing({ page: 0, total: pageCount });
    try {
      const proxy = await getDocumentProxy(bytes);
      const collected: PageText[] = [];
      const total = proxy.numPages;
      for (let index = 0; index < total; index += 1) {
        if (run !== searchRun.current) return;
        setIndexing({ page: index + 1, total });
        const page = await proxy.getPage(index + 1);
        const content = await page.getTextContent();
        const items = content.items.flatMap((item) => {
          const candidate = item as { str?: unknown; transform?: number[]; height?: number; hasEOL?: boolean };
          if (typeof candidate.str !== 'string') return [];
          return [{ str: candidate.str, transform: candidate.transform, height: candidate.height, hasEOL: candidate.hasEOL }];
        });
        collected.push({ page: index + 1, text: layoutTextItems(items) });
        page.cleanup();
      }
      if (run !== searchRun.current) return;
      setPageTexts(collected);
    } catch {
      if (run === searchRun.current) setSearchError('This PDF has no readable text layer to search.');
    } finally {
      if (run === searchRun.current) setIndexing(null);
    }
  }, [bytes, pageCount, pageTexts]);

  const outcome: SearchOutcome | null = useMemo(() => {
    if (!pageTexts || searchQuery.trim().length === 0) return null;
    return findMatches(pageTexts, searchQuery, { limit: 120, context: 46 });
  }, [pageTexts, searchQuery]);

  const jumpToMatch = (page: number) => {
    changePage(page - 1);
    setSearchOpen(false);
    toast.push({ title: `Page ${page}`, message: searchQuery.trim(), tone: 'info' });
  };

  return (
    <div className="flex min-h-full flex-col" data-testid="reader-screen">
      <ScreenHeader
        title={doc?.name ?? 'Reader'}
        subtitle={pageCount > 0 ? `Page ${pageIndex + 1} of ${pageCount}` : 'Reading locally'}
        onBack={back}
        testId="reader-header"
        actions={
          <>
            <IconButton
              icon="search"
              label="Find in document"
              testId="reader-search"
              disabled={!bytes}
              onClick={() => {
                setSearchOpen(true);
                void ensureTextIndex();
              }}
            />
            <IconButton
              icon="info"
              label="Show document metadata"
              testId="reader-info"
              disabled={!info}
              onClick={() => setMetaOpen(true)}
            />
            <IconButton
              icon="download"
              label="Save a copy of this PDF"
              testId="reader-save"
              disabled={!bytes}
              onClick={() => {
                if (!bytes || !doc) return;
                void saveFile({ name: doc.name, bytes, mimeType: 'application/pdf' }).then((outcome) => {
                  toast.push({
                    title: outcome === 'saved' ? 'Copy saved' : 'Download started',
                    message: doc.name,
                    tone: 'success',
                  });
                });
              }}
            />
          </>
        }
      />

      <div className="relative flex-1 overflow-hidden bg-viewport px-3 py-3">
        <div className="mx-auto h-full max-w-[430px]">
          {error ? (
            <div className="rounded-2xl border border-danger/30 bg-danger-soft p-3 text-[12px] text-muted" data-testid="reader-error">
              {error}
            </div>
          ) : loadingDoc && !bytes ? (
            <Skeleton className="h-full min-h-[320px] rounded-2xl" testId="reader-loading" />
          ) : bytes ? (
            <ReaderPageArea
              bytes={bytes}
              pageIndex={pageIndex}
              zoom={zoom}
              pan={pan}
              onZoom={(next, nextPan) => {
                setZoom(next);
                if (nextPan) setPan(nextPan);
              }}
              onResetZoom={resetZoom}
            />
          ) : (
            <Skeleton className="h-full min-h-[320px] rounded-2xl" />
          )}
        </div>
      </div>

      <div className="sticky bottom-0 z-30 px-3 pb-[calc(env(safe-area-inset-bottom,0px)+10px)] pt-2">
        <div className="rounded-2xl border border-line bg-surface/95 p-2.5 shadow-lift backdrop-blur-xl">
        {info?.encrypted ? (
          <div className="mb-2 flex items-center gap-2 rounded-xl border border-warn/30 bg-warn-soft px-2.5 py-1.5" data-testid="reader-encrypted">
            <Icon name="lock" size={12} className="text-warn" />
            <p className="text-[10.5px] text-muted">Encrypted PDF · unlock it in Protect / Unlock to edit</p>
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => changePage(pageIndex - 1)}
            disabled={pageIndex <= 0}
            aria-label="Previous page"
            data-testid="reader-prev"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line bg-card text-ink disabled:opacity-30"
          >
            <Icon name="chevron-left" size={18} />
          </button>
          <div className="min-w-0 flex-1">
            <input
              type="range"
              min={1}
              max={Math.max(1, pageCount)}
              value={pageIndex + 1}
              aria-label="Page scrubber"
              data-testid="reader-scrubber"
              onChange={(event) => changePage(Number(event.target.value) - 1)}
              className="h-6 w-full"
            />
            <div className="flex items-center justify-between">
              <span className="tnum text-[10.5px] text-muted" data-testid="reader-page-indicator">
                {pageIndex + 1} / {Math.max(1, pageCount)}
              </span>
              <span className="tnum text-[10.5px] text-muted">{info ? formatBytes(info.fileSize) : ''}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => changePage(pageIndex + 1)}
            disabled={pageIndex >= pageCount - 1}
            aria-label="Next page"
            data-testid="reader-next"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line bg-card text-ink disabled:opacity-30"
          >
            <Icon name="chevron-right" size={18} />
          </button>
        </div>
        <div className="mt-1.5 flex items-center justify-between">
          <div className="flex items-center gap-1">
            <IconButton
              icon="zoom"
              label="Zoom out"
              testId="reader-zoom-out"
              size="sm"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => setZoom((value) => clamp(value - 0.5, MIN_ZOOM, MAX_ZOOM))}
            />
            <span className="tnum min-w-[42px] text-center text-[11px] font-semibold text-muted" data-testid="reader-zoom-level">
              {Math.round(zoom * 100)}%
            </span>
            <IconButton
              icon="plus"
              label="Zoom in"
              testId="reader-zoom-in"
              size="sm"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => setZoom((value) => clamp(value + 0.5, MIN_ZOOM, MAX_ZOOM))}
            />
          </div>
          <button
            type="button"
            onClick={resetZoom}
            data-testid="reader-fit"
            aria-label="Fit page to screen"
            className="min-h-[48px] rounded-lg px-2 text-[11px] font-semibold text-accentink"
          >
            Fit page
          </button>
        </div>
        </div>
      </div>

      <Sheet open={searchOpen} onClose={() => setSearchOpen(false)} label="Find in document" testId="reader-search-sheet">
        <div className="px-5 pt-2">
          <p className="text-title text-ink">Find in document</p>
          <p className="mt-0.5 text-meta text-muted">
            {indexing ? `Reading page ${indexing.page} of ${indexing.total}…` : 'Searches the PDF’s own text layer'}
          </p>
          <div className="mt-3">
            <Field
              label="Search text"
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="invoice, total, name…"
              testId="reader-search-input"
            />
          </div>
          {searchError ? (
            <p className="mt-2 text-[11px] leading-[16px] text-warn" data-testid="reader-search-error">
              {searchError}
            </p>
          ) : null}
          {outcome ? (
            <p className="mt-2 text-[11px] font-semibold text-muted" data-testid="reader-search-count">
              {describeSearch(outcome)}
              {outcome.truncated ? ' · showing the first 120' : ''}
            </p>
          ) : null}
          <div className="mt-2 space-y-1.5 pb-[calc(env(safe-area-inset-bottom,0px)+18px)]" data-testid="reader-search-results">
            {outcome?.matches.map((match, index) => (
              <button
                key={`${match.page}-${match.offset}-${index}`}
                type="button"
                onClick={() => jumpToMatch(match.page)}
                data-testid={`reader-search-hit-${index}`}
                className="w-full rounded-xl border border-line bg-card px-3 py-2 text-left"
              >
                <span className="tnum text-[10px] font-semibold text-accentink">Page {match.page}</span>
                <span className="mt-0.5 block text-[11.5px] leading-[16px] text-muted">
                  {match.before}
                  <mark className="rounded bg-accent/25 px-0.5 text-ink">{match.match}</mark>
                  {match.after}
                </span>
              </button>
            ))}
            {outcome && outcome.total === 0 ? (
              <p className="py-3 text-center text-[11.5px] text-muted">No matches on any page.</p>
            ) : null}
          </div>
        </div>
      </Sheet>

      <Sheet open={metaOpen} onClose={() => setMetaOpen(false)} label="Document details" testId="reader-meta-sheet">
        <div className="px-5 pt-2">
          <p className="text-title text-ink">Document details</p>
          <p className="mt-0.5 truncate text-meta text-muted">{doc?.name}</p>
          <dl className="mt-4 divide-y divide-line" data-testid="reader-metadata">
            <MetaRow label="Pages" value={info ? `${info.pageCount}` : '—'} />
            <MetaRow label="File size" value={info ? formatBytes(info.fileSize) : '—'} />
            <MetaRow label="Encryption" value={info?.encrypted ? 'AES protected' : 'None'} />
            <MetaRow label="Title" value={info?.metadata.title ?? 'Not set'} />
            <MetaRow label="Author" value={info?.metadata.author ?? 'Not set'} />
            <MetaRow label="Subject" value={info?.metadata.subject ?? 'Not set'} />
            <MetaRow label="Creator" value={info?.metadata.creator ?? 'Not set'} />
            <MetaRow label="Producer" value={info?.metadata.producer ?? 'Not set'} />
            <MetaRow label="Created" value={info?.metadata.creationDate ?? 'Unknown'} />
            <MetaRow label="Page size" value={info?.pages[0] ? `${Math.round(info.pages[0].width)} × ${Math.round(info.pages[0].height)} pt` : '—'} />
            <MetaRow label="Rotation" value={info?.pages[0] ? `${info.pages[0].rotation}°` : '—'} />
            <MetaRow label="Added" value={doc ? formatDate(doc.createdAt) : '—'} />
          </dl>
          <div className="mt-4 pb-2">
            <Button label="Close" variant="secondary" size="md" fullWidth testId="reader-meta-close" onClick={() => setMetaOpen(false)} />
          </div>
        </div>
      </Sheet>
    </div>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <dt className="shrink-0 text-[11.5px] text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-right text-[11.5px] font-medium text-ink">{value}</dd>
    </div>
  );
}

interface ReaderPageAreaProps {
  bytes: Uint8Array;
  pageIndex: number;
  zoom: number;
  pan: { x: number; y: number };
  onZoom: (zoom: number, pan?: { x: number; y: number }) => void;
  onResetZoom: () => void;
}

/** Real pdf.js page render with two-finger pinch, drag panning and double-tap zoom. */
function ReaderPageArea({ bytes, pageIndex, zoom, pan, onZoom, onResetZoom }: ReaderPageAreaProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const dragStart = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const lastTap = useRef(0);

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    setFailed(false);
    enqueueRender(() => renderPageToCanvas(bytes, pageIndex, { scale: 2, pixelRatio: 1 }))
      .then((canvas) => {
        if (!cancelled) setSrc(canvas.toDataURL('image/jpeg', 0.94));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [bytes, pageIndex]);

  const distance = () => {
    const values = [...pointers.current.values()];
    const [a, b] = values;
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const toggleZoom = () => {
    if (zoom > 1.2) {
      onResetZoom();
    } else {
      onZoom(2.2);
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative flex h-full min-h-[320px] items-center justify-center overflow-hidden rounded-2xl bg-viewport"
      style={{ touchAction: 'none' }}
      data-testid="reader-page"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.current.size === 2) {
          pinch.current = { distance: distance(), zoom };
          dragStart.current = null;
        } else if (pointers.current.size === 1) {
          dragStart.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
          const now = Date.now();
          if (now - lastTap.current < 280) toggleZoom();
          lastTap.current = now;
        }
      }}
      onPointerMove={(event) => {
        if (!pointers.current.has(event.pointerId)) return;
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.current.size >= 2 && pinch.current) {
          const nextDistance = distance();
          if (pinch.current.distance > 0) {
            onZoom(clamp((nextDistance / pinch.current.distance) * pinch.current.zoom, MIN_ZOOM, MAX_ZOOM));
          }
          return;
        }
        if (dragStart.current && zoom > 1) {
          const rect = containerRef.current?.getBoundingClientRect();
          const boundX = rect ? ((zoom - 1) * rect.width) / 2 : 120;
          const boundY = rect ? ((zoom - 1) * rect.height) / 2 : 120;
          onZoom(zoom, {
            x: clamp(dragStart.current.panX + (event.clientX - dragStart.current.x), -boundX, boundX),
            y: clamp(dragStart.current.panY + (event.clientY - dragStart.current.y), -boundY, boundY),
          });
        }
      }}
      onPointerUp={(event) => {
        pointers.current.delete(event.pointerId);
        if (pointers.current.size < 2) pinch.current = null;
        dragStart.current = null;
      }}
      onPointerCancel={(event) => {
        pointers.current.delete(event.pointerId);
        pinch.current = null;
        dragStart.current = null;
      }}
      onDoubleClick={toggleZoom}
    >
      {failed ? (
        <div className="flex flex-col items-center gap-2 px-6 text-center" data-testid="reader-page-error">
          <Icon name="warning" size={20} className="text-warn" />
          <p className="text-[11.5px] text-muted">This page could not be rendered. It may use unsupported features.</p>
        </div>
      ) : src ? (
        <motion.img
          key={`${pageIndex}-${src.slice(-16)}`}
          src={src}
          alt={`Page ${pageIndex + 1}`}
          draggable={false}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
          className="max-h-full max-w-full select-none rounded-md bg-white shadow-lift"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transition: pinch.current ? 'none' : 'transform 120ms ease-out',
          }}
        />
      ) : (
        <Skeleton className="h-full w-[70%] max-w-[280px] rounded-xl" testId="reader-page-skeleton" />
      )}
      <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/45 px-2.5 py-1 text-[9.5px] font-medium text-white/80 backdrop-blur">
        Pinch or double-tap to zoom
      </span>
    </div>
  );
}
