import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import type { ToolOutput } from '@/engine/types';
import { mergePdfs } from '@/engine/merge';
import { formatBytes, pluralize } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Controls';
import { FileRow } from '@/components/ui/FileRow';
import { Icon } from '@/components/ui/Icon';
import { ReorderList } from '@/components/ui/ReorderList';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

export function MergeTool() {
  const { back } = useRouter();
  const selection = usePdfSelection({ multiple: true });
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);

  const running = tool.status === 'running';
  const fileCount = selection.files.length;

  const merge = async () => {
    const output = await tool.run((report) =>
      mergePdfs(
        selection.files.map((file) => ({ name: file.name, bytes: file.bytes })),
        { onProgress: report, fileName: 'pageforge-merged.pdf', title: `Merged document · ${fileCount} sources` },
      ),
    );
    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs(selection.files);
    }
  };

  return (
    <ToolScreen
      title="Merge PDFs"
      subtitle={`${pluralize(fileCount, 'file')} · ${pluralize(selection.totalPages, 'page')}`}
      onBack={back}
      testId="merge-tool"
      footer={
        fileCount > 0 ? (
          <ToolFooter running={running} progress={tool.progress} label={tool.label}>
            <Button
              label={`Merge ${pluralize(fileCount, 'PDF')}`}
              icon="merge"
              size="lg"
              fullWidth
              disabled={fileCount < 1 || running}
              loading={running}
              loadingLabel={tool.label || 'Merging…'}
              testId="merge-run"
              onClick={() => void merge()}
            />
          </ToolFooter>
        ) : null
      }
    >
      {selection.rejections.length > 0 ? (
        <div className="mb-3">
          <Rejections items={selection.rejections} onDismiss={() => selection.setRejections([])} />
        </div>
      ) : null}

      {tool.error ? (
        <div className="mb-3">
          <ErrorBanner error={tool.error} />
        </div>
      ) : null}

      {fileCount === 0 ? (
        <div className="space-y-3">
          <PdfPicker
            onFiles={selection.addFiles}
            multiple
            testId="merge-picker"
            title="Choose PDFs to merge"
            hint="Tap to browse · drag files here on desktop"
          >
            <div className="mt-2">
              <SampleButton onClick={() => void selection.addSamples()} loading={selection.sampleLoading} label="Load 3 sample PDFs" testId="merge-sample" />
            </div>
          </PdfPicker>
          <EmptyState
            icon="merge"
            title="Combine in the order you want"
            description="Add two or more PDFs, drag the grips to reorder, then merge. Password-protected files are rejected up front."
            compact
            testId="merge-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-2.5" data-testid="merge-summary">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accentink">
              <Icon name="merge" size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-semibold text-ink">
                {pluralize(fileCount, 'file')} → {pluralize(selection.totalPages, 'page')}
              </p>
              <p className="tnum text-[10.5px] text-muted">
                {formatBytes(selection.files.reduce((total, file) => total + file.size, 0))} total
              </p>
            </div>
            <span className="rounded-full border border-line bg-card px-2 py-1 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-muted">
              Drag to order
            </span>
          </div>

          <ReorderList
            items={selection.files}
            onReorder={selection.reorder}
            keyOf={(file) => file.id}
            testId="merge-list"
            renderItem={(file, index, handle) => (
              <motion.div layout>
                <FileRow
                  name={file.name}
                  meta={`${pluralize(file.pageCount, 'page')} · ${formatBytes(file.size)} · ${index === 0 ? 'first' : `position ${index + 1}`}`}
                  bytes={file.bytes}
                  handle={handle}
                  testId={`merge-file-${index}`}
                  actions={
                    <button
                      type="button"
                      onClick={() => selection.remove(file.id)}
                      aria-label={`Remove ${file.name}`}
                      data-testid={`merge-remove-${index}`}
                      className="flex h-12 w-12 items-center justify-center rounded-xl text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  }
                />
              </motion.div>
            )}
          />

          <AnimatePresence initial={false}>
            {running ? (
              <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <RunningPanel progress={tool.progress} label={tool.label} />
              </motion.div>
            ) : null}
          </AnimatePresence>

          <div className="grid grid-cols-2 gap-2">
            <PdfPicker
              onFiles={selection.addFiles}
              multiple
              testId="merge-add-more"
              title="Add more"
              hint="PDF only"
              compact
            />
            <button
              type="button"
              onClick={() => void selection.addSamples()}
              disabled={selection.sampleLoading}
              data-testid="merge-load-samples"
              aria-label="Load three sample PDFs"
              className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-2xl border border-line bg-surface/70 px-3 text-center transition-colors hover:border-accent/40 disabled:opacity-60"
            >
              <Icon name="sparkles" size={16} className="text-accent" />
              <span className="text-[12px] font-semibold text-ink">
                {selection.sampleLoading ? 'Creating…' : 'Load samples'}
              </span>
              <span className="text-[10px] text-muted">Field notes · invoices</span>
            </button>
          </div>
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Merge complete"
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        onPreview={tool.result ? () => void actions.preview(tool.result as ToolOutput) : undefined}
        saveLabel="Save merged PDF"
      />
    </ToolScreen>
  );
}
