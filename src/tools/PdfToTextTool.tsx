import { useState } from 'react';
import { PdfToolError } from '@/engine/errors';
import type { ToolOutput } from '@/engine/types';
import { extractPdfText, type ExtractedText } from '@/engine/textExtract';
import { pluralize } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { useToast } from '@/state/toast';
import { Button } from '@/components/ui/Button';
import { EmptyState, Toggle } from '@/components/ui/Controls';
import { Icon } from '@/components/ui/Icon';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, FileSummary, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

const PREVIEW_CHARS = 1200;

/** Turns the page text pdf.js reads into .txt bytes (UTF-8, no BOM). */
function textToBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function PdfToTextTool() {
  const { back } = useRouter();
  const selection = usePdfSelection({ maxFiles: 1 });
  const file = selection.primary;
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const toast = useToast();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pageMarkers, setPageMarkers] = useState(true);
  const [copying, setCopying] = useState(false);
  const extracted = tool.result as (ToolOutput & Partial<ExtractedText>) | null;
  const running = tool.status === 'running';

  const run = async () => {
    if (!file) return;
    const output = await tool.run(async (report) => {
      const result = await extractPdfText(file.bytes, { pageMarkers, onProgress: report });
      if (result.characters === 0) {
        // Scanned PDFs have no text layer: say so instead of saving an empty file.
        throw new PdfToolError('NO_TEXT');
      }
      const bytes = textToBytes(result.text);
      return {
        bytes,
        fileName: `${file.name.replace(/\.pdf$/i, '')}.txt`,
        mimeType: 'text/plain',
        size: bytes.byteLength,
        pageCount: result.pages,
        notes: [
          `${pluralize(result.words, 'word')} from ${pluralize(result.pages, 'page')}`,
          result.hasEmptyPages
            ? `${result.emptyPages.length} page${result.emptyPages.length === 1 ? '' : 's'} had no text (scanned image)`
            : 'Every page had a text layer',
        ],
        metrics: { words: result.words, characters: result.characters },
      } satisfies ToolOutput;
    });
    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs([file]);
    }
  };

  const copy = async () => {
    if (!tool.result) return;
    setCopying(true);
    try {
      const text = new TextDecoder().decode(tool.result.bytes);
      await navigator.clipboard.writeText(text);
      toast.push({ title: 'Text copied', message: `${formatCount(tool.result.size)} of plain text`, tone: 'success' });
    } catch {
      toast.push({ title: 'Copy is blocked here', message: 'Save the .txt file instead.', tone: 'info' });
    } finally {
      setCopying(false);
    }
  };

  const preview = tool.result ? new TextDecoder().decode(tool.result.bytes).slice(0, PREVIEW_CHARS) : '';

  return (
    <ToolScreen
      title="PDF to Text"
      subtitle={file ? `${pluralize(file.pageCount, 'page')} · ${file.name}` : 'Plain .txt, no uploads'}
      onBack={back}
      testId="pdf-to-text-tool"
      footer={
        file ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint="Text is read from the PDF's own text layer"
          >
            <Button
              label="Extract text"
              icon="page"
              size="lg"
              fullWidth
              disabled={running}
              loading={running}
              loadingLabel={tool.label || 'Reading…'}
              testId="pdf-to-text-run"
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
          <PdfPicker onFiles={selection.addFiles} testId="pdf-to-text-picker" title="Choose a PDF" hint="Read its text layer" />
          <SampleButton onClick={() => void selection.addSample('invoice')} loading={selection.sampleLoading} testId="pdf-to-text-sample" />
          <EmptyState
            icon="page"
            title="Words out, formatting kept"
            description="Select a PDF and PageForge copies its text layer into a .txt file. Scanned pages without text are reported, not guessed."
            compact
            testId="pdf-to-text-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="pdf-to-text-file" />

          <div className="rounded-2xl border border-line bg-surface p-3">
            <Toggle
              checked={pageMarkers}
              onChange={setPageMarkers}
              label="Page markers"
              description="Adds a “--- Page 3 ---” line before each page"
              testId="pdf-to-text-markers"
            />
          </div>

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

          {extracted ? (
            <div className="rounded-2xl border border-line bg-surface p-3">
              <div className="mb-1.5 flex items-center justify-between">
                <p className="text-[12px] font-medium text-ink">Preview</p>
                <p className="tnum text-[11px] text-muted">{formatCount(extracted.characters ?? 0)} chars</p>
              </div>
              <pre
                data-testid="pdf-to-text-preview"
                className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-canvas p-2.5 text-[11.5px] leading-[17px] text-ink"
              >
                {preview}
                {preview.length === PREVIEW_CHARS ? '\n…' : ''}
              </pre>
              <div className="mt-2 flex gap-2">
                <Button label="Copy all" icon="page" variant="secondary" size="sm" fullWidth loading={copying} testId="pdf-to-text-copy" onClick={() => void copy()} />
                <Button label="Save .txt" icon="download" size="sm" fullWidth testId="pdf-to-text-save" onClick={() => void actions.save(tool.result as ToolOutput)} />
              </div>
            </div>
          ) : null}

          <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2">
            <Icon name="info" size={13} className="mt-[2px] shrink-0 text-muted" />
            <p className="text-[10.5px] leading-[15px] text-muted">
              A scanned page is a picture, so it has no text to read. PageForge lists those pages instead of inventing words.
            </p>
          </div>
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Text extracted"
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        saveLabel="Save .txt file"
      />
    </ToolScreen>
  );
}

function formatCount(value: number): string {
  return new Intl.NumberFormat('en').format(value);
}
