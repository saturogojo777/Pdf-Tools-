import { motion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import { createSamplePdf } from '@/engine/sample';
import { detectEncryption } from '@/engine/security';
import { loadPdf } from '@/engine/pdfdoc';
import { describeError } from '@/engine/errors';
import { formatBytes, formatDate, pluralize } from '@/lib/format';
import { captureThumbnail } from '@/lib/thumbStore';
import { bookmarkCounts } from '@/lib/bookmarks';
import { useStoredThumb } from '@/hooks/useStoredThumb';
import { listContainer, listItem } from '@/lib/motion';
import { useLibrary } from '@/state/library';
import { useRouter } from '@/state/router';
import { useToast } from '@/state/toast';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Controls';
import { FileRow } from '@/components/ui/FileRow';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { StatusStrip } from '@/components/ui/StatusStrip';
import { PdfPicker } from '@/components/PdfPicker';
import type { StoredDocumentMeta } from '@/lib/fileStore';

const STORAGE_CAP = 200 * 1024 * 1024;

/** Real device quota when Android reports it, otherwise the app's own budget. */
const storageLimit = (quota: number | null) => (quota && quota > 0 ? quota : STORAGE_CAP);

type Sort = 'newest' | 'name' | 'size';

const SORT_LABEL: Record<Sort, string> = {
  newest: 'Newest',
  name: 'Name',
  size: 'Size',
};

const NEXT_SORT: Record<Sort, Sort> = {
  newest: 'name',
  name: 'size',
  size: 'newest',
};

/**
 * Files — approved option I: a lean stacked header (search + one slim storage line),
 * filter chips with a sort toggle, then day-grouped rows with real first-page previews
 * and a pinned import action in the thumb zone.
 */
export function FilesScreen() {
  const { documents, totalBytes, add, remove, loading, readBytes, storage } = useLibrary();
  // One storage read for the whole list: a per-row read of localStorage would run 20+ times a frame.
  const markCounts = useMemo(() => bookmarkCounts(documents.map((doc) => doc.id)), [documents]);
  const { navigate } = useRouter();
  const toast = useToast();
  const [filter, setFilter] = useState<'all' | 'outputs'>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('newest');
  const [adding, setAdding] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);
  const [importStatus, setImportStatus] = useState<{ count: number; name: string } | null>(null);
  const [warningDismissed, setWarningDismissed] = useState(false);

  const pendingDoc = documents.find((doc) => doc.id === pendingDelete) ?? null;
  const trimmed = query.trim();
  const outputCount = documents.filter((doc) => doc.kind === 'output').length;

  const visible = useMemo(() => {
    const base = filter === 'all' ? documents : documents.filter((doc) => doc.kind === 'output');
    const needle = trimmed.toLowerCase();
    const searched = needle ? base.filter((doc) => doc.name.toLowerCase().includes(needle)) : base;
    return [...searched].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'size') return b.size - a.size;
      return b.createdAt - a.createdAt;
    });
  }, [documents, filter, sort, trimmed]);

  const handleFiles = async (files: File[]) => {
    setAdding(true);
    let added = 0;
    for (const file of files) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (await detectEncryption(bytes)) {
          toast.push({ title: `${file.name} is locked`, message: 'Unlock it first, then import.', tone: 'error' });
          continue;
        }
        const doc = await loadPdf(bytes);
        await add({ name: file.name, bytes, pageCount: doc.getPageCount() });
        added += 1;
      } catch (error) {
        toast.push({ title: `Could not add ${file.name}`, message: describeError(error).message, tone: 'error' });
      }
    }
    setAdding(false);
    if (added > 0) {
      setImportStatus({ count: added, name: files[0]?.name ?? '' });
      toast.push({ title: added === 1 ? 'File added' : `${added} files added`, tone: 'success' });
    }
  };

  const loadSample = async () => {
    setLoadingSample(true);
    try {
      const sample = await createSamplePdf('portfolio');
      const meta = await add({ name: sample.name, bytes: sample.bytes, pageCount: 3 });
      toast.push({ title: 'Sample added', message: sample.name, tone: 'success' });
      navigate(`/reader?id=${meta.id}`);
    } catch (error) {
      toast.push({ title: 'Could not load sample', message: describeError(error).message, tone: 'error' });
    } finally {
      setLoadingSample(false);
    }
  };

  const limit = storageLimit(storage.quota);
  const usagePercent = Math.min(100, (totalBytes / limit) * 100);

  // Day-grouped so long lists stay scannable even before search is used.
  const groups = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const midnight = startOfToday.getTime();
    const yesterdayMidnight = midnight - 24 * 60 * 60 * 1000;
    const today = visible.filter((doc) => doc.createdAt >= midnight);
    const earlier = visible.filter((doc) => doc.createdAt < midnight);
    const yesterday = earlier.filter((doc) => doc.createdAt >= yesterdayMidnight);
    const older = earlier.filter((doc) => doc.createdAt < yesterdayMidnight);
    return [
      { label: 'Today', docs: today },
      { label: 'Yesterday', docs: yesterday },
      { label: 'Earlier', docs: older },
    ].filter((group) => group.docs.length > 0);
  }, [visible]);

  return (
    <div className="pb-4" data-testid="files-screen">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-canvas/90 px-4 pb-2.5 pt-[max(env(safe-area-inset-top),16px)] backdrop-blur-xl">
        <div className="flex items-baseline justify-between">
          <h1 className="text-[27px] font-semibold tracking-[-0.028em] text-ink">Files</h1>
          <span className="tnum text-meta text-muted" data-testid="files-count">
            {pluralize(documents.length, 'file')}
          </span>
        </div>

        <label className="mt-3 flex h-12 items-center gap-2 rounded-full border border-line bg-surface px-3.5 focus-within:border-accent/60">
          <Icon name="search" size={16} className="shrink-0 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by file name"
            aria-label="Search files by name"
            data-testid="files-search"
            className="h-12 w-full min-w-0 bg-transparent text-[14px] text-ink outline-none placeholder:text-muted/70 [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear file search"
              data-testid="files-search-clear"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted"
            >
              <Icon name="close" size={15} />
            </button>
          ) : null}
        </label>

        {/* One slim storage line instead of a card — the list keeps the vertical space. */}
        <div className="mt-2.5" data-testid="files-storage">
          <div className="flex items-baseline justify-between">
            <p className="text-[11px] font-medium text-muted">On-device storage</p>
            <p className="tnum text-[11px] text-muted">
              {formatBytes(totalBytes)} of {formatBytes(limit)}
            </p>
          </div>
          <div
            className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line/70"
            role="img"
            aria-label={`${Math.round(usagePercent)}% of local storage budget used`}
          >
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-accent to-[#818CF8]"
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(2, usagePercent)}%` }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
            />
          </div>
        </div>

        <div className="mt-2.5 flex items-center gap-2">
          <div
            className="-ml-0 flex flex-1 gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            role="tablist"
            aria-label="Filter files"
            data-testid="files-filter"
          >
            {([
              { value: 'all' as const, label: `All ${documents.length}` },
              { value: 'outputs' as const, label: 'Created here' },
            ]).map((option) => {
              const active = filter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(option.value)}
                  data-testid={`files-filter-${option.value}`}
                  className={`flex min-h-[48px] shrink-0 items-center rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors ${
                    active ? 'border-accent bg-accent text-white' : 'border-line bg-surface text-muted'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setSort(NEXT_SORT[sort])}
            aria-label={`Sort files by ${SORT_LABEL[sort].toLowerCase()} — tap to change`}
            data-testid="files-sort"
            className="flex min-h-[48px] shrink-0 items-center gap-1 rounded-full px-2 text-[11.5px] font-semibold text-muted"
          >
            {SORT_LABEL[sort]}
            <Icon name="chevron-right" size={13} className="rotate-90" />
          </button>
        </div>
      </header>

      <div className="px-4 pt-3">
        {storage.mode === 'memory' ? (
          <div className="mb-2.5">
            <StatusStrip
              tone="warn"
              icon="warning"
              title="Files are session-only"
              detail={
                storage.fallbackReason === 'unavailable'
                  ? 'This WebView has no on-device database, so imports live in memory and disappear when PageForge closes.'
                  : 'Android blocked on-device storage for PageForge, so imports live in memory and disappear when the app closes.'
              }
              testId="files-storage-memory"
            />
          </div>
        ) : null}
        {usagePercent >= 80 && !warningDismissed ? (
          <div className="mb-2.5">
            <StatusStrip
              tone="warn"
              title="Storage almost full"
              detail={`${formatBytes(totalBytes)} of ${formatBytes(limit)} used. Delete old files to keep room for new exports.`}
              onDismiss={() => setWarningDismissed(true)}
              testId="files-storage-warning"
            />
          </div>
        ) : null}
        {importStatus ? (
          <div className="mb-2.5">
            <StatusStrip
              tone="success"
              title={
                importStatus.count === 1
                  ? `${importStatus.name} added`
                  : `${importStatus.count} files added`
              }
              detail="Stored in private app storage · nothing was uploaded"
              onDismiss={() => setImportStatus(null)}
              testId="files-import-status"
            />
          </div>
        ) : null}

        {visible.length > 0 ? (
          <motion.div variants={listContainer} initial="initial" animate="animate" className="space-y-3">
            {groups.map((group) => (
              <div key={group.label} className="space-y-2">
                <p className="px-0.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-muted">
                  {group.label}
                </p>
                {group.docs.map((doc) => (
                  <motion.div key={doc.id} variants={listItem}>
                    <LibraryFileRow
                      doc={doc}
                      readBytes={readBytes}
                      bookmarkCount={markCounts[doc.id] ?? 0}
                      onOpen={() => navigate(`/reader?id=${doc.id}`)}
                      onDelete={() => setPendingDelete(doc.id)}
                    />
                  </motion.div>
                ))}
              </div>
            ))}
          </motion.div>
        ) : loading ? (
          <div className="space-y-2" aria-hidden="true" data-testid="files-loading">
            <div className="h-[72px] animate-pulse rounded-[18px] border border-line bg-surface/60" />
            <div className="h-[72px] animate-pulse rounded-[18px] border border-line bg-surface/60" />
            <div className="h-[72px] animate-pulse rounded-[18px] border border-line bg-surface/60" />
          </div>
        ) : trimmed.length > 0 ? (
          <EmptyState
            icon="search"
            title="No files match"
            description={`Nothing here is called “${trimmed}”. Try a shorter search or clear it.`}
            testId="files-empty"
            action={
              <Button
                label="Clear search"
                icon="close"
                variant="secondary"
                size="md"
                fullWidth
                testId="files-clear-search"
                onClick={() => setQuery('')}
              />
            }
          />
        ) : (
          <EmptyState
            icon="files"
            title={filter === 'outputs' ? 'No results yet' : 'Your files live here'}
            description={
              filter === 'outputs'
                ? 'Files you create with any tool can be kept on this device.'
                : 'Add a PDF or load the sample. Everything stays in this app’s private storage.'
            }
            testId="files-empty"
            action={
              <Button
                label="Load sample PDF"
                icon="sparkles"
                loading={loadingSample}
                loadingLabel="Creating…"
                testId="files-load-sample"
                fullWidth
                onClick={() => void loadSample()}
              />
            }
          />
        )}

        <p className="mt-4 flex items-center justify-center gap-1.5 text-[10.5px] text-muted">
          <Icon name="lock" size={12} />
          Files are kept in private app storage
          {outputCount > 0 ? <span className="tnum">· {outputCount} created here</span> : null}
        </p>
      </div>

      {/* Pinned import action, in the thumb zone like Home. */}
      <div className="sticky bottom-0 z-20 mt-3 border-t border-line/70 bg-canvas px-4 pb-1.5 pt-2.5">
        <PdfPicker
          onFiles={handleFiles}
          multiple
          disabled={adding}
          testId="files-add"
          title={adding ? 'Reading PDFs…' : 'Import PDFs'}
          hint="Stored locally · never uploaded"
          trigger={(open) => (
            <button
              type="button"
              onClick={open}
              disabled={adding}
              data-testid="files-add"
              aria-label={adding ? 'Reading PDFs' : 'Import PDFs'}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-accent text-[14px] font-semibold text-white disabled:opacity-70"
            >
              <Icon name="plus" size={17} strokeWidth={2.2} />
              {adding ? 'Reading PDFs…' : 'Import PDFs'}
            </button>
          )}
        />
      </div>

      <Sheet
        open={Boolean(pendingDoc)}
        onClose={() => setPendingDelete(null)}
        label="Remove file"
        testId="file-delete-sheet"
      >
        <div className="px-5 pt-2">
          <p className="text-title text-ink">Remove this file?</p>
          <p className="mt-1 text-meta text-muted">
            “{pendingDoc?.name}” will be deleted from this device. The original file you imported is untouched.
          </p>
          <div className="mt-4 space-y-2 pb-2">
            <Button
              label="Remove from PageForge"
              icon="trash"
              variant="danger"
              size="lg"
              fullWidth
              testId="file-delete-confirm"
              onClick={() => {
                if (pendingDoc) {
                  void remove(pendingDoc.id).then(() => toast.push({ title: 'File removed', tone: 'info' }));
                }
                setPendingDelete(null);
              }}
            />
            <Button
              label="Keep file"
              variant="ghost"
              size="md"
              fullWidth
              testId="file-delete-cancel"
              onClick={() => setPendingDelete(null)}
            />
          </div>
        </div>
      </Sheet>
    </div>
  );
}

interface LibraryFileRowProps {
  doc: StoredDocumentMeta;
  readBytes: (id: string) => Promise<Uint8Array | null>;
  /** How many bookmarks the reader left in this document, shown in the meta line. */
  bookmarkCount: number;
  onOpen: () => void;
  onDelete: () => void;
}

/**
 * Loads the stored bytes for one document so the row can show a real first-page
 * preview. Bytes are read lazily per row and the row falls back to a glyph while
 * loading, so a long library never blocks on rendering.
 */
function LibraryFileRow({ doc, readBytes, bookmarkCount, onOpen, onDelete }: LibraryFileRowProps) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  // Reading 20+ MB out of IndexedDB to draw a 40px preview is what made opening Files feel
  // stuck on big documents; those rows use the persisted thumbnail instead.
  const tooLargeForThumb = doc.size > 12 * 1024 * 1024;
  // 1) The persisted preview (written at import time) needs no pdf.js and no file read. The shared
  // hook owns the blob URL lifecycle so a deleted row can never leave a broken image behind.
  const stored = useStoredThumb(doc.id, doc.size);
  const thumbUrl = stored.url;

  useEffect(() => {
    if (tooLargeForThumb || thumbUrl) return;
    let alive = true;
    void readBytes(doc.id)
      .then((value) => {
        if (!alive || !value) return;
        setBytes(value);
        // First visit: remember the preview so the next visit is instant.
        void captureThumbnail(doc.id, value);
      })
      .catch(() => {
        /* fall back to the glyph */
      });
    return () => {
      alive = false;
    };
  }, [doc.id, readBytes, tooLargeForThumb, thumbUrl]);

  const shortId = doc.id.slice(0, 6);

  return (
    <FileRow
      name={doc.name}
      docId={doc.id}
      docSize={doc.size}
      bytes={thumbUrl ? null : bytes}
      thumbUrl={thumbUrl}
      meta={`${pluralize(doc.pageCount, 'page')} · ${formatBytes(doc.size)} · ${formatDate(doc.createdAt)}${
        bookmarkCount > 0 ? ` · ${pluralize(bookmarkCount, 'bookmark')}` : ''
      }`}
      icon={doc.kind === 'output' ? 'sparkles' : 'page'}
      badge={
        doc.kind === 'output' ? (
          <span className="rounded-full border border-success/25 bg-success-soft px-1.5 py-[1px] text-[9px] font-semibold uppercase tracking-[0.05em] text-success">
            Output
          </span>
        ) : null
      }
      onPress={onOpen}
      testId={`file-row-${shortId}`}
      actions={
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete ${doc.name}`}
          data-testid={`file-delete-${shortId}`}
          className="flex h-12 w-12 items-center justify-center rounded-xl text-muted"
        >
          <Icon name="trash" size={16} />
        </button>
      }
    />
  );
}
