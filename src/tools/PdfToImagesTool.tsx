import { motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BinaryFile, ToolOutput } from '@/engine/types';
import { pdfToImages, type ExportFormat } from '@/engine/exportImages';
import { zipFiles } from '@/engine/zip';
import { getBrowserRasterizer } from '@/engine/render';
import { formatPageRanges } from '@/engine/split';
import { pluralize } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState, Segmented, Slider } from '@/components/ui/Controls';
import { Icon } from '@/components/ui/Icon';
import { PageThumb } from '@/components/ui/PageThumb';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, FileSummary, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

type Scale = '1' | '1.5' | '2';

export function PdfToImagesTool() {
  const { back } = useRouter();
  const selection = usePdfSelection();
  const file = selection.primary;
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [format, setFormat] = useState<ExportFormat>('png');
  const [scale, setScale] = useState<Scale>('1.5');
  const [quality, setQuality] = useState(0.85);
  const [exports, setExports] = useState<BinaryFile[]>([]);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);

  const lastFileId = useRef<string | undefined>(undefined);
  if (file && lastFileId.current !== file.id) {
    lastFileId.current = file.id;
    setSelected(Array.from({ length: file.pageCount }, (_, index) => index));
  }

  useEffect(() => {
    if (exports.length === 0) {
      setPreviewUrls([]);
      return;
    }
    const urls = exports.slice(0, 3).map((entry) => URL.createObjectURL(new Blob([new Uint8Array(entry.bytes)], { type: entry.mimeType })));
    setPreviewUrls(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [exports]);

  const running = tool.status === 'running';
  const sorted = useMemo(() => [...selected].sort((a, b) => a - b), [selected]);

  const toggle = (index: number) =>
    setSelected((current) => (current.includes(index) ? current.filter((value) => value !== index) : [...current, index]));

  const run = async () => {
    if (!file) return;
    const output = await tool.run(async (report) => {
      const rasterize = await getBrowserRasterizer();
      const files = await pdfToImages(
        file.bytes,
        sorted,
        { format, scale: Number(scale), quality, baseName: file.name, onProgress: report },
        rasterize,
      );
      setExports(files);
      if (files.length === 1 && files[0]) {
        const single = files[0];
        return {
          bytes: single.bytes,
          fileName: single.name,
          mimeType: single.mimeType,
          size: single.bytes.byteLength,
          pageCount: 1,
          notes: [`${single.name}`, `${format.toUpperCase()} at ${Math.round(Number(scale) * 72)} DPI`],
          metrics: { files: 1 },
        } satisfies ToolOutput;
      }
      const zip = await zipFiles(files, 'pageforge-images.zip');
      return {
        bytes: zip.bytes,
        fileName: zip.fileName,
        mimeType: zip.mimeType,
        size: zip.size,
        pageCount: files.length,
        notes: [`${pluralize(files.length, 'image')} exported`, `${format.toUpperCase()} at ${Math.round(Number(scale) * 72)} DPI`, 'ZIP archive'],
        metrics: { files: files.length },
      } satisfies ToolOutput;
    });
    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs([file]);
    }
  };

  return (
    <ToolScreen
      title="PDF to Images"
      subtitle={file ? `${formatPageRanges(sorted) || 'No pages'} · ${file.name}` : 'PNG or JPG · ZIP export'}
      onBack={back}
      testId="pdf-to-images-tool"
      footer={
        file ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint={sorted.length === 0 ? 'Select at least one page' : sorted.length === 1 ? 'Single image export' : 'Exported as a ZIP archive'}
          >
            <Button
              label={`Export ${pluralize(sorted.length, 'page')}`}
              icon="image"
              size="lg"
              fullWidth
              disabled={sorted.length === 0 || running}
              loading={running}
              loadingLabel={tool.label || 'Rendering…'}
              testId="pdf-to-images-run"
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
          <PdfPicker onFiles={selection.addFiles} testId="pdf-to-images-picker" title="Choose a PDF" hint="Render pages as images" />
          <SampleButton onClick={() => void selection.addSample('portfolio')} loading={selection.sampleLoading} testId="pdf-to-images-sample" />
          <EmptyState
            icon="image"
            title="Pages out, pixels out"
            description="Pick the pages, choose PNG or JPG, set the DPI, and export. Multiple pages are packed into a ZIP."
            compact
            testId="pdf-to-images-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="pdf-to-images-file" />

          <div className="flex items-center justify-between px-0.5">
            <p className="text-[11px] font-medium text-muted">{pluralize(sorted.length, 'page')} selected</p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSelected(Array.from({ length: file.pageCount }, (_, index) => index))}
                data-testid="pdf-to-images-all"
                aria-label="Select all pages"
                className="min-h-[44px] rounded-lg px-2 text-[11px] font-semibold text-accentink"
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setSelected([])}
                data-testid="pdf-to-images-none"
                aria-label="Clear page selection"
                className="min-h-[44px] rounded-lg px-2 text-[11px] font-semibold text-muted"
              >
                None
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2" data-testid="pdf-to-images-grid">
            {Array.from({ length: file.pageCount }, (_, index) => {
              const isSelected = selected.includes(index);
              return (
                <motion.div key={index} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index, 12) * 0.02 }}>
                  <PageThumb
                    bytes={file.bytes}
                    pageIndex={index}
                    selected={isSelected}
                    dimmed={!isSelected}
                    onPress={() => toggle(index)}
                    testId={`pdf-to-images-page-${index + 1}`}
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

          <div className="space-y-3 rounded-2xl border border-line bg-surface p-3">
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-ink">Format</p>
              <Segmented<ExportFormat>
                options={[
                  { value: 'png', label: 'PNG · lossless' },
                  { value: 'jpeg', label: 'JPG · smaller' },
                ]}
                value={format}
                onChange={setFormat}
                testId="pdf-to-images-format"
                ariaLabel="Image format"
                compact
              />
            </div>
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-ink">Resolution</p>
              <Segmented<Scale>
                options={[
                  { value: '1', label: '72 DPI' },
                  { value: '1.5', label: '108 DPI' },
                  { value: '2', label: '144 DPI' },
                ]}
                value={scale}
                onChange={setScale}
                testId="pdf-to-images-scale"
                ariaLabel="Resolution"
                compact
              />
            </div>
            {format === 'jpeg' ? (
              <Slider
                label="JPG quality"
                value={Math.round(quality * 100)}
                min={40}
                max={100}
                step={5}
                onChange={(value) => setQuality(value / 100)}
                display={`${Math.round(quality * 100)}%`}
                testId="pdf-to-images-quality"
              />
            ) : null}
          </div>

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

          <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2">
            <Icon name="image" size={13} className="mt-[2px] shrink-0 text-muted" />
            <p className="text-[10.5px] leading-[15px] text-muted">
              Rendering uses pdf.js at up to 144 DPI. Transparent PDFs are flattened onto white for JPG.
            </p>
          </div>
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={tool.result?.mimeType === 'application/zip' ? 'Images exported' : 'Image exported'}
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        saveLabel={tool.result?.mimeType === 'application/zip' ? 'Save ZIP archive' : 'Save image'}
      >
        {previewUrls.length > 0 ? (
          <div className="mt-3 flex gap-2">
            {previewUrls.map((url, index) => (
              <div key={url} className="h-20 flex-1 overflow-hidden rounded-lg border border-line bg-white">
                <img src={url} alt={`Exported preview ${index + 1}`} className="h-full w-full object-contain" />
              </div>
            ))}
            {exports.length > previewUrls.length ? (
              <div className="flex h-20 w-14 items-center justify-center rounded-lg border border-line bg-surface text-[11px] font-semibold text-muted">
                +{exports.length - previewUrls.length}
              </div>
            ) : null}
          </div>
        ) : null}
      </ResultSheet>
    </ToolScreen>
  );
}
