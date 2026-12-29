import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import type { ToolOutput } from '@/engine/types';
import {
  addPageNumbers,
  addWatermark,
  type PageNumberFormat,
  type PageNumberPosition,
  type WatermarkLayout,
} from '@/engine/markup';
import { loadPdf } from '@/engine/pdfdoc';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState, Field, Segmented, Slider, Stepper } from '@/components/ui/Controls';
import { PageThumb } from '@/components/ui/PageThumb';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, FileSummary, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

type Kind = 'watermark' | 'numbers';

const COLORS: { name: string; value: { r: number; g: number; b: number }; css: string }[] = [
  { name: 'Indigo', value: { r: 0.39, g: 0.4, b: 0.95 }, css: '#6366F1' },
  { name: 'Slate', value: { r: 0.35, g: 0.39, b: 0.47 }, css: '#59636F' },
  { name: 'Rose', value: { r: 0.95, g: 0.25, b: 0.36 }, css: '#F43F5E' },
  { name: 'Emerald', value: { r: 0.06, g: 0.72, b: 0.5 }, css: '#10B981' },
];

const PREVIEW_WIDTH = 216;

export function MarkupTool() {
  const { back } = useRouter();
  const selection = usePdfSelection();
  const file = selection.primary;
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);

  const [kind, setKind] = useState<Kind>('watermark');
  const [pageWidth, setPageWidth] = useState(595.28);
  const [pageHeight, setPageHeight] = useState(841.89);

  const [text, setText] = useState('CONFIDENTIAL');
  const [fontSize, setFontSize] = useState(42);
  const [opacity, setOpacity] = useState(0.18);
  const [rotation, setRotation] = useState(45);
  const [layout, setLayout] = useState<WatermarkLayout>('center');
  const [colorIndex, setColorIndex] = useState(0);

  const [numberFormat, setNumberFormat] = useState<PageNumberFormat>('n-of-total');
  const [startAt, setStartAt] = useState(1);
  const [numberSize, setNumberSize] = useState(10);
  const [marginPt, setMarginPt] = useState(24);
  const [horizontal, setHorizontal] = useState<'left' | 'center' | 'right'>('center');
  const [vertical, setVertical] = useState<'top' | 'bottom'>('bottom');

  useEffect(() => {
    if (!file) return;
    void loadPdf(file.bytes)
      .then((doc) => {
        const page = doc.getPage(0);
        const size = page.getSize();
        setPageWidth(size.width);
        setPageHeight(size.height);
      })
      .catch(() => undefined);
  }, [file]);

  const running = tool.status === 'running';
  const scale = PREVIEW_WIDTH / pageWidth;
  const position = `${vertical}-${horizontal}` as PageNumberPosition;
  const color = COLORS[colorIndex]?.value ?? COLORS[0]!.value;

  const run = async () => {
    if (!file) return;
    const output =
      kind === 'watermark'
        ? await tool.run((report) =>
            addWatermark(file.bytes, {
              text,
              fontSize,
              opacity,
              rotationDeg: rotation,
              color,
              layout,
              onProgress: report,
              fileName: `${file.name.replace(/\.pdf$/i, '')}-watermarked.pdf`,
            }),
          )
        : await tool.run((report) =>
            addPageNumbers(file.bytes, {
              format: numberFormat,
              startAt,
              fontSize: numberSize,
              marginPt,
              position,
              onProgress: report,
              fileName: `${file.name.replace(/\.pdf$/i, '')}-numbered.pdf`,
            }),
          );
    if (output) setSheetOpen(true);
  };

  const numberLabel =
    numberFormat === 'n'
      ? `${startAt}`
      : numberFormat === 'n-of-total'
        ? `${startAt} / ${file?.pageCount ?? 0}`
        : numberFormat === 'page-n'
          ? `Page ${startAt}`
          : `Page ${startAt} of ${file?.pageCount ?? 0}`;

  return (
    <ToolScreen
      title="Watermark & Numbers"
      subtitle={kind === 'watermark' ? 'Live stamp preview' : 'Page numbering'}
      onBack={back}
      testId="markup-tool"
      footer={
        file ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint="Preview is approximate; the PDF output is drawn with real text"
          >
            <Button
              label={kind === 'watermark' ? 'Apply watermark' : 'Apply page numbers'}
              icon={kind === 'watermark' ? 'stamp' : 'markup'}
              size="lg"
              fullWidth
              disabled={running || (kind === 'watermark' && text.trim().length === 0)}
              loading={running}
              loadingLabel={tool.label || 'Applying…'}
              testId="markup-run"
              onClick={() => void run()}
            />
          </ToolFooter>
        ) : null
      }
    >
      <div className="mb-3">
        <Segmented<Kind>
          options={[
            { value: 'watermark', label: 'Watermark', icon: 'stamp' },
            { value: 'numbers', label: 'Page numbers', icon: 'markup' },
          ]}
          value={kind}
          onChange={setKind}
          testId="markup-kind"
          ariaLabel="Markup type"
        />
      </div>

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
          <PdfPicker onFiles={selection.addFiles} testId="markup-picker" title="Choose a PDF" hint="Preview updates live" />
          <SampleButton onClick={() => void selection.addSample('field-notes')} loading={selection.sampleLoading} testId="markup-sample" />
          <EmptyState
            icon="stamp"
            title="Mark pages in seconds"
            description="Stamp a watermark or number every page. Adjust placement, size and opacity while watching the preview."
            compact
            testId="markup-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="markup-file" />

          <div
            className="relative mx-auto overflow-hidden rounded-xl border border-line shadow-lift"
            style={{ width: PREVIEW_WIDTH, aspectRatio: `${pageWidth} / ${pageHeight}` }}
            data-testid="markup-preview"
          >
            <div className="absolute inset-0">
              <PageThumb
                bytes={file.bytes}
                pageIndex={0}
                targetWidth={PREVIEW_WIDTH}
                rounded="rounded-xl"
                testId="markup-preview-page"
                label="Preview page"
              />
            </div>
            {kind === 'watermark' ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
                {layout === 'center' ? (
                  <motion.span
                    key={`${text}-${fontSize}-${rotation}-${colorIndex}`}
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="max-w-[92%] whitespace-nowrap text-center font-extrabold uppercase tracking-[-0.02em]"
                    style={{
                      fontSize: Math.max(7, fontSize * scale),
                      color: COLORS[colorIndex]?.css,
                      opacity,
                      transform: `rotate(-${rotation}deg)`,
                    }}
                  >
                    {text || 'WATERMARK'}
                  </motion.span>
                ) : (
                  <div
                    className="grid h-full w-full grid-cols-2 place-items-center gap-y-6"
                    style={{ transform: `rotate(-${rotation}deg)`, opacity }}
                  >
                    {Array.from({ length: 6 }, (_, index) => (
                      <span
                        key={index}
                        className="whitespace-nowrap font-bold uppercase"
                        style={{ fontSize: Math.max(6, fontSize * scale * 0.6), color: COLORS[colorIndex]?.css }}
                      >
                        {text || 'WATERMARK'}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div
                className="pointer-events-none absolute inset-0 flex px-3"
                style={{
                  alignItems: vertical === 'top' ? 'flex-start' : 'flex-end',
                  justifyContent: horizontal === 'left' ? 'flex-start' : horizontal === 'right' ? 'flex-end' : 'center',
                  paddingTop: vertical === 'top' ? marginPt * scale * 0.6 : undefined,
                  paddingBottom: vertical === 'bottom' ? marginPt * scale * 0.6 : undefined,
                }}
              >
                <span className="tnum font-medium text-[#47506A]" style={{ fontSize: Math.max(6, numberSize * scale) }}>
                  {numberLabel}
                </span>
              </div>
            )}
          </div>

          {kind === 'watermark' ? (
            <div className="space-y-3 rounded-2xl border border-line bg-surface p-3">
              <Field label="Watermark text" value={text} onChange={setText} placeholder="CONFIDENTIAL" testId="markup-text" autoComplete="off" />
              <Slider label="Size" value={fontSize} min={12} max={96} onChange={setFontSize} display={`${fontSize} pt`} testId="markup-size" />
              <Slider
                label="Opacity"
                value={Math.round(opacity * 100)}
                min={5}
                max={100}
                onChange={(value) => setOpacity(value / 100)}
                display={`${Math.round(opacity * 100)}%`}
                testId="markup-opacity"
              />
              <Slider label="Rotation" value={rotation} min={0} max={60} onChange={setRotation} display={`${rotation}°`} testId="markup-rotation" />
              <div>
                <p className="mb-1.5 text-[12px] font-medium text-ink">Layout</p>
                <Segmented<WatermarkLayout>
                  options={[
                    { value: 'center', label: 'Centred' },
                    { value: 'tiled', label: 'Tiled' },
                  ]}
                  value={layout}
                  onChange={setLayout}
                  testId="markup-layout"
                  ariaLabel="Watermark layout"
                  compact
                />
              </div>
              <div>
                <p className="mb-1.5 text-[12px] font-medium text-ink">Colour</p>
                <div className="flex items-center gap-2">
                  {COLORS.map((entry, index) => (
                    <button
                      key={entry.name}
                      type="button"
                      onClick={() => setColorIndex(index)}
                      aria-label={`${entry.name} watermark colour`}
                      aria-pressed={colorIndex === index}
                      data-testid={`markup-color-${entry.name.toLowerCase()}`}
                      className={`h-9 w-9 rounded-xl border-2 transition-transform active:scale-95 ${
                        colorIndex === index
                          ? 'border-white ring-2 ring-accent ring-offset-2 ring-offset-surface'
                          : 'border-transparent'
                      }`}
                      style={{ backgroundColor: entry.css }}
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-line bg-surface p-3">
              <div>
                <p className="mb-1.5 text-[12px] font-medium text-ink">Format</p>
                <Segmented<PageNumberFormat>
                  options={[
                    { value: 'n', label: '1' },
                    { value: 'n-of-total', label: '1 / 8' },
                    { value: 'page-n', label: 'Page 1' },
                    { value: 'page-n-of-total', label: 'Of total' },
                  ]}
                  value={numberFormat}
                  onChange={setNumberFormat}
                  testId="markup-number-format"
                  ariaLabel="Number format"
                  compact
                />
              </div>
              <Stepper label="Start at" value={startAt} min={0} max={999} onChange={setStartAt} testId="markup-start" />
              <Slider label="Size" value={numberSize} min={6} max={24} onChange={setNumberSize} display={`${numberSize} pt`} testId="markup-number-size" />
              <Slider label="Margin" value={marginPt} min={8} max={72} onChange={setMarginPt} display={`${marginPt} pt`} testId="markup-number-margin" />
              <div>
                <p className="mb-1.5 text-[12px] font-medium text-ink">Position</p>
                {/* Approved 3x2 page-position picker: tap where the number should sit. */}
                <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Page number position">
                  {(['top', 'bottom'] as const).flatMap((row) =>
                    (['left', 'center', 'right'] as const).map((column) => {
                      const activePosition = vertical === row && horizontal === column;
                      return (
                        <button
                          key={`${row}-${column}`}
                          type="button"
                          role="radio"
                          aria-checked={activePosition}
                          aria-label={`${row === 'top' ? 'Top' : 'Bottom'} ${column === 'center' ? 'centre' : column}`}
                          data-testid={`markup-position-${row}-${column}`}
                          onClick={() => {
                            setVertical(row);
                            setHorizontal(column);
                          }}
                          className={`relative h-12 rounded-xl border transition-colors ${
                            activePosition ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-accent/40'
                          }`}
                        >
                          <span className="absolute inset-2 rounded-md border border-line/70" aria-hidden="true" />
                          <span
                            className={`absolute h-1.5 w-4 rounded-full ${
                              activePosition ? 'bg-accent' : 'bg-muted/50'
                            } ${row === 'top' ? 'top-3' : 'bottom-3'} ${
                              column === 'left' ? 'left-3.5' : column === 'right' ? 'right-3.5' : 'left-1/2 -translate-x-1/2'
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      );
                    }),
                  )}
                </div>
              </div>
            </div>
          )}

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={kind === 'watermark' ? 'Watermark applied' : 'Page numbers applied'}
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        onPreview={tool.result ? () => void actions.preview(tool.result as ToolOutput) : undefined}
        saveLabel="Save marked PDF"
      />
    </ToolScreen>
  );
}
