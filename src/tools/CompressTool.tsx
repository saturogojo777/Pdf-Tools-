import { motion } from 'framer-motion';
import { useState } from 'react';
import { COMPRESSION_LEVELS, COMPRESSION_PRESETS, compressPdf, type CompressResult, type CompressionLevel } from '@/engine/compress';
import {
  CONDENSE_PRESETS,
  browserImageRecoder,
  browserInflate,
  browserRawRecoder,
  condensePdf,
  type CondensePreset,
  type CondenseResult,
} from '@/engine/condense';
import { getBrowserRasterizer } from '@/engine/render';
import { formatBytes, pluralize } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState, Segmented, Toggle } from '@/components/ui/Controls';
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
  // "keep-text" only re-encodes embedded photos; "rasterise" rebuilds pages as images.
  const [mode, setMode] = useState<'keep-text' | 'rasterise'>('keep-text');
  const [condensePreset, setCondensePreset] = useState<CondensePreset>('high');
  const [grayscale, setGrayscale] = useState(false);
  // Off by default: converting CMYK pages goes through a canvas round-trip, which is usually right
  // but can shift colours. The user decides, and the result sheet reports how many were converted.
  const [cmyk, setCmyk] = useState(false);
  const tool = useToolRun<CompressResult>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);
  const running = tool.status === 'running';
  // Keep-text cannot help every file. When it saves under 1 %, the result sheet offers the mode
  // that actually shrinks a scan instead of leaving the user with a green "−0 %".
  const keepTextTinyGain =
    mode === 'keep-text' &&
    !!tool.result &&
    tool.result.beforeSize > 0 &&
    (tool.result.beforeSize - tool.result.size) / tool.result.beforeSize < 0.01;
  /** Zero photos and "photos we cannot decode" need different advice — both need Rasterise. */
  const condensedPhotos = (tool.result as CondenseResult | null)?.stats?.photos ?? 0;

  const run = async () => {
    if (!file) return;
    const output = await tool.run(async (report) => {
      if (mode === 'keep-text') {
        report(0.01, 'Scanning embedded photos');
        const preset = CONDENSE_PRESETS[condensePreset];
        const condensed = await condensePdf(file.bytes, {
          maxDimension: preset.maxDimension,
          quality: preset.quality,
          recode: browserImageRecoder,
          // Lossless (FlateDecode) page bitmaps are what scanned books are actually made of: decode
          // their own samples and re-encode them, so "keep text" can shrink a scan without touching
          // a single glyph.
          inflate: browserInflate,
          recodeRaw: browserRawRecoder,
          allowCmykJpeg: cmyk,
          onProgress: report,
          fileName: `pageforge-compressed-${condensePreset}.pdf`,
        });
        return { ...condensed, notes: condensed.notes };
      }
      const rasterize = await getBrowserRasterizer();
      report(0.01, 'Starting on-device renderer');
      return compressPdf(file.bytes, level, {
        rasterize,
        grayscale,
        onProgress: report,
        fileName: `pageforge-compressed-${level}.pdf`,
      });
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
            hint={mode === 'keep-text' ? 'Text stays selectable — only embedded photos are re-encoded' : 'Pages are re-rendered on device at the chosen quality'}
          >
            <Button
              label={mode === 'keep-text' ? 'Shrink photos, keep text' : `Compress with ${COMPRESSION_PRESETS[level].label}`}
              icon="compress"
              size="lg"
              fullWidth
              disabled={running}
              loading={running}
              loadingLabel="Compressing…"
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

          <div className="rounded-2xl border border-line bg-surface p-3">
            <p className="mb-1.5 text-[12px] font-medium text-ink">Method</p>
            <Segmented<'keep-text' | 'rasterise'>
              options={[
                { value: 'keep-text', label: 'Keep text' },
                { value: 'rasterise', label: 'Rasterise pages' },
              ]}
              value={mode}
              onChange={setMode}
              testId="compress-mode"
              ariaLabel="Compression method"
              compact
            />
            <p className="mt-2 text-[10.5px] leading-[15px] text-muted">
              {mode === 'keep-text'
                ? 'Photos and lossless (FlateDecode) page bitmaps are re-encoded smaller; text, links and vectors are copied as they are, so the file stays searchable. CMYK, ICC and masked images are left untouched — for those, Rasterise is the honest choice.'
                : 'Every page becomes a JPEG at the level below. Smallest files, but the text stops being selectable.'}
            </p>
          </div>

          {mode === 'keep-text' ? (
            <div role="radiogroup" aria-label="Photo quality" className="space-y-2">
              {(Object.keys(CONDENSE_PRESETS) as CondensePreset[]).map((id) => {
                const preset = CONDENSE_PRESETS[id];
                const active = id === condensePreset;
                return (
                  <motion.button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={`${preset.label}: photos up to ${preset.maxDimension}px`}
                    data-testid={`compress-condense-${id}`}
                    onClick={() => setCondensePreset(id)}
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
                      <Icon name={id === 'high' ? 'sparkles' : 'compress'} size={17} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="text-[13.5px] font-semibold text-ink">{preset.label}</span>
                        <span className="tnum rounded-full border border-line bg-surface px-1.5 py-[1px] text-[9px] font-medium text-muted">
                          {preset.maxDimension}px · q{Math.round(preset.quality * 100)}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-[11.5px] leading-[15px] text-muted">
                        {id === 'high' ? 'Best for printing and zooming' : 'Smaller, still sharp on a phone'}
                      </span>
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
          ) : (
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

          )}

          {mode === 'rasterise' ? (
            <div className="rounded-2xl border border-line bg-surface p-3">
              <Toggle
                checked={grayscale}
                onChange={setGrayscale}
                label="Grayscale"
                description="Desaturates every page — smaller still, ideal for proofreading"
                testId="compress-grayscale"
              />
            </div>
          ) : null}

          {mode === 'keep-text' ? (
            <div className="rounded-2xl border border-line bg-surface p-3">
              <Toggle
                checked={cmyk}
                onChange={setCmyk}
                label="Also re-encode CMYK pages"
                description="Scanned books sometimes store every page as CMYK. Converting them to RGB can shift colours, so it stays off unless you ask for it."
                testId="compress-cmyk"
              />
            </div>
          ) : null}

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

          <div className="rounded-2xl border border-line bg-surface p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-muted">Current file</span>
              <span className="tnum text-[12px] font-semibold text-ink">{formatBytes(file.size)}</span>
            </div>
            <div className="mt-2 flex items-center gap-2 text-[10.5px] leading-[15px] text-muted">
              <Icon name="info" size={12} className="shrink-0" />
              {mode === 'keep-text'
                ? 'Only embedded photos change. Everything else is copied byte-for-byte, so text stays selectable.'
                : 'Text becomes an image at the selected quality — the right trade-off for sharing, not for archiving.'}
            </div>
          </div>
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={
          'fellBackToOriginal' in (tool.result ?? {}) && (tool.result as CondenseResult | CompressResult).fellBackToOriginal
            ? 'Already optimized'
            : 'Compression complete'
        }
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
      >
        {keepTextTinyGain ? (
          <div className="mt-3 rounded-2xl border border-accent/30 bg-accent-soft p-3">
            <p className="text-[11.5px] leading-[16px] text-accentink">
              {condensedPhotos === 0
                ? 'There are no embedded photos in this PDF, so keep-text has nothing to re-encode. Rasterise pages always can.'
                : 'This file barely moved because its page images are masks or CMYK photos that keep-text skips. Rasterise pages rebuilds every page and usually cuts a scan by more than half.'}
            </p>
            <div className="mt-2">
              <Button
                label="Switch to Rasterise pages"
                icon="compress"
                size="md"
                fullWidth
                testId="compress-try-rasterise"
                onClick={() => {
                  setSheetOpen(false);
                  setMode('rasterise');
                }}
              />
            </div>
          </div>
        ) : null}
      </ResultSheet>
    </ToolScreen>
  );
}
