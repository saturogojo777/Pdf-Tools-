import { useState } from 'react';
import { repairPdf, type RepairResult } from '@/engine/repair';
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
import { ErrorBanner, FileSummary, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

export function RepairTool() {
  const { back } = useRouter();
  const selection = usePdfSelection({ maxFiles: 1, allowEncrypted: true });
  const file = selection.primary;
  const tool = useToolRun<RepairResult>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);
  const running = tool.status === 'running';
  const result = tool.result;

  const run = async () => {
    if (!file) return;
    const output = await tool.run(async (report) => {
      report(0.01, 'Opening the damaged file');
      return repairPdf(file.bytes, { onProgress: report, fileName: `${file.name.replace(/\.pdf$/i, '')}-repaired.pdf` });
    });
    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs([file]);
    }
  };

  return (
    <ToolScreen
      title="Repair PDF"
      subtitle={file ? `${pluralize(file.pageCount, 'page')} · ${file.name}` : 'Rebuild a broken file'}
      onBack={back}
      testId="repair-tool"
      footer={
        file ? (
          <ToolFooter running={running} progress={tool.progress} label={tool.label} hint="A clean copy is written; the original is untouched">
            <Button
              label="Repair this PDF"
              icon="shield"
              size="lg"
              fullWidth
              disabled={running}
              loading={running}
              loadingLabel={tool.label || 'Repairing…'}
              testId="repair-run"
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
          <PdfPicker onFiles={selection.addFiles} testId="repair-picker" title="Choose the damaged PDF" hint="It stays on this device" />
          <SampleButton onClick={() => void selection.addSample('field-notes')} loading={selection.sampleLoading} testId="repair-sample" />
          <EmptyState
            icon="shield"
            title="Files that refuse to open"
            description="PageForge re-reads the file tolerantly and rebuilds the cross-reference table. If the pages themselves are gone, it tells you honestly instead of pretending."
            compact
            testId="repair-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="repair-file" />

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

          {result ? (
            <div className="space-y-2 rounded-2xl border border-line bg-surface p-3" data-testid="repair-outcome">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-success/15 text-success">
                  <Icon name="check" size={14} />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-ink">
                    {result.fellBackToOriginal ? 'Structure was already intact' : 'File rebuilt'}
                  </p>
                  <p className="text-[11px] text-muted">
                    {pluralize(result.pageCount, 'page')} · {formatBytes(result.beforeSize)} → {formatBytes(result.afterSize)}
                  </p>
                </div>
              </div>
              <ul className="space-y-1 pl-9">
                {result.notes.map((note) => (
                  <li key={note} className="text-[10.5px] leading-[15px] text-muted">
                    {note}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <EmptyState
              icon="shield"
              title="Nothing changed yet"
              description="Repair writes a clean copy next to the original. Encrypted files are handled structurally only — no password is guessed."
              compact
              testId="repair-idle"
            />
          )}
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Repair finished"
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        beforeSize={tool.result?.beforeSize}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        onPreview={
          tool.result
            ? () => {
                void actions.preview(tool.result!);
                setSheetOpen(false);
              }
            : undefined
        }
        saveLabel="Save repaired PDF"
      />
    </ToolScreen>
  );
}
