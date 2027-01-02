import { motion } from 'framer-motion';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { inspectPdf } from '@/engine/inspect';
import { getOutline, getPageSizes, getPageTextString, type PageGeometry, type PdfOutlineEntry } from '@/engine/render';
import { ReaderScroll } from '@/components/reader/ReaderScroll';
import { applyAnnotations, type Annotation, type AnnotationTool, type NoteAnnotation } from '@/engine/annotate';
import { inspectDocument, type QuickDocInfo } from '@/engine/render';
import { describeError } from '@/engine/errors';
import { getDocumentProxy, getPageTextBoxes, renderPageImageUrl } from '@/engine/render';
import { describeSearch, findMatches, type PageText, type SearchOutcome } from '@/engine/textSearch';
import { layoutTextItems } from '@/engine/textLayout';
import { enqueueRender } from '@/lib/renderQueue';
import { useBlobImage } from '@/hooks/useBlobImage';
import { clamp, formatBytes, formatDate, pluralize } from '@/lib/format';
import type { TextBox, TextSelection } from '@/engine/textBoxes';
import { TextSelectionLayer } from '@/components/reader/TextSelectionLayer';
import { getProgress, saveProgress } from '@/lib/progress';
import { addBookmark, listBookmarks, removeBookmark, type Bookmark } from '@/lib/bookmarks';
import { saveFile } from '@/lib/download';
import { useLibrary } from '@/state/library';
import { useRouter } from '@/state/router';
import { useToast } from '@/state/toast';
import { Button } from '@/components/ui/Button';
import { EmptyState, Field, Skeleton, Toggle } from '@/components/ui/Controls';
import { FileRow } from '@/components/ui/FileRow';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PageThumb } from '@/components/ui/PageThumb';
import { Sheet } from '@/components/ui/Sheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ScreenHeader } from '@/components/shell/Shell';
import { InlineBoundary } from '@/components/ErrorBoundary';

const READING_PREFS_KEY = 'pageforge.reader.v2';

interface ReadingPrefs {
  scroll: boolean;
  night: boolean;
}

function readReadingPrefs(): ReadingPrefs {
  try {
    const raw = localStorage.getItem(READING_PREFS_KEY);
    if (!raw) return { scroll: true, night: false };
    const parsed = JSON.parse(raw) as Partial<ReadingPrefs>;
    return { scroll: parsed.scroll !== false, night: parsed.night === true };
  } catch {
    return { scroll: true, night: false };
  }
}

function writeReadingPrefs(prefs: ReadingPrefs): void {
  try {
    localStorage.setItem(READING_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* private mode: keep the in-memory value only */
  }
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

export function ReaderScreen() {
  const { query, back, navigate } = useRouter();
  const id = query.get('id');
  const { documents, readBytes, add, loading } = useLibrary();
  const toast = useToast();

  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [info, setInfo] = useState<QuickDocInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [metaOpen, setMetaOpen] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pageTexts, setPageTexts] = useState<PageText[] | null>(null);
  const [indexing, setIndexing] = useState<{ page: number; total: number } | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchRun = useRef(0);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [prefs, setPrefs] = useState<ReadingPrefs>(readReadingPrefs);
  const [pageSizes, setPageSizes] = useState<PageGeometry[] | null>(null);
  const [outline, setOutline] = useState<PdfOutlineEntry[] | null>(null);
  const [tocOpen, setTocOpen] = useState(false);
  // B2: personal bookmarks, kept on this device and never written into the PDF.
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [bookmarkDraft, setBookmarkDraft] = useState('');
  const [copying, setCopying] = useState(false);
  const [annotating, setAnnotating] = useState(false);
  const [tool, setTool] = useState<AnnotationTool>('highlight');
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [saveMarkupOpen, setSaveMarkupOpen] = useState(false);
  const [savingMarkup, setSavingMarkup] = useState(false);
  // B3: drag selection + text notes.
  const [textBoxes, setTextBoxes] = useState<TextBox[] | null>(null);
  const [boxesError, setBoxesError] = useState<string | null>(null);
  const [loadingBoxes, setLoadingBoxes] = useState(false);
  const [selection, setSelection] = useState<TextSelection | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [viewingNote, setViewingNote] = useState<number | null>(null);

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
        // Fast path: pdf.js is already needed to paint the page, so read the facts from it.
        // Slower pdf-lib fallback keeps older/odd files (and the test DOM) working.
        const inspected = await fastDocInfo(data);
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
    const explicit = Number.isFinite(requested) && requested > 0;
    const start = explicit ? requested : stored;
    setPageIndex(start > 0 ? Math.max(0, Math.round(start) - 1) : 0);
    setResumed(!explicit && stored > 1);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [id, query]);

  const pageCount = info?.pageCount ?? doc?.pageCount ?? 0;

  useEffect(() => {
    if (!bytes || !prefs.scroll || pageSizes) return;
    let cancelled = false;
    void getPageSizes(bytes)
      .then((sizes) => {
        if (!cancelled) setPageSizes(sizes);
      })
      .catch(() => {
        /* the scroll list falls back to an A4 ratio */
      });
    return () => {
      cancelled = true;
    };
  }, [bytes, prefs.scroll, pageSizes]);

  useEffect(() => {
    if (!id || pageCount <= 0) return;
    saveProgress(id, pageIndex + 1, pageCount);
  }, [id, pageCount, pageIndex]);

  /** Bookmarks belong to a document, so they are re-read whenever the open document changes. */
  useEffect(() => {
    setBookmarks(id ? listBookmarks(id) : []);
    setBookmarkDraft('');
  }, [id]);

  const refreshBookmarks = useCallback(() => {
    setBookmarks(id ? listBookmarks(id) : []);
  }, [id]);

  const currentPage = pageIndex + 1;
  const currentBookmark = useMemo(
    () => bookmarks.find((entry) => entry.page === currentPage) ?? null,
    [bookmarks, currentPage],
  );
  const bookmarkedPages = useMemo(() => new Set(bookmarks.map((entry) => entry.page)), [bookmarks]);
  const resetZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const changePage = (next: number, options?: { keepZoom?: boolean }) => {
    setPageIndex(clamp(next, 0, Math.max(0, pageCount - 1)));
    if (!options?.keepZoom) resetZoom();
    setResumed(false);
  };

  /** Scroll-driven page changes must not fight the user's zoom. */
  const handleScrolledPage = useCallback(
    (next: number) => {
      setPageIndex(clamp(next, 0, Math.max(0, pageCount - 1)));
      setResumed(false);
    },
    [pageCount],
  );

  const setReadingPrefs = (patch: Partial<ReadingPrefs>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      writeReadingPrefs(next);
      return next;
    });
  };

  const openToc = () => {
    setTocOpen(true);
    if (outline || !bytes) return;
    void getOutline(bytes)
      .then(setOutline)
      .catch(() => setOutline([]));
  };

  const addAnnotation = useCallback((annotation: Annotation) => {
    setAnnotations((current) => [...current, annotation]);
  }, []);

  const undoAnnotation = () => setAnnotations((current) => current.slice(0, -1));

  /** Note mode needs one page at a time: switching it on leaves continuous scroll. */
  const chooseNoteTool = () => {
    setTool('note');
    if (prefs.scroll) {
      setReadingPrefs({ scroll: false });
      toast.push({
        title: 'One page at a time',
        message: 'Notes are attached to page text, so continuous scroll is paused while you add them.',
        tone: 'info',
      });
    }
  };

  // Text boxes for the visible page, only while the note tool is armed.
  useEffect(() => {
    if (!bytes || !annotating || tool !== 'note' || prefs.scroll) {
      setTextBoxes(null);
      setBoxesError(null);
      return;
    }
    let cancelled = false;
    setLoadingBoxes(true);
    setBoxesError(null);
    void getPageTextBoxes(bytes, pageIndex)
      .then((boxes) => {
        if (cancelled) return;
        setTextBoxes(boxes);
        if (boxes.length === 0) setBoxesError('This page has no selectable text — it is probably a scan. Use Highlight instead.');
      })
      .catch(() => {
        if (cancelled) return;
        setTextBoxes(null);
        setBoxesError('Text on this page could not be read, so notes are unavailable. Try Highlight instead.');
      })
      .finally(() => {
        if (!cancelled) setLoadingBoxes(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bytes, annotating, tool, prefs.scroll, pageIndex]);

  const addNote = () => {
    if (!selection) return;
    const text = noteDraft.trim();
    if (!text) return;
    const note: NoteAnnotation = {
      kind: 'note',
      pageIndex,
      x: selection.rect.x,
      y: selection.rect.y,
      width: selection.rect.width,
      height: selection.rect.height,
      quote: selection.quote.slice(0, 400),
      text,
    };
    setAnnotations((current) => [...current, note]);
    setSelection(null);
    setNoteDraft('');
    setNoteOpen(false);
    toast.push({ title: `Note added to page ${pageIndex + 1}`, message: 'Save markup to write it into the PDF.', tone: 'success' });
  };

  const removeNote = (index: number) => {
    setAnnotations((current) => current.filter((_, position) => position !== index));
    setViewingNote(null);
  };

  const saveMarkup = async (mode: 'annotations' | 'flatten') => {
    if (!bytes || !doc || annotations.length === 0) return;
    setSavingMarkup(true);
    try {
      const output = await applyAnnotations(bytes, annotations, {
        mode,
        fileName: doc.name.replace(/\.pdf$/i, ''),
      });
      const meta = await add({
        name: output.fileName,
        bytes: output.bytes,
        pageCount: output.pageCount,
        kind: 'output',
      });
      toast.push({
        title: mode === 'flatten' ? 'Markup flattened' : 'Markup saved',
        message: output.notes[0] ?? output.fileName,
        tone: 'success',
      });
      setSaveMarkupOpen(false);
      setAnnotating(false);
      setAnnotations([]);
      navigate(`/reader?id=${meta.id}`, { replace: true });
    } catch (caught) {
      const described = describeError(caught);
      toast.push({ title: described.title, message: described.message, tone: 'error' });
    } finally {
      setSavingMarkup(false);
    }
  };

  const copyPageText = async () => {
    if (!bytes) return;
    setCopying(true);
    try {
      const text = await getPageTextString(bytes, pageIndex);
      if (!text) {
        toast.push({ title: 'No text on this page', message: 'This page is a scan, so there are no words to copy.', tone: 'info' });
        return;
      }
      await navigator.clipboard.writeText(text);
      toast.push({ title: 'Page copied', message: `${text.length} characters from page ${pageIndex + 1}`, tone: 'success' });
    } catch {
      toast.push({ title: 'Could not copy', message: 'Clipboard access is unavailable in this WebView.', tone: 'error' });
    } finally {
      setCopying(false);
    }
  };

  const addFiles = async (files: File[]) => {
    for (const file of files) {
      try {
        const data = new Uint8Array(await file.arrayBuffer());
        const inspected = data.length > 0 ? await inspectPdf(data) : null;
        const meta = await add({ name: file.name, bytes: data, pageCount: inspected?.pageCount ?? 1 });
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
        // Repaint the progress line a few times a second, not once per page.
        if (index === 0 || index % 5 === 0 || index + 1 === total) setIndexing({ page: index + 1, total });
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

  /** Notes on the visible page, with their position in `annotations` so a pin can delete itself. */
  const pageNotes = useMemo(
    () =>
      annotations.flatMap((annotation, index) =>
        annotation.kind === 'note' && annotation.pageIndex === pageIndex ? [{ annotation, index }] : [],
      ),
    [annotations, pageIndex],
  );

  const noteToolReady = annotating && tool === 'note' && !prefs.scroll;

  const selectionOverlay =
    noteToolReady && textBoxes && textBoxes.length > 0 ? (
      <TextSelectionLayer
        pageIndex={pageIndex}
        boxes={textBoxes}
        active={!noteOpen && viewingNote === null}
        onSelect={(next) => {
          setSelection(next);
          setNoteDraft('');
          setNoteOpen(true);
        }}
        pins={pageNotes.map(({ annotation, index }) => ({
          x: annotation.x,
          y: annotation.y,
          label: `Note ${index + 1} on page ${pageIndex + 1}`,
          onPress: () => setViewingNote(index),
        }))}
      />
    ) : undefined;

  return (
    <div className="flex min-h-full flex-col" data-testid="reader-screen">
      <ScreenHeader
        title={doc?.name ?? 'Reader'}
        subtitle={
          pageCount > 0
            ? `${pluralize(pageCount, 'page')} · ${formatBytes(info?.fileSize ?? doc?.size ?? 0)} · local`
            : 'Reading locally'
        }
        onBack={back}
        testId="reader-header"
        actions={
          <>
            <IconButton
              icon="bookmark"
              label={bookmarks.length > 0 ? `Bookmarks (${bookmarks.length})` : 'Bookmarks'}
              testId="reader-bookmarks"
              disabled={!bytes}
              onClick={() => {
                setBookmarkDraft(
                  currentBookmark && currentBookmark.label !== `Page ${currentBookmark.page}`
                    ? currentBookmark.label
                    : '',
                );
                setBookmarksOpen(true);
              }}
            />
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
              icon="markup"
              label={annotating ? 'Close markup tools' : 'Mark up this page'}
              testId="reader-annotate"
              disabled={!bytes}
              onClick={() => {
                if (annotating && annotations.length > 0) {
                  // Closing markup with unsaved marks would silently drop typed notes.
                  toast.push({
                    title: `${annotations.length} unsaved mark${annotations.length === 1 ? '' : 's'}`,
                    message: 'Save markup before leaving markup mode, or they stay on this screen only.',
                    tone: 'info',
                  });
                }
                setAnnotating((current) => !current);
              }}
            />
            <IconButton
              icon="list"
              label="Table of contents"
              testId="reader-toc"
              disabled={!bytes}
              onClick={openToc}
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
            <IconButton
              icon="info"
              label="Show document metadata"
              testId="reader-info"
              disabled={!info}
              onClick={() => setMetaOpen(true)}
            />
          </>
        }
      />

      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="relative min-h-0 flex-1 overflow-hidden bg-viewport px-3 pt-3">
          <div className="relative mx-auto h-full max-w-[430px]">
            {info?.encrypted ? (
              <div
                className="mb-2 flex items-center gap-2 rounded-xl border border-warn/30 bg-warn-soft px-2.5 py-1.5"
                data-testid="reader-encrypted"
              >
                <Icon name="lock" size={12} className="text-warn" />
                <p className="text-[10.5px] text-muted">Encrypted PDF · unlock it in Protect / Unlock to edit</p>
              </div>
            ) : null}
            {error ? (
              <div className="rounded-2xl border border-danger/30 bg-danger-soft p-3 text-[12px] text-muted" data-testid="reader-error">
                {error}
              </div>
            ) : loadingDoc && !bytes ? (
              <Skeleton className="h-full min-h-[320px] rounded-2xl" testId="reader-loading" />
            ) : (
              <InlineBoundary label="This page" testId="reader-page-boundary">
                {bytes && prefs.scroll ? (
                  <ReaderScroll
                    bytes={bytes}
                    pageCount={pageCount}
                    pageSizes={pageSizes}
                    pageIndex={pageIndex}
                    zoom={zoom}
                    nightMode={prefs.night}
                    onPageChange={handleScrolledPage}
                    annotating={annotating}
                    tool={tool}
                    annotations={annotations}
                    onAddAnnotation={addAnnotation}
                  />
                ) : bytes ? (
                  <ReaderPageArea
                    bytes={bytes}
                    pageIndex={pageIndex}
                    nightMode={prefs.night}
                    zoom={zoom}
                    pan={pan}
                    overlay={selectionOverlay}
                    onZoom={(next, nextPan) => {
                      setZoom(next);
                      if (nextPan) setPan(nextPan);
                    }}
                    onResetZoom={resetZoom}
                  />
                ) : (
                  <Skeleton className="h-full min-h-[320px] rounded-2xl" />
                )}
              </InlineBoundary>
            )}

            {pageCount > 0 ? (
              <span
                className="pointer-events-none absolute right-3 top-3 rounded-full bg-ink/80 px-2 py-1 text-[10.5px] font-semibold tabular-nums text-canvas"
                data-testid="reader-page-badge"
              >
                {pageIndex + 1} / {pageCount}
              </span>
            ) : null}
          </div>
        </div>

        {bytes && pageCount > 1 ? (
          <PageRail bytes={bytes} pageCount={pageCount} pageIndex={pageIndex} onSelect={changePage} docId={doc?.id} />
        ) : null}

        <div className="sticky bottom-0 z-30 px-3 pb-[calc(env(safe-area-inset-bottom,0px)+10px)] pt-2">
          {resumed ? (
            <div className="mb-1.5 flex justify-start">
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-success/25 bg-success-soft px-2.5 py-1 text-[10.5px] font-medium text-success"
                data-testid="reader-resumed"
              >
                <Icon name="clock" size={11} />
                Opened at the last page you read
              </span>
            </div>
          ) : null}
          <div className="rounded-2xl border border-line bg-surface/95 p-2.5 shadow-lift backdrop-blur-xl">
            {annotating ? (
              <div className="mb-2 rounded-xl border border-accent/30 bg-accent-soft p-1.5" data-testid="reader-annotate-bar">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTool('highlight')}
                    aria-pressed={tool === 'highlight'}
                    data-testid="reader-tool-highlight"
                    className={`flex min-h-[48px] flex-1 items-center justify-center gap-1 rounded-lg text-[11.5px] font-semibold ${
                      tool === 'highlight' ? 'bg-accent text-white' : 'text-accentink'
                    }`}
                  >
                    <Icon name="markup" size={15} /> Highlight
                  </button>
                  <button
                    type="button"
                    onClick={() => setTool('ink')}
                    aria-pressed={tool === 'ink'}
                    data-testid="reader-tool-ink"
                    className={`flex min-h-[48px] flex-1 items-center justify-center gap-1 rounded-lg text-[11.5px] font-semibold ${
                      tool === 'ink' ? 'bg-accent text-white' : 'text-accentink'
                    }`}
                  >
                    <Icon name="sign" size={15} /> Draw
                  </button>
                  <button
                    type="button"
                    onClick={chooseNoteTool}
                    aria-pressed={tool === 'note'}
                    data-testid="reader-tool-note"
                    className={`flex min-h-[48px] flex-1 items-center justify-center gap-1 rounded-lg text-[11.5px] font-semibold ${
                      tool === 'note' ? 'bg-accent text-white' : 'text-accentink'
                    }`}
                  >
                    <Icon name="pin" size={15} /> Note
                  </button>
                  <button
                    type="button"
                    onClick={undoAnnotation}
                    disabled={annotations.length === 0}
                    aria-label="Undo the last mark"
                    data-testid="reader-annotate-undo"
                    className="flex h-12 w-12 items-center justify-center rounded-lg text-accentink disabled:opacity-35"
                  >
                    <Icon name="undo" size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSaveMarkupOpen(true)}
                    disabled={annotations.length === 0}
                    aria-label="Save markup"
                    data-testid="reader-annotate-save"
                    className="flex h-12 shrink-0 items-center justify-center rounded-lg bg-ink px-3 text-[11.5px] font-semibold text-canvas disabled:opacity-35"
                  >
                    Save · {annotations.length}
                  </button>
                </div>
                <p className="mt-1 px-1 text-[10px] text-muted" data-testid="reader-annotate-hint">
                  {tool === 'note'
                    ? 'Note mode: drag across the words you want to comment on, then type the note.'
                    : tool === 'ink'
                      ? 'Draw mode: scrolling is paused. Draw on the page, then save.'
                      : 'Highlight mode: scrolling is paused. Drag over an area, then save.'}
                </p>
                {tool === 'note' && loadingBoxes ? (
                  <p className="mt-1 px-1 text-[10px] text-muted" data-testid="reader-text-loading">
                    Reading the page text…
                  </p>
                ) : null}
                {tool === 'note' && boxesError ? (
                  <p className="mt-1 px-1 text-[10px] text-warn" data-testid="reader-text-error">
                    {boxesError}
                  </p>
                ) : null}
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

            <div className="mt-1.5 grid grid-cols-5 gap-1 border-t border-line pt-1.5">
              <button
                type="button"
                onClick={() => setZoom((value) => clamp(value - 0.5, MIN_ZOOM, MAX_ZOOM))}
                disabled={zoom <= MIN_ZOOM}
                aria-label="Zoom out"
                data-testid="reader-zoom-out"
                className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-lg text-ink disabled:opacity-30"
              >
                <Icon name="zoom" size={17} />
                <span className="tnum text-[10px] font-semibold text-muted" data-testid="reader-zoom-level">
                  {Math.round(zoom * 100)}%
                </span>
              </button>
              <button
                type="button"
                onClick={() => setZoom((value) => clamp(value + 0.5, MIN_ZOOM, MAX_ZOOM))}
                disabled={zoom >= MAX_ZOOM}
                aria-label="Zoom in"
                data-testid="reader-zoom-in"
                className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-lg text-ink disabled:opacity-30"
              >
                <Icon name="plus" size={17} />
                <span className="text-[10px] font-semibold text-muted">Zoom</span>
              </button>
              <button
                type="button"
                onClick={resetZoom}
                aria-label="Fit page to screen"
                data-testid="reader-fit"
                className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-lg text-ink"
              >
                <Icon name="organize" size={17} />
                <span className="text-[10px] font-semibold text-muted">Fit</span>
              </button>
              <button
                type="button"
                onClick={() => setReadingPrefs({ night: !prefs.night })}
                aria-pressed={prefs.night}
                aria-label={prefs.night ? 'Turn night mode off' : 'Turn night mode on'}
                data-testid="reader-night"
                className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-lg text-ink"
              >
                <Icon name={prefs.night ? 'sun' : 'moon'} size={17} />
                <span className="text-[10px] font-semibold text-muted">Night</span>
              </button>
              <button
                type="button"
                onClick={() => setPagesOpen(true)}
                disabled={pageCount === 0}
                aria-label="Jump to a page"
                data-testid="reader-pages"
                className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-lg text-ink disabled:opacity-30"
              >
                <Icon name="files" size={17} />
                <span className="text-[10px] font-semibold text-muted">Pages</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <Sheet open={pagesOpen} onClose={() => setPagesOpen(false)} label="Jump to a page" testId="reader-pages-sheet">
        <div className="px-4 pt-2">
          <p className="text-title text-ink">Jump to a page</p>
          <p className="mt-0.5 text-meta text-muted">
            {pageCount} pages · tap a thumbnail to open it
          </p>
          <div className="mt-3 grid max-h-[52vh] grid-cols-3 gap-2.5 overflow-y-auto pb-3" data-testid="reader-pages-grid">
            {Array.from({ length: pageCount }, (_, index) => (
              <PageThumb
                key={index}
                bytes={bytes}
                pageIndex={index}
                targetWidth={96}
                selected={index === pageIndex}
                docId={doc?.id}
                onPress={() => {
                  changePage(index);
                  setPagesOpen(false);
                }}
                testId={`reader-page-thumb-${index}`}
                label={`Open page ${index + 1}${bookmarkedPages.has(index + 1) ? ' (bookmarked)' : ''}`}
                overlay={
                  bookmarkedPages.has(index + 1) ? (
                    <span
                      className="pointer-events-none absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-white shadow-sm"
                      aria-hidden="true"
                    >
                      <Icon name="bookmark" size={9} strokeWidth={3} />
                    </span>
                  ) : undefined
                }
                badge={
                  <span className="rounded-full bg-ink/75 px-1.5 py-[1px] text-[9px] font-semibold tabular-nums text-canvas">
                    {index + 1}
                  </span>
                }
              />
            ))}
          </div>
        </div>
      </Sheet>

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

      <Sheet
        open={noteOpen}
        onClose={() => {
          setNoteOpen(false);
          setSelection(null);
        }}
        label="Add a note"
        testId="reader-note-sheet"
        footer={
          <div className="flex gap-2">
            <Button
              label="Cancel"
              variant="secondary"
              size="md"
              testId="reader-note-cancel"
              onClick={() => {
                setNoteOpen(false);
                setSelection(null);
              }}
            />
            <Button
              label="Save note"
              icon="check"
              size="md"
              fullWidth
              testId="reader-note-save"
              disabled={noteDraft.trim().length === 0}
              onClick={addNote}
            />
          </div>
        }
      >
        <div className="px-5 pt-2">
          <p className="text-title text-ink">Add a note</p>
          <p className="mt-0.5 text-meta text-muted">Page {pageIndex + 1} · saved as a standard PDF comment</p>
          {selection ? (
            <blockquote
              className="mt-3 max-h-[96px] overflow-y-auto rounded-xl border-l-2 border-accent bg-accent-soft px-3 py-2 text-[11.5px] leading-[16px] text-accentink"
              data-testid="reader-note-quote"
            >
              {selection.quote}
            </blockquote>
          ) : null}
          <label className="mt-3 block text-[11.5px] font-medium text-muted" htmlFor="reader-note-input">
            Your note
          </label>
          <textarea
            id="reader-note-input"
            data-testid="reader-note-input"
            value={noteDraft}
            onChange={(event) => setNoteDraft(event.target.value)}
            rows={4}
            maxLength={2000}
            placeholder="What should a reader know about this passage?"
            className="mt-1 w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 text-[13px] leading-[18px] text-ink outline-none focus:border-accent"
          />
          <p className="mt-1 text-[10px] text-muted">{noteDraft.trim().length}/2000 · stays on this phone until you save</p>
          <div className="pb-2" />
        </div>
      </Sheet>

      <Sheet
        open={viewingNote !== null}
        onClose={() => setViewingNote(null)}
        label="Note"
        testId="reader-note-view"
        footer={
          <div className="flex gap-2">
            <Button
              label="Delete note"
              icon="trash"
              variant="danger"
              size="md"
              testId="reader-note-delete"
              onClick={() => {
                if (viewingNote !== null) removeNote(viewingNote);
              }}
            />
            <Button label="Close" variant="secondary" size="md" fullWidth testId="reader-note-close" onClick={() => setViewingNote(null)} />
          </div>
        }
      >
        <div className="px-5 pt-2">
          {viewingNote !== null && annotations[viewingNote]?.kind === 'note' ? (
            (() => {
              const note = annotations[viewingNote] as NoteAnnotation;
              return (
                <>
                  <p className="text-title text-ink">Note on page {note.pageIndex + 1}</p>
                  <blockquote className="mt-2 max-h-[96px] overflow-y-auto rounded-xl border-l-2 border-accent bg-accent-soft px-3 py-2 text-[11.5px] leading-[16px] text-accentink">
                    {note.quote}
                  </blockquote>
                  <p className="mt-3 whitespace-pre-wrap text-[13px] leading-[19px] text-ink" data-testid="reader-note-body">
                    {note.text}
                  </p>
                  <div className="pb-2" />
                </>
              );
            })()
          ) : (
            <div className="pb-4" />
          )}
        </div>
      </Sheet>

      <Sheet open={saveMarkupOpen} onClose={() => setSaveMarkupOpen(false)} label="Save markup" testId="reader-save-markup-sheet">
        <div className="px-5 pt-2">
          <p className="text-title text-ink">Save markup</p>
          <p className="mt-0.5 text-meta text-muted">
            {annotations.length} mark{annotations.length === 1 ? '' : 's'} on this document
          </p>
          <div className="mt-4 space-y-2">
            <Button
              label="Keep as PDF annotations"
              icon="markup"
              size="md"
              fullWidth
              loading={savingMarkup}
              testId="reader-save-annotations"
              onClick={() => void saveMarkup('annotations')}
            />
            <p className="px-1 text-[10.5px] leading-[14px] text-muted">
              Editable later, and Adobe / Xodo / Preview show them as normal markup.
            </p>
            <Button
              label="Flatten into the page"
              icon="compress"
              variant="secondary"
              size="md"
              fullWidth
              loading={savingMarkup}
              testId="reader-save-flatten"
              onClick={() => void saveMarkup('flatten')}
            />
            <p className="px-1 text-[10.5px] leading-[14px] text-muted">
              Burned into the page: prints everywhere, but cannot be removed afterwards.
            </p>
            <Button
              label="Cancel"
              variant="ghost"
              size="md"
              fullWidth
              testId="reader-save-markup-cancel"
              onClick={() => setSaveMarkupOpen(false)}
            />
          </div>
        </div>
      </Sheet>

      <Sheet open={bookmarksOpen} onClose={() => setBookmarksOpen(false)} label="Bookmarks" testId="reader-bookmarks-sheet">
        <div className="px-5 pt-2">
          <p className="text-title text-ink">Bookmarks</p>
          <p className="mt-0.5 text-meta text-muted" data-testid="reader-bookmarks-summary">
            {bookmarks.length === 0
              ? 'Nothing saved in this document yet'
              : `${pluralize(bookmarks.length, 'bookmark')} in this document`}{' '}
            · kept on this device
          </p>

          <div className="mt-3 rounded-xl border border-line bg-surface p-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Page {currentPage}
            </p>
            <div className="mt-2">
              <Field
                label="Name this spot"
                value={bookmarkDraft}
                onChange={setBookmarkDraft}
                placeholder={currentBookmark ? currentBookmark.label : 'Optional, e.g. Chapter 4 summary'}
                testId="reader-bookmark-label"
              />
            </div>
            <div className="mt-2.5 flex gap-2">
              <Button
                label={currentBookmark ? 'Save name' : `Bookmark page ${currentPage}`}
                size="md"
                fullWidth
                testId="reader-bookmark-add"
                onClick={() => {
                  if (!id) return;
                  const saved = addBookmark(id, currentPage, bookmarkDraft);
                  refreshBookmarks();
                  setBookmarkDraft('');
                  if (saved) {
                    toast.push({
                      title: `Bookmarked page ${saved.page}`,
                      message: saved.label,
                      tone: 'success',
                    });
                  }
                }}
              />
              {currentBookmark ? (
                <Button
                  label="Remove"
                  variant="secondary"
                  size="md"
                  testId="reader-bookmark-remove"
                  onClick={() => {
                    if (!id || !currentBookmark) return;
                    removeBookmark(id, currentBookmark.id);
                    refreshBookmarks();
                    setBookmarkDraft('');
                  }}
                />
              ) : null}
            </div>
            <p className="mt-2 text-[11px] leading-4 text-muted">
              Bookmarks stay inside PageForge on this device. Nothing is written into the PDF and
              nothing is uploaded.
            </p>
          </div>

          {bookmarks.length === 0 ? (
            <div
              className="mt-4 rounded-xl border border-line bg-surface px-3 py-3 text-center"
              data-testid="reader-bookmarks-empty"
            >
              <p className="text-[12px] font-medium text-ink">No bookmarks in this document</p>
              <p className="mt-1 text-[11px] text-muted">
                Mark a page above and it comes back here even after the app is closed.
              </p>
            </div>
          ) : (
            <ul className="mt-3 max-h-[38vh] space-y-1 overflow-y-auto pb-2" data-testid="reader-bookmarks-list">
              {bookmarks.map((entry, index) => (
                <li key={entry.id} className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid={`reader-bookmark-${index}`}
                    aria-label={`Go to page ${entry.page}: ${entry.label}`}
                    onClick={() => {
                      changePage(entry.page - 1);
                      setBookmarksOpen(false);
                    }}
                    className="flex min-h-[48px] flex-1 items-center gap-2.5 rounded-xl px-2.5 py-2 text-left"
                  >
                    <span className="tnum shrink-0 rounded-md bg-accent/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-accentink">
                      p{entry.page}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink">
                      {entry.label}
                    </span>
                    {entry.page === currentPage ? (
                      <span className="shrink-0 text-[10px] font-semibold text-muted">here</span>
                    ) : null}
                  </button>
                  <IconButton
                    icon="trash"
                    size="sm"
                    label={`Delete bookmark for page ${entry.page}`}
                    testId={`reader-bookmark-delete-${index}`}
                    onClick={() => {
                      if (!id) return;
                      removeBookmark(id, entry.id);
                      refreshBookmarks();
                    }}
                  />
                </li>
              ))}
            </ul>
          )}

          <div className="mt-2 pb-2">
            <Button
              label="Close"
              variant="secondary"
              size="md"
              fullWidth
              testId="reader-bookmarks-close"
              onClick={() => setBookmarksOpen(false)}
            />
          </div>
        </div>
      </Sheet>

      <Sheet open={tocOpen} onClose={() => setTocOpen(false)} label="Table of contents" testId="reader-toc-sheet">
        <div className="px-5 pt-2">
          <p className="text-title text-ink">Table of contents</p>
          <p className="mt-0.5 text-meta text-muted">From the PDF outline · tap a chapter to jump</p>
          {outline === null ? (
            <div className="mt-3 space-y-2" data-testid="reader-toc-loading">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-3/4" />
            </div>
          ) : outline.length === 0 ? (
            <div className="mt-4 rounded-xl border border-line bg-surface px-3 py-3 text-center" data-testid="reader-toc-empty">
              <p className="text-[12px] font-medium text-ink">No outline in this PDF</p>
              <p className="mt-1 text-[11px] text-muted">Use Pages to jump by number, or Search to find text.</p>
            </div>
          ) : (
            <ul className="mt-3 max-h-[52vh] space-y-1 overflow-y-auto" data-testid="reader-toc-list">
              {outline.map((entry, index) => (
                <li key={`${entry.title}-${index}`} style={{ paddingLeft: entry.depth * 12 }}>
                  <button
                    type="button"
                    data-testid={`reader-toc-item-${index}`}
                    disabled={entry.pageIndex === null}
                    onClick={() => {
                      if (entry.pageIndex === null) return;
                      changePage(entry.pageIndex);
                      setTocOpen(false);
                    }}
                    className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left disabled:opacity-45"
                  >
                    <span className="truncate text-[12.5px] font-medium text-ink">{entry.title}</span>
                    <span className="tnum shrink-0 text-[10.5px] text-muted">
                      {entry.pageIndex === null ? '—' : `p${entry.pageIndex + 1}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 pb-2">
            <Button label="Close" variant="secondary" size="md" fullWidth testId="reader-toc-close" onClick={() => setTocOpen(false)} />
          </div>
        </div>
      </Sheet>

      <Sheet
        open={metaOpen}
        onClose={() => setMetaOpen(false)}
        label="Document details"
        testId="reader-meta-sheet"
        footer={
          <Button label="Close" variant="secondary" size="md" fullWidth testId="reader-meta-close" onClick={() => setMetaOpen(false)} />
        }
      >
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
            <MetaRow
              label="Page size"
              value={info?.firstPage ? `${Math.round(info.firstPage.width)} × ${Math.round(info.firstPage.height)} pt` : '—'}
            />
            <MetaRow label="Rotation" value={info?.firstPage ? `${info.firstPage.rotation}°` : '—'} />
            <MetaRow label="Added" value={doc ? formatDate(doc.createdAt) : '—'} />
          </dl>
          <div className="mt-4 border-t border-line pt-1">
            <Toggle
              checked={prefs.scroll}
              onChange={(next) => setReadingPrefs({ scroll: next })}
              label="Continuous scroll"
              description={prefs.scroll ? 'Scroll from page to page like a document.' : 'One page per screen with prev/next.'}
              testId="reader-scroll-toggle"
            />
            <Button
              label={copying ? 'Copying…' : 'Copy this page’s text'}
              icon="files"
              variant="secondary"
              size="md"
              fullWidth
              loading={copying}
              testId="reader-copy-page"
              onClick={() => void copyPageText()}
            />
          </div>
          <div className="pb-3" />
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
  nightMode: boolean;
  zoom: number;
  pan: { x: number; y: number };
  onZoom: (zoom: number, pan?: { x: number; y: number }) => void;
  onResetZoom: () => void;
  /** Drawn exactly over the bitmap (text selection layer), never over the empty viewport. */
  overlay?: ReactNode;
}

/** Real pdf.js page render with two-finger pinch, drag panning and double-tap zoom. */
function ReaderPageArea({ bytes, pageIndex, nightMode, zoom, pan, onZoom, onResetZoom, overlay }: ReaderPageAreaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const dragStart = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const lastTap = useRef(0);

  // A page that cannot be decoded at reading scale is retried once at a safer scale before we
  // admit failure: very dense scans (a 139 MB textbook page) can blow past a low-end phone's
  // canvas budget, and half resolution still beats a blank page.
  const loadPage = useCallback(async () => {
    try {
      return await enqueueRender(() => renderPageImageUrl(bytes, pageIndex, { scale: 1.8, pixelRatio: 1, quality: 0.9 }));
    } catch (error) {
      console.warn('[PageForge] page render fell back to a smaller scale', pageIndex + 1, error);
      return enqueueRender(() => renderPageImageUrl(bytes, pageIndex, { scale: 1.1, pixelRatio: 1, quality: 0.82 }));
    }
  }, [bytes, pageIndex]);

  // The blob URL is released only after the next bitmap has loaded, so a fast page flip can never
  // revoke the URL a live <img> is still pointing at (that is what produced `<img alt="Page 118">`).
  const page = useBlobImage(loadPage, [loadPage]);
  const { src, pending, failed } = page;

  // The overlay must sit on the bitmap, not on the letterboxed container: measure the rendered
  // <img> box (transform included) and reuse it, so selection geometry lines up even when zoomed.
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [frame, setFrame] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container) {
      setFrame(null);
      return;
    }
    const containerBox = container.getBoundingClientRect();
    const image = imageRef.current;
    const imageBox = image?.getBoundingClientRect();
    if (imageBox && imageBox.width >= 8 && imageBox.height >= 8) {
      setFrame({
        left: imageBox.left - containerBox.left,
        top: imageBox.top - containerBox.top,
        width: imageBox.width,
        height: imageBox.height,
      });
      return;
    }
    // No bitmap (still rendering, or the page failed): fall back to the page viewport. Text is
    // still selectable there, which is exactly when a note is the only thing a reader can do.
    if (containerBox.width >= 8 && containerBox.height >= 8) {
      setFrame({ left: 0, top: 0, width: containerBox.width, height: containerBox.height });
      return;
    }
    setFrame(null);
  }, []);

  useLayoutEffect(() => {
    measure();
  }, [measure, src, zoom, pan.x, pan.y, Boolean(overlay)]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(container);
    return () => observer.disconnect();
  }, [measure]);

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
          <p className="text-[11.5px] text-muted">
            Page {pageIndex + 1} could not be rendered. It may use unsupported features.
          </p>
          <button
            type="button"
            onClick={page.retry}
            data-testid="reader-page-retry"
            className="mt-1 flex h-12 items-center justify-center rounded-xl border border-line bg-card px-4 text-[12px] font-semibold text-ink"
          >
            Try this page again
          </button>
        </div>
      ) : src ? (
        <motion.img
          ref={imageRef}
          key={`${pageIndex}-${src.slice(-16)}`}
          src={src}
          alt={`Page ${pageIndex + 1}`}
          draggable={false}
          onLoad={page.onImageLoad}
          onError={page.onImageError}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="max-h-full max-w-full select-none rounded-md bg-white shadow-lift"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transition: pinch.current ? 'none' : 'transform 120ms ease-out',
            opacity: pending ? 0.55 : 1,
            filter: nightMode ? 'invert(1) hue-rotate(180deg)' : undefined,
          }}
        />
      ) : (
        <Skeleton className="h-full w-[70%] max-w-[280px] rounded-xl" testId="reader-page-skeleton" />
      )}
      {overlay && frame ? (
        <div
          className="absolute"
          style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}
          data-testid="reader-page-overlay"
        >
          {overlay}
        </div>
      ) : null}
      <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/45 px-2.5 py-1 text-[9.5px] font-medium text-white/80 backdrop-blur">
        {pending && src ? `Rendering page ${pageIndex + 1}…` : 'Pinch or double-tap to zoom'}
      </span>
    </div>
  );
}

/**
 * Horizontal page rail — approved Reader design (option N). Only a window around the
 * current page is rendered, so a 300-page document never queues 300 pdf.js renders.
 */
function PageRail({
  bytes,
  pageCount,
  pageIndex,
  onSelect,
  docId,
}: {
  bytes: Uint8Array;
  pageCount: number;
  pageIndex: number;
  onSelect: (index: number) => void;
  /** Library id: page previews are cached per document so scrolling the rail stays instant. */
  docId?: string;
}) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const windowSize = 7;
  const first = pageCount <= 40 ? 0 : Math.max(0, Math.min(pageIndex - 3, pageCount - windowSize));
  const last = pageCount <= 40 ? pageCount - 1 : Math.min(pageCount - 1, first + windowSize - 1);
  const pages = Array.from({ length: last - first + 1 }, (_, offset) => first + offset);

  useEffect(() => {
    const node = stripRef.current?.querySelector<HTMLElement>(`[data-page-index="${pageIndex}"]`);
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
  }, [pageIndex]);

  return (
    <div className="border-t border-line/60 bg-canvas px-3 py-2" data-testid="reader-thumbs">
      <div
        ref={stripRef}
        className="flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label="Page thumbnails"
      >
        {pages.map((index) => (
          <button
            key={index}
            type="button"
            role="tab"
            aria-selected={index === pageIndex}
            aria-label={`Go to page ${index + 1}`}
            data-page-index={index}
            data-testid={`reader-thumb-${index}`}
            onClick={() => onSelect(index)}
            className="flex shrink-0 flex-col items-center gap-1"
          >
            <span
              className={`block w-10 transition-transform duration-200 ${
                index === pageIndex ? 'scale-105 rounded-lg ring-2 ring-accent' : 'scale-100'
              }`}
            >
              <PageThumb
                bytes={bytes}
                pageIndex={index}
                targetWidth={40}
                selected={index === pageIndex}
                testId={`reader-thumb-${index}-page`}
                label={`Page ${index + 1}`}
                rounded="rounded-md"
                docId={docId}
              />
            </span>
            <span
              className={`tnum text-[9.5px] font-semibold ${
                index === pageIndex ? 'text-accentink' : 'text-muted'
              }`}
            >
              {index + 1}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Normalises the pdf-lib inspector to the shape the reader renders. */
function toQuickInfo(result: Awaited<ReturnType<typeof inspectPdf>>): QuickDocInfo {
  const first = result.pages[0];
  return {
    pageCount: result.pageCount,
    encrypted: result.encrypted,
    fileSize: result.fileSize,
    metadata: result.metadata,
    firstPage: first ? { width: first.width, height: first.height, rotation: first.rotation } : null,
  };
}

/**
 * Reads the document facts with whichever inspector answers first.
 *
 * pdf.js is the renderer we need anyway, so it wins on device; the pdf-lib inspector is the
 * safety net for odd files (and the test DOM, where the worker never starts). Neither one can
 * stall the screen: the faster promise is used and a rejection falls back to the other.
 */
async function fastDocInfo(data: Uint8Array): Promise<QuickDocInfo> {
  const viaPdfJs = inspectDocument(data);
  const viaPdfLib = inspectPdf(data).then(toQuickInfo);
  try {
    return await Promise.race([viaPdfJs, viaPdfLib]);
  } catch {
    return viaPdfLib;
  }
}
