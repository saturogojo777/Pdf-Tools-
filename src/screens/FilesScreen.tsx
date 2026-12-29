import { motion } from 'framer-motion';
import { useMemo, useState } from 'react';
import { createSamplePdf } from '@/engine/sample';
import { detectEncryption } from '@/engine/security';
import { loadPdf } from '@/engine/pdfdoc';
import { describeError } from '@/engine/errors';
import { formatBytes, formatDate, pluralize } from '@/lib/format';
import { listContainer, listItem } from '@/lib/motion';
import { useLibrary } from '@/state/library';
import { useRouter } from '@/state/router';
import { useToast } from '@/state/toast';
import { Button } from '@/components/ui/Button';
import { EmptyState, Segmented } from '@/components/ui/Controls';
import { FileRow } from '@/components/ui/FileRow';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { StatusStrip } from '@/components/ui/StatusStrip';
import { PdfPicker } from '@/components/PdfPicker';

const STORAGE_CAP = 200 * 1024 * 1024;

export function FilesScreen() {
  const { documents, totalBytes, add, remove, loading } = useLibrary();
  const { navigate } = useRouter();
  const toast = useToast();
  const [filter, setFilter] = useState<'all' | 'outputs'>('all');
  const [adding, setAdding] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);
  const [importStatus, setImportStatus] = useState<{ count: number; name: string } | null>(null);
  const [warningDismissed, setWarningDismissed] = useState(false);

  const visible = filter === 'all' ? documents : documents.filter((doc) => doc.kind === 'output');
  const pendingDoc = documents.find((doc) => doc.id === pendingDelete) ?? null;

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

  const usagePercent = Math.min(100, (totalBytes / STORAGE_CAP) * 100);

  // Approved Files design: grouped by day so long lists stay scannable.
  const groups = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const midnight = startOfToday.getTime();
    const today = visible.filter((doc) => doc.createdAt >= midnight);
    const earlier = visible.filter((doc) => doc.createdAt < midnight);
    return [
      { label: 'Today', docs: today },
      { label: 'Earlier', docs: earlier },
    ].filter((group) => group.docs.length > 0);
  }, [visible]);

  return (
    <div className="pb-6" data-testid="files-screen">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-canvas/90 px-4 pb-2.5 pt-[max(env(safe-area-inset-top),16px)] backdrop-blur-xl">
        <div className="flex items-baseline justify-between">
          <h1 className="text-[27px] font-semibold tracking-[-0.028em] text-ink">Files</h1>
          <span className="tnum text-meta text-muted">{pluralize(documents.length, 'file')}</span>
        </div>
        <div className="mt-3 flex items-center gap-2.5 rounded-2xl border border-line bg-surface p-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-card text-accent">
            <Icon name="files" size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between">
              <p className="text-[12.5px] font-semibold text-ink">On-device storage</p>
              <p className="tnum text-[11px] text-muted">{formatBytes(totalBytes)}</p>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line/70" role="img" aria-label={`${Math.round(usagePercent)}% of local storage budget used`}>
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-accent to-[#818CF8]"
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(2, usagePercent)}%` }}
                transition={{ duration: 0.5, ease: 'easeOut' }}
              />
            </div>
          </div>
        </div>
      </header>

      <div className="px-4 pt-3">
        {/* Approved inline status strips — the space is reserved above the list, never over it. */}
        {usagePercent >= 80 && !warningDismissed ? (
          <div className="mb-2.5">
            <StatusStrip
              tone="warn"
              title="Storage almost full"
              detail={`${formatBytes(totalBytes)} of ${formatBytes(STORAGE_CAP)} used. Delete old files to keep room for new exports.`}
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
        <PdfPicker
          onFiles={handleFiles}
          multiple
          disabled={adding}
          testId="files-add"
          title={adding ? 'Reading PDFs…' : 'Add PDFs to this device'}
          hint="Stored locally · never uploaded"
          compact
        />

        <div className="mt-3">
          <Segmented
            options={[
              { value: 'all', label: `All ${documents.length}` },
              { value: 'outputs', label: 'Created here' },
            ]}
            value={filter}
            onChange={setFilter}
            testId="files-filter"
            ariaLabel="Filter files"
            compact
          />
        </div>

        <div className="mt-3">
          {visible.length > 0 ? (
            <motion.div variants={listContainer} initial="initial" animate="animate" className="space-y-2">
              {groups.map((group) => (
                <div key={group.label} className="space-y-2">
                  <p className="px-0.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-muted">
                    {group.label}
                  </p>
                  {group.docs.map((doc) => (
                <motion.div key={doc.id} variants={listItem}>
                  <FileRow
                    name={doc.name}
                    meta={`${pluralize(doc.pageCount, 'page')} · ${formatBytes(doc.size)} · ${formatDate(doc.createdAt)}`}
                    icon={doc.kind === 'output' ? 'sparkles' : 'page'}
                    badge={
                      doc.kind === 'output' ? (
                        <span className="rounded-full border border-success/25 bg-success-soft px-1.5 py-[1px] text-[9px] font-semibold uppercase tracking-[0.05em] text-success">
                          Output
                        </span>
                      ) : null
                    }
                    onPress={() => navigate(`/reader?id=${doc.id}`)}
                    testId={`file-row-${doc.id.slice(0, 6)}`}
                    actions={
                      <button
                        type="button"
                        onClick={() => setPendingDelete(doc.id)}
                        aria-label={`Delete ${doc.name}`}
                        data-testid={`file-delete-${doc.id.slice(0, 6)}`}
                        className="flex h-11 w-11 items-center justify-center rounded-xl text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    }
                  />
                </motion.div>
                  ))}
                </div>
              ))}
            </motion.div>
          ) : loading ? (
            <div className="space-y-2" aria-hidden="true">
              <div className="h-[64px] animate-pulse rounded-2xl border border-line bg-surface/60" />
              <div className="h-[64px] animate-pulse rounded-2xl border border-line bg-surface/60" />
            </div>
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
        </div>

        <p className="mt-4 flex items-center justify-center gap-1.5 text-[10.5px] text-muted">
          <Icon name="lock" size={12} />
          Files are kept in private app storage
        </p>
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
