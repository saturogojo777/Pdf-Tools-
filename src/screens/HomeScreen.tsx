import { motion } from 'framer-motion';
import { useMemo, useRef, useState } from 'react';
import { inspectPdf } from '@/engine/inspect';
import { describeError } from '@/engine/errors';
import { createSamplePdf } from '@/engine/sample';
import { formatBytes, formatDate, pluralize } from '@/lib/format';
import { listContainer, listItem } from '@/lib/motion';
import { getProgress, resumeTarget } from '@/lib/progress';
import { listAllBookmarks } from '@/lib/bookmarks';
import { useLibrary } from '@/state/library';
import { useRouter } from '@/state/router';
import { useTheme } from '@/state/theme';
import { useToast } from '@/state/toast';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Controls';
import { FileRow } from '@/components/ui/FileRow';
import { Icon } from '@/components/ui/Icon';
import { ToolCard } from '@/components/ui/ToolCard';
import { SectionHeader } from '@/components/shell/Shell';
import { TOOLS, searchTools, type ToolDefinition } from '@/tools/registry';

/** Tools that earn a shortcut chip on the home screen. */
const CHIP_TOOLS = ['compress', 'merge', 'split', 'organize'] as const;

export function HomeScreen() {
  const { documents, loading, totalBytes, add } = useLibrary();
  const { navigate } = useRouter();
  const { theme, toggleTheme } = useTheme();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [importing, setImporting] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);

  const quickTools = TOOLS.filter((tool) => tool.featured).slice(0, 4);
  const chips = CHIP_TOOLS.map((id) => TOOLS.find((tool) => tool.id === id)).filter(
    (tool): tool is ToolDefinition => Boolean(tool),
  );
  const trimmed = query.trim();

  const toolHits = useMemo(() => (trimmed ? searchTools(trimmed, 'All') : []), [trimmed]);
  const fileHits = useMemo(() => {
    if (!trimmed) return [];
    const needle = trimmed.toLowerCase();
    return documents.filter((doc) => doc.name.toLowerCase().includes(needle)).slice(0, 8);
  }, [documents, trimmed]);

  const resume = useMemo(() => resumeTarget(documents.map((doc) => doc.id)), [documents]);
  // Bookmarks that still point at a document in the library, newest first.
  const marks = useMemo(() => {
    const ids = new Set(documents.map((doc) => doc.id));
    return listAllBookmarks()
      .filter((mark) => ids.has(mark.docId))
      .slice(0, 3)
      .map((mark) => ({ ...mark, docName: documents.find((doc) => doc.id === mark.docId)?.name ?? 'Document' }));
  }, [documents]);
  const resumeDoc = resume ? documents.find((doc) => doc.id === resume.docId) ?? null : null;
  const lastOpened = resumeDoc ?? documents[0] ?? null;
  const lastProgress = lastOpened ? getProgress(lastOpened.id) ?? resume : null;

  const importFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setImporting(true);
    let imported = 0;
    const failures: string[] = [];
    for (const file of Array.from(list)) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const inspected = await inspectPdf(bytes);
        await add({ name: file.name, bytes, pageCount: inspected.pageCount, kind: 'input' });
        imported += 1;
      } catch (error) {
        failures.push(`${file.name} — ${describeError(error).message}`);
      }
    }
    setImporting(false);
    if (imported > 0) {
      toast.push({
        title: imported === 1 ? 'PDF added' : `${imported} PDFs added`,
        message: 'Open Files to use them with any tool.',
        tone: 'success',
      });
      navigate('/files');
    }
    if (failures.length > 0) {
      toast.push({ title: 'Some files were skipped', message: failures[0] ?? 'Unsupported file.', tone: 'error' });
    }
  };

  const loadSample = async () => {
    setLoadingSample(true);
    try {
      const sample = await createSamplePdf('field-notes');
      const meta = await add({ name: sample.name, bytes: sample.bytes, pageCount: 6 });
      toast.push({ title: 'Sample ready', message: `${sample.name} added to Files`, tone: 'success' });
      navigate(`/reader?id=${meta.id}`);
    } catch {
      toast.push({ title: 'Could not create sample', message: 'Please try again.', tone: 'error' });
    } finally {
      setLoadingSample(false);
    }
  };

  const openDocument = (id: string) => navigate(`/reader?id=${id}`);

  return (
    <div className="flex min-h-full flex-col pb-4" data-testid="home-screen">
      {/* ---------- header: brand, theme, offline proof ---------- */}
      <div className="px-4 pb-3 pt-[max(env(safe-area-inset-top),14px)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-[#8B5CF6] text-white shadow-accent">
              <Icon name="page" size={18} strokeWidth={2.2} />
            </span>
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-ink">PageForge</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="flex min-h-[32px] items-center gap-1.5 rounded-full border border-success/25 bg-success-soft px-2.5 text-[11px] font-semibold text-success"
              data-testid="offline-badge"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
              Offline
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              data-testid="theme-toggle"
              className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-surface text-muted"
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
            </button>
          </div>
        </div>

        {/* ---------- search: tools + files in one field ---------- */}
        <div className="mt-3.5">
          <label className="flex h-12 items-center gap-2 rounded-full border border-line bg-surface px-3.5">
            <Icon name="search" size={16} className="shrink-0 text-muted" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Search ${TOOLS.length} tools and your files`}
              aria-label="Search tools and files"
              data-testid="home-search"
              className="h-12 w-full min-w-0 bg-transparent text-[14px] text-ink outline-none placeholder:text-muted/80 [&::-webkit-search-cancel-button]:hidden"
            />
            {trimmed.length > 0 ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                data-testid="home-search-clear"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted"
              >
                <Icon name="close" size={15} />
              </button>
            ) : null}
          </label>
        </div>

        {/* ---------- shortcut chips ---------- */}
        {!trimmed ? (
          <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-testid="home-chips">
            <button
              type="button"
              onClick={() => navigate('/tools')}
              data-testid="home-chip-all"
              className="flex min-h-[48px] shrink-0 items-center rounded-full bg-accent px-3.5 text-[12.5px] font-semibold text-white"
            >
              All {TOOLS.length}
            </button>
            {chips.map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => navigate(tool.route)}
                data-testid={`home-chip-${tool.id}`}
                className="flex min-h-[48px] shrink-0 items-center rounded-full border border-line bg-surface px-3.5 text-[12.5px] font-medium text-muted"
              >
                {tool.short}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* ---------- search results ---------- */}
      {trimmed ? (
        <div className="px-4">
          <SectionHeader title={`Tools · ${toolHits.length}`} testId="home-search-tools" />
          {toolHits.length > 0 ? (
            <div className="space-y-2">
              {toolHits.slice(0, 6).map((tool) => (
                <ToolCard key={tool.id} tool={tool} onPress={() => navigate(tool.route)} />
              ))}
            </div>
          ) : (
            <p className="rounded-2xl border border-line bg-surface px-3 py-3 text-[12px] text-muted" data-testid="home-search-no-tools">
              No tool matches “{trimmed}”.
            </p>
          )}

          <div className="mt-5">
            <SectionHeader title={`Files · ${fileHits.length}`} testId="home-search-files" />
            {fileHits.length > 0 ? (
              <div className="space-y-2">
                {fileHits.map((doc) => (
                  <FileRow
                    key={doc.id}
                    name={doc.name}
                    meta={`${pluralize(doc.pageCount, 'page')} · ${formatBytes(doc.size)}`}
                    icon={doc.kind === 'output' ? 'sparkles' : 'page'}
                    docId={doc.id}
                    docSize={doc.size}
                    onPress={() => openDocument(doc.id)}
                    testId={`home-search-file-${doc.id.slice(0, 6)}`}
                  />
                ))}
              </div>
            ) : (
              <p className="rounded-2xl border border-line bg-surface px-3 py-3 text-[12px] text-muted" data-testid="home-search-no-files">
                No file matches “{trimmed}”.
              </p>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* ---------- jump back in ---------- */}
          <div className="px-4">
            <SectionHeader
              title="Jump back in"
              testId="home-resume-section"
              action={
                documents.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => navigate('/files')}
                    data-testid="home-view-files"
                    aria-label="Open Files"
                    className="flex min-h-[48px] items-center gap-1 rounded-lg px-1.5 text-meta font-semibold text-accentink"
                  >
                    See all
                    <Icon name="chevron-right" size={13} />
                  </button>
                ) : null
              }
            />
            {lastOpened ? (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
                className="rounded-[20px] border border-accent/25 bg-surface p-3"
                data-testid="home-resume-card"
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => openDocument(lastOpened.id)}
                    aria-label={`Open ${lastOpened.name}`}
                    className="flex h-[70px] w-[54px] shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-white"
                  >
                    <span className="flex flex-col items-center gap-1 text-[9px] font-bold text-[#B42318]">
                      <Icon name="page" size={20} className="text-[#B42318]" />
                      PDF
                    </span>
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold leading-[19px] text-ink">{lastOpened.name}</p>
                    <p className="mt-0.5 text-[11.5px] leading-[16px] text-muted" data-testid="home-resume-meta">
                      {lastProgress && lastProgress.page > 1
                        ? `Page ${Math.min(lastProgress.page, lastOpened.pageCount)} of ${lastOpened.pageCount}`
                        : `${pluralize(lastOpened.pageCount, 'page')} · ${formatBytes(lastOpened.size)}`}
                    </p>
                    {lastProgress && lastProgress.page > 1 ? (
                      <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-line" aria-hidden="true">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${Math.min(100, Math.round((lastProgress.page / Math.max(1, lastOpened.pageCount)) * 100))}%` }}
                        />
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        lastProgress && lastProgress.page > 1
                          ? `/reader?id=${lastOpened.id}&page=${lastProgress.page}`
                          : `/reader?id=${lastOpened.id}`,
                      )
                    }
                    data-testid="home-resume-open"
                    className="flex min-h-[48px] shrink-0 items-center rounded-full bg-accent px-4 text-[12.5px] font-semibold text-white"
                  >
                    {lastProgress && lastProgress.page > 1 ? 'Resume' : 'Open'}
                  </button>
                </div>
              </motion.div>
            ) : loading ? (
              <div className="h-[94px] animate-pulse rounded-[20px] border border-line bg-surface/60" aria-hidden="true" />
            ) : (
              <div data-testid="home-empty">
                <EmptyState
                  icon="files"
                  title="No PDFs yet"
                  description="Import one from this device, or open the built-in sample and try all the tools instantly."
                  compact
                  action={
                    <Button
                      label={loadingSample ? 'Creating sample…' : 'Load sample PDF'}
                      icon="sparkles"
                      fullWidth
                      loading={loadingSample}
                      loadingLabel="Creating sample…"
                      testId="home-load-sample"
                      onClick={() => void loadSample()}
                    />
                  }
                />
              </div>
            )}
          </div>

          {marks.length > 0 ? (
            <div className="mt-5" data-testid="home-bookmarks">
              <SectionHeader
                title="Your bookmarks"
                testId="home-bookmarks-header"
                action={
                  <span className="tnum text-meta font-semibold text-muted" data-testid="home-bookmarks-count">
                    {pluralize(marks.length, 'mark')}
                  </span>
                }
              />
              <div className="space-y-1.5">
                {marks.map((mark, index) => (
                  <button
                    key={`${mark.docId}-${mark.id}`}
                    type="button"
                    data-testid={`home-bookmark-${index}`}
                    aria-label={`Open ${mark.docName} at page ${mark.page}: ${mark.label}`}
                    onClick={() => navigate(`/reader?id=${mark.docId}&page=${mark.page}`)}
                    className="flex min-h-[54px] w-full items-center gap-2.5 rounded-xl border border-line bg-surface px-2.5 py-1.5 text-left"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accentink">
                      <Icon name="bookmark" size={14} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-semibold leading-[17px] text-ink">
                        {mark.label}
                      </span>
                      <span className="block truncate text-[10.5px] leading-[14px] text-muted">
                        {mark.docName} · page {mark.page}
                      </span>
                    </span>
                    <Icon name="chevron-right" size={13} className="shrink-0 text-muted" />
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* ---------- tools ---------- */}
          <div className="mt-6 px-4">
            <SectionHeader
              title="Tools"
              testId="home-quick-tools"
              action={
                <button
                  type="button"
                  onClick={() => navigate('/tools')}
                  data-testid="home-all-tools"
                  aria-label={`Browse all ${TOOLS.length} tools`}
                  className="flex min-h-[48px] items-center gap-1 rounded-lg px-1.5 text-meta font-semibold text-accentink"
                >
                  All tools
                  <Icon name="chevron-right" size={13} />
                </button>
              }
            />
            <motion.div variants={listContainer} initial="initial" animate="animate" className="grid grid-cols-2 gap-2.5">
              {quickTools.map((tool) => (
                <motion.div key={tool.id} variants={listItem} className="min-w-0">
                  <ToolCard tool={tool} layout="grid" onPress={() => navigate(tool.route)} />
                </motion.div>
              ))}
            </motion.div>
          </div>

          {/* ---------- privacy footnote ---------- */}
          <div className="mt-5 px-4">
            <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2" data-testid="home-privacy-card">
              <Icon name="shield" size={13} className="shrink-0 text-success" />
              <p className="text-[10.5px] leading-[15px] text-muted">
                {pluralize(documents.length, 'file')} · {formatBytes(totalBytes)} on this phone · 0 uploaded
                {documents[0] ? ` · last added ${formatDate(documents[0].createdAt)}` : ''}
              </p>
            </div>
          </div>
        </>
      )}

      {/* ---------- pinned primary action ---------- */}
      <div className="sticky bottom-0 z-20 mt-4 border-t border-line/70 bg-canvas px-4 pb-1.5 pt-2.5">
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          className="sr-only"
          data-testid="home-import-input"
          aria-label="PDF file input"
          onChange={(event) => {
            void importFiles(event.target.files);
            event.target.value = '';
          }}
        />
        <Button
          label={importing ? 'Importing…' : 'Import a PDF'}
          icon="plus"
          size="lg"
          fullWidth
          loading={importing}
          loadingLabel="Importing…"
          testId="home-import"
          onClick={() => inputRef.current?.click()}
        />
      </div>
    </div>
  );
}
