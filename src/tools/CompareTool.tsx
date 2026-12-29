import { useState } from 'react';
import type { ToolOutput } from '@/engine/types';
import { comparePdfs, type CompareResult, type PageStatus } from '@/engine/compare';
import { getDocumentProxy } from '@/engine/render';
import { layoutTextItems } from '@/engine/textLayout';
import { formatBytes, pluralize } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Controls';
import { Icon } from '@/components/ui/Icon';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, FileSummary, Rejections, RunningPanel, ToolFooter, useResultActions } from './shared';

const STATUS_STYLE: Record<PageStatus, { label: string; className: string }> = {
  same: { label: 'Same', className: 'text-muted' },
  changed: { label: 'Changed', className: 'text-warning' },
  added: { label: 'Added', className: 'text-success' },
  removed: { label: 'Removed', className: 'text-danger' },
};

/** Reads a page's text through the same layout pass the PDF → Text tool uses. */
async function readPageText(bytes: Uint8Array, pageIndex: number): Promise<string> {
  const doc = await getDocumentProxy(bytes);
  const page = await doc.getPage(pageIndex + 1);
  const content = await page.getTextContent();
  const items = content.items.flatMap((item) => {
    const candidate = item as { str?: unknown; transform?: number[]; height?: number; hasEOL?: boolean };
    if (typeof candidate.str !== 'string') return [];
    return [{ str: candidate.str, transform: candidate.transform, height: candidate.height, hasEOL: candidate.hasEOL }];
  });
  page.cleanup();
  return layoutTextItems(items);
}

export function CompareTool() {
  const { back } = useRouter();
  const selection = usePdfSelection({ multiple: true, maxFiles: 2 });
  const [first, second] = selection.files;
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [result, setResult] = useState<CompareResult | null>(null);
  const running = tool.status === 'running';
  const ready = Boolean(first && second);

  const run = async () => {
    if (!first || !second) return;
    const output = await tool.run(async (report) => {
      report(0.02, 'Reading both documents');
      const comparison = await comparePdfs(first.bytes, second.bytes, { readText: readPageText, onProgress: report });
      setResult(comparison);
      const bytes = new TextEncoder().encode(comparison.report);
      return {
        bytes,
        fileName: 'pageforge-comparison.txt',
        mimeType: 'text/plain',
        size: bytes.byteLength,
        pageCount: comparison.pagesB,
        notes: comparison.notes,
        metrics: {
          changed: comparison.changed,
          added: comparison.added,
          removed: comparison.removed,
          identical: comparison.identical,
        },
      } satisfies ToolOutput;
    });
    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs([first, second]);
    }
  };

  return (
    <ToolScreen
      title="Compare PDFs"
      subtitle={ready ? `${first?.name ?? ''} vs ${second?.name ?? ''}` : 'Two files, page by page'}
      onBack={back}
      testId="compare-tool"
      footer={
        ready ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint="Page sizes and the text layer are compared on device"
          >
            <Button
              label="Compare now"
              icon="eye"
              size="lg"
              fullWidth
              disabled={running}
              loading={running}
              loadingLabel={tool.label || 'Comparing…'}
              testId="compare-run"
              onClick={() => void run()}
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

      <div className="space-y-3">
        <PdfPicker
          onFiles={selection.addFiles}
          testId="compare-picker"
          title={first ? 'Add the second PDF' : 'Choose two PDFs'}
          hint="Pick them one after another — order matters"
        />

        {selection.files.length > 0 ? (
          <div className="space-y-2">
            {selection.files.map((file, index) => (
              <div key={file.id} className="flex items-start gap-2">
                <span className="mt-2 w-4 shrink-0 text-[11px] font-semibold text-muted">{index === 0 ? 'A' : 'B'}</span>
                <div className="min-w-0 flex-1">
                  <FileSummary file={file} testId={`compare-file-${index}`} />
                </div>
                <button
                  type="button"
                  onClick={() => selection.remove(file.id)}
                  data-testid={`compare-remove-${index}`}
                  aria-label={`Remove file ${index === 0 ? 'A' : 'B'}`}
                  className="mt-1 flex h-9 w-9 items-center justify-center rounded-lg text-muted"
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon="eye"
            title="Spot what actually changed"
            description="Document A is compared against B page by page: page size, page count and the text layer. The result can be saved as a .txt report."
            compact
            testId="compare-empty"
          />
        )}

        {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

        {result ? (
          <div className="rounded-2xl border border-line bg-surface p-3" data-testid="compare-result">
            <div className="flex items-center justify-between">
              <p className="text-[12.5px] font-semibold text-ink">
                {result.identical ? 'Byte-identical files' : `${result.changed} changed · ${result.added} added · ${result.removed} removed`}
              </p>
              <p className="tnum text-[11px] text-muted">
                {formatBytes(result.sizeA)} → {formatBytes(result.sizeB)}
              </p>
            </div>
            <p className="mt-1 text-[11px] text-muted">
              {pluralize(result.pagesA, 'page')} vs {pluralize(result.pagesB, 'page')} ·{' '}
              {result.textCompared ? 'text compared' : 'structure only'}
            </p>
            <div className="mt-2 space-y-1">
              {result.rows.slice(0, 8).map((row) => (
                <div key={row.page} className="flex items-center gap-2 text-[11px]">
                  <span className="tnum w-8 shrink-0 text-muted">p{row.page}</span>
                  <span className={`w-16 shrink-0 font-semibold ${STATUS_STYLE[row.status].className}`}>
                    {STATUS_STYLE[row.status].label}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-muted">
                    {row.sizeA ?? '—'} → {row.sizeB ?? '—'}
                    {typeof row.wordsA === 'number' || typeof row.wordsB === 'number'
                      ? ` · ${row.wordsA ?? 0}/${row.wordsB ?? 0} words`
                      : ''}
                  </span>
                </div>
              ))}
              {result.rows.length > 8 ? (
                <p className="pt-1 text-[10.5px] text-muted">+{result.rows.length - 8} more pages in the report</p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Comparison ready"
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        saveLabel="Save comparison"
      />
    </ToolScreen>
  );
}
