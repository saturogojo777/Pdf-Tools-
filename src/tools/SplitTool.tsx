import { motion } from 'framer-motion';
import { useMemo, useRef, useState } from 'react';
import type { ToolOutput } from '@/engine/types';
import { extractPages, formatPageRanges, parsePageRanges, splitToSinglePages } from '@/engine/split';
import { zipFiles } from '@/engine/zip';
import { pluralize } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState, Field, Segmented, Stepper } from '@/components/ui/Controls';
import { Icon } from '@/components/ui/Icon';
import { PageThumb } from '@/components/ui/PageThumb';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, FileSummary, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

type Mode = 'single' | 'range' | 'custom';
type OutputMode = 'single' | 'zip';

export function SplitTool() {
  const { back } = useRouter();
  const selection = usePdfSelection();
  const file = selection.primary;
  const pageCount = file?.pageCount ?? 0;
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);

  const [mode, setMode] = useState<Mode>('single');
  const [outputMode, setOutputMode] = useState<OutputMode>('single');
  const [selected, setSelected] = useState<number[]>([]);
  const [rangeStart, setRangeStart] = useState(1);
  const [rangeEnd, setRangeEnd] = useState(1);
  const [rangeText, setRangeText] = useState('');
  const [rangeError, setRangeError] = useState<string | undefined>();

  // Initialise page selection during render, keyed by file id, so a freshly picked
  // document can never overwrite a choice the user just made.
  const lastFileId = useRef<string | undefined>(undefined);
  if (file && lastFileId.current !== file.id) {
    lastFileId.current = file.id;
    setSelected([0]);
    setRangeStart(1);
    setRangeEnd(Math.min(3, file.pageCount));
    setRangeText('1');
    setRangeError(undefined);
  }

  const rangePages = useMemo(() => {
    if (mode !== 'range') return selected;
    return Array.from({ length: Math.max(0, rangeEnd - rangeStart + 1) }, (_, index) => rangeStart - 1 + index);
  }, [mode, rangeStart, rangeEnd, selected]);

  const activePages = mode === 'range' ? rangePages : selected;
  const effectivePages = mode === 'single' ? selected.slice(0, 1) : activePages;
  const sorted = [...new Set(effectivePages)].sort((a, b) => a - b);
  const running = tool.status === 'running';

  const onPagePress = (index: number) => {
    if (mode === 'single') {
      setSelected([index]);
      return;
    }
    if (mode === 'range') {
      const page = index + 1;
      if (page < rangeStart) {
        setRangeStart(page);
      } else {
        setRangeEnd(Math.max(rangeStart, page));
      }
      return;
    }
    setSelected((current) => {
      const next = current.includes(index) ? current.filter((value) => value !== index) : [...current, index].sort((a, b) => a - b);
      setRangeText(formatPageRanges(next));
      setRangeError(undefined);
      return next;
    });
  };

  const onRangeText = (value: string) => {
    setRangeText(value);
    if (!pageCount) return;
    if (value.trim().length === 0) {
      setSelected([]);
      setRangeError(undefined);
      return;
    }
    try {
      const pages = parsePageRanges(value, pageCount);
      setSelected(pages);
      setRangeError(undefined);
    } catch {
      setRangeError('Use page numbers within this document, e.g. 1-3, 5');
    }
  };

  const resetSelectionForMode = (next: Mode) => {
    setMode(next);
    setRangeError(undefined);
    if (next === 'range') {
      setRangeStart(1);
      setRangeEnd(Math.min(3, pageCount || 1));
    }
    if (next === 'custom') {
      const initial = sorted.length > 0 ? sorted : [0];
      setSelected(initial);
      setRangeText(formatPageRanges(initial));
    }
  };

  const run = async () => {
    if (!file || rangeError) return;
    const output =
      outputMode === 'single'
        ? await tool.run((report) =>
            extractPages(file.bytes, sorted, { onProgress: report, fileName: 'pageforge-extract.pdf' }),
          )
        : await tool.run(async (report) => {
            const parts = await splitToSinglePages(file.bytes, sorted, { onProgress: report });
            const zip = await zipFiles(
              parts.map((part) => ({ name: part.fileName, bytes: part.bytes, mimeType: 'application/pdf' })),
              'pageforge-split.zip',
            );
            return {
              bytes: zip.bytes,
              fileName: zip.fileName,
              mimeType: zip.mimeType,
              size: zip.size,
              pageCount: parts.length,
              notes: [`${parts.length} single-page PDFs`, 'Packed into one ZIP archive'],
              metrics: { files: parts.length },
            } satisfies ToolOutput;
          });

    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs([file]);
    }
  };

  return (
    <ToolScreen
      title="Split & Extract"
      subtitle={file ? `${file.name} · ${pluralize(pageCount, 'page')}` : 'Select pages visually'}
      onBack={back}
      testId="split-tool"
      footer={
        file ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint={sorted.length === 0 ? 'Select at least one page' : undefined}
          >
            <Button
              label={
                outputMode === 'single'
                  ? `Extract ${pluralize(sorted.length, 'page')}`
                  : `Split into ${pluralize(sorted.length, 'file')}`
              }
              icon={outputMode === 'single' ? 'split' : 'files'}
              size="lg"
              fullWidth
              disabled={sorted.length === 0 || running || Boolean(rangeError)}
              loading={running}
              loadingLabel={tool.label || 'Working…'}
              testId="split-run"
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

      {!file ? (
        <div className="space-y-3">
          <PdfPicker onFiles={selection.addFiles} testId="split-picker" title="Choose a PDF" hint="Pages render as real thumbnails" />
          <SampleButton onClick={() => void selection.addSample('field-notes')} loading={selection.sampleLoading} testId="split-sample" />
          <EmptyState
            icon="split"
            title="Tap pages to build a selection"
            description="Extract one page, a range, or a custom set. Export as a single PDF or one file per page in a ZIP."
            compact
            testId="split-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="split-file" />

          <Segmented<Mode>
            options={[
              { value: 'single', label: 'Single' },
              { value: 'range', label: 'Range' },
              { value: 'custom', label: 'Custom' },
            ]}
            value={mode}
            onChange={resetSelectionForMode}
            testId="split-mode"
            ariaLabel="Selection mode"
            compact
          />

          {mode === 'range' ? (
            <div className="space-y-2 rounded-2xl border border-line bg-surface p-3">
              <Stepper label="From page" value={rangeStart} min={1} max={pageCount} onChange={(value) => {
                setRangeStart(value);
                setRangeEnd((current) => Math.max(current, value));
              }} testId="split-range-from" />
              <Stepper label="To page" value={rangeEnd} min={rangeStart} max={pageCount} onChange={setRangeEnd} testId="split-range-to" />
            </div>
          ) : null}

          {mode === 'custom' ? (
            <Field
              label="Pages"
              value={rangeText}
              onChange={onRangeText}
              placeholder="1-3, 5, 8"
              testId="split-custom-input"
              hint={`${pluralize(pageCount, 'page')} available`}
              error={rangeError}
              autoComplete="off"
            />
          ) : null}

          {/* Approved selection strip: live count, the chosen ranges, and both bulk actions. */}
          <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface px-2.5 py-2">
            <span
              className="tnum flex h-8 min-w-8 items-center justify-center rounded-lg border border-accent/30 bg-accent-soft px-1.5 text-[12px] font-semibold text-accentink"
              data-testid="split-selected-count"
              aria-label={`${sorted.length} pages selected`}
            >
              {sorted.length}
            </span>
            <p className="min-w-0 flex-1 truncate text-[11px] font-medium text-muted">
              {sorted.length > 0 ? formatPageRanges(sorted) : 'No pages selected'}
            </p>
            <button
              type="button"
              onClick={() => {
                const all = Array.from({ length: pageCount }, (_, index) => index);
                setSelected(all);
                setRangeText(formatPageRanges(all));
                setMode('custom');
                setRangeError(undefined);
              }}
              data-testid="split-select-all"
              aria-label="Select all pages"
              className="min-h-[48px] shrink-0 rounded-lg px-2 text-[11px] font-semibold text-accentink"
            >
              Select all
            </button>
            <button
              type="button"
              onClick={() => {
                setSelected([]);
                setRangeText('');
                setRangeError(undefined);
              }}
              disabled={sorted.length === 0}
              data-testid="split-clear"
              aria-label="Clear page selection"
              className="min-h-[48px] shrink-0 rounded-lg px-2 text-[11px] font-semibold text-muted transition-colors hover:text-ink disabled:opacity-40"
            >
              Clear
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2" data-testid="split-grid">
            {Array.from({ length: pageCount }, (_, index) => {
              const isSelected = sorted.includes(index);
              return (
                <motion.div key={index} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index, 12) * 0.02 }}>
                  <PageThumb
                    bytes={file.bytes}
                    pageIndex={index}
                    selected={isSelected}
                    dimmed={!isSelected && mode !== 'single'}
                    onPress={() => onPagePress(index)}
                    testId={`split-page-${index + 1}`}
                    label={`Page ${index + 1}${isSelected ? ', selected' : ''}`}
                    badge={
                      <span className="tnum rounded-md bg-canvas/75 px-1.5 py-[1px] text-[9px] font-semibold text-ink backdrop-blur">
                        {index + 1}
                      </span>
                    }
                  />
                </motion.div>
              );
            })}
          </div>

          <div>
            <p className="mb-1.5 text-[12px] font-medium text-ink">Output</p>
            <Segmented<OutputMode>
              options={[
                { value: 'single', label: 'One PDF', icon: 'page' },
                { value: 'zip', label: 'ZIP of pages', icon: 'files' },
              ]}
              value={outputMode}
              onChange={setOutputMode}
              testId="split-output"
              ariaLabel="Output format"
              compact
            />
          </div>

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

          <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2">
            <Icon name="info" size={13} className="mt-[2px] shrink-0 text-muted" />
            <p className="text-[10.5px] leading-[15px] text-muted">
              Pages keep their original size and rotation. Everything runs locally; the source file is never modified.
            </p>
          </div>
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={outputMode === 'single' ? 'Pages extracted' : 'Split into files'}
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        onPreview={outputMode === 'single' && tool.result ? () => void actions.preview(tool.result as ToolOutput) : undefined}
        previewLabel="Preview PDF"
        saveLabel={outputMode === 'single' ? 'Save extracted PDF' : 'Save ZIP'}
      />
    </ToolScreen>
  );
}
