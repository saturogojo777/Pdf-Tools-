import { motion } from 'framer-motion';
import { useState } from 'react';
import { COMPRESSION_LEVELS, COMPRESSION_PRESETS, compressPdf, type CompressResult, type CompressionLevel } from '@/engine/compress';
import { getBrowserRasterizer } from '@/engine/render';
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

export function CompressTool() {
  const { back } = useRouter();
  const selection = usePdfSelection();
  const file = selection.primary;
  const [level, setLevel] = useState<CompressionLevel>('balanced');
  const tool = useToolRun<CompressResult>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);
  const running = tool.status === 'running';

  const run = async () => {
    if (!file) return;
    const output = await tool.run(async (report) => {
      const rasterize = await getBrowserRasterizer();
      report(0.01, 'Starting on-device renderer');
      return compressPdf(file.bytes, level, { rasterize, onProgress: report, fileName: `pageforge-compressed-${level}.pdf` });
    });
    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs([file]);
    }
  };

  return (
    <ToolScreen
      title="Compress PDF"
      subtitle={file ? `${pluralize(file.pageCount, 'page')} · ${formatBytes(file.size)}` : 'Real before → after savings'}
      onBack={back}
      testId="compress-tool"
      footer={
        file ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint="Pages are re-rendered on device at the chosen quality"
          >
            <Button
              label={`Compress with ${COMPRESSION_PRESETS[level].label}`}
              icon="compress"
              size="lg"
              fullWidth
              disabled={running}
              loading={running}
              loadingLabel={tool.label || 'Compressing…'}
              testId="compress-run"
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
          <PdfPicker onFiles={selection.addFiles} testId="compress-picker" title="Choose a PDF to shrink" hint="Nothing is uploaded" />
          <SampleButton onClick={() => void selection.addSample('field-notes')} loading={selection.sampleLoading} testId="compress-sample" />
          <EmptyState
            icon="compress"
            title="Smaller files, measured honestly"
            description="Each page is re-rendered at the quality you choose. If compression cannot save space, the original is kept and you are told."
            compact
            testId="compress-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="compress-file" />

          <div role="radiogroup" aria-label="Compression level" className="space-y-2">
            {COMPRESSION_LEVELS.map((id) => {
              const preset = COMPRESSION_PRESETS[id];
              const active = id === level;
              return (
                <motion.button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={`${preset.label}: ${preset.description}`}
                  data-testid={`compress-level-${id}`}
                  onClick={() => setLevel(id)}
                  whileTap={{ scale: 0.985 }}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition-colors ${
                    active ? 'border-accent/60 bg-accent-soft' : 'border-line bg-card'
                  }`}
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                      active ? 'border-accent/40 bg-accent text-white' : 'border-line bg-surface text-muted'
                    }`}
                  >
                    <Icon name={id === 'smart' ? 'sparkles' : id === 'balanced' ? 'compress' : 'arrow-right'} size={17} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="text-[13.5px] font-semibold text-ink">{preset.label}</span>
                      <span className="tnum rounded-full border border-line bg-surface px-1.5 py-[1px] text-[9px] font-medium text-muted">
                        {preset.dpi} DPI · q{Math.round(preset.quality * 100)}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-[15px] text-muted">{preset.description}</span>
                  </span>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                      active ? 'border-accent bg-accent text-white' : 'border-line'
                    }`}
                    aria-hidden="true"
                  >
                    {active ? <Icon name="check" size={12} strokeWidth={3} /> : null}
                  </span>
                </motion.button>
              );
            })}
          </div>

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

          <div className="rounded-2xl border border-line bg-surface p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-muted">Current file</span>
              <span className="tnum text-[12px] font-semibold text-ink">{formatBytes(file.size)}</span>
            </div>
            <div className="mt-2 flex items-center gap-2 text-[10.5px] leading-[15px] text-muted">
              <Icon name="info" size={12} className="shrink-0" />
              Text becomes an image at the selected quality — the right trade-off for sharing, not for archiving.
            </div>
          </div>
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={tool.result?.fellBackToOriginal ? 'Already optimized' : 'Compression complete'}
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        beforeSize={tool.result?.beforeSize}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        onPreview={tool.result ? () => void actions.preview(tool.result as CompressResult) : undefined}
        saveLabel="Save compressed PDF"
      />
    </ToolScreen>
  );
}
