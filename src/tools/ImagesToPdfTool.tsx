import { motion } from 'framer-motion';
import { useRef, useState } from 'react';
import type { ToolOutput } from '@/engine/types';
import { decodeImageToPng, imagesToPdf, type FitMode, type Orientation, type PagePreset } from '@/engine/images';
import { formatBytes, pluralize } from '@/lib/format';
import { useImageSelection } from '@/hooks/useImageSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState, Segmented } from '@/components/ui/Controls';
import { Icon } from '@/components/ui/Icon';
import { ReorderList } from '@/components/ui/ReorderList';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, Rejections, RunningPanel, ToolFooter, useResultActions } from './shared';

type Margin = '0' | '18' | '36' | '54';

export function ImagesToPdfTool() {
  const { back } = useRouter();
  const selection = useImageSelection();
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [pagePreset, setPagePreset] = useState<PagePreset>('auto');
  const [orientation, setOrientation] = useState<Orientation>('auto');
  const [margin, setMargin] = useState<Margin>('18');
  const [fit, setFit] = useState<FitMode>('fit');

  const running = tool.status === 'running';
  const count = selection.images.length;

  const run = async () => {
    const output = await tool.run((report) =>
      imagesToPdf(
        selection.images.map((image) => ({
          name: image.name,
          bytes: image.bytes,
          mimeType: image.mimeType,
          width: image.width,
          height: image.height,
        })),
        {
          pagePreset,
          orientation,
          marginPt: Number(margin),
          fit,
          onProgress: report,
          fileName: 'pageforge-images.pdf',
          decodeFallback: decodeImageToPng,
        },
      ),
    );
    if (output) setSheetOpen(true);
  };

  return (
    <ToolScreen
      title="Images to PDF"
      subtitle={count > 0 ? `${pluralize(count, 'image')} · ${formatBytes(selection.images.reduce((total, image) => total + image.bytes.byteLength, 0))}` : 'JPG · PNG · WebP'}
      onBack={back}
      testId="images-tool"
      footer={
        count > 0 ? (
          <ToolFooter running={running} progress={tool.progress} label={tool.label} hint="Original image quality is preserved">
            <Button
              label={`Create PDF from ${pluralize(count, 'image')}`}
              icon="images"
              size="lg"
              fullWidth
              disabled={running}
              loading={running}
              loadingLabel={tool.label || 'Building PDF…'}
              testId="images-run"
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

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="sr-only"
        data-testid="images-input"
        aria-label="Image file input"
        onChange={(event) => {
          void selection.addFiles(event.target.files);
          event.target.value = '';
        }}
      />

      {count === 0 ? (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={selection.busy}
            data-testid="images-picker"
            aria-label="Choose images"
            className="flex min-h-[132px] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-surface/70 px-5 py-6 text-center transition-colors hover:border-accent/45 disabled:opacity-60"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-card text-accent">
              <Icon name="images" size={20} />
            </span>
            <span>
              <span className="block text-[14px] font-semibold text-ink">
                {selection.busy ? 'Reading images…' : 'Choose images'}
              </span>
              <span className="mt-0.5 block text-[11px] text-muted">Multi-select from your gallery</span>
            </span>
          </button>
          <EmptyState
            icon="image"
            title="One page per image"
            description="Match each page to the image, or pick A4 / Letter with automatic orientation. WebP is decoded on device."
            compact
            testId="images-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-xl border border-line bg-surface px-3 py-2">
            <p className="text-[11.5px] text-muted">
              {pluralize(count, 'image')} · drag to set page order
            </p>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              data-testid="images-add"
              aria-label="Add more images"
              className="min-h-[48px] rounded-lg px-2 text-[11.5px] font-semibold text-accentink"
            >
              + Add
            </button>
          </div>

          <ReorderList
            items={selection.images}
            onReorder={selection.reorder}
            keyOf={(image) => image.id}
            testId="images-list"
            renderItem={(image, index, handle) => (
              <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-2" data-testid={`images-row-${index}`}>
                {handle}
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-line bg-surface">
                  <img src={image.previewUrl} alt="" className="h-full w-full object-cover" draggable={false} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-semibold text-ink">{image.name}</p>
                  <p className="tnum text-[10.5px] text-muted">
                    {image.width}×{image.height} px · {formatBytes(image.bytes.byteLength)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => selection.remove(image.id)}
                  aria-label={`Remove ${image.name}`}
                  data-testid={`images-remove-${index}`}
                  className="flex h-12 w-12 items-center justify-center rounded-xl text-muted hover:bg-danger/10 hover:text-danger"
                >
                  <Icon name="trash" size={15} />
                </button>
              </div>
            )}
          />

          <div className="space-y-3 rounded-2xl border border-line bg-surface p-3">
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-ink">Page size</p>
              <Segmented<PagePreset>
                options={[
                  { value: 'auto', label: 'Match image' },
                  { value: 'a4', label: 'A4' },
                  { value: 'letter', label: 'Letter' },
                ]}
                value={pagePreset}
                onChange={setPagePreset}
                testId="images-page-size"
                ariaLabel="Page size"
                compact
              />
            </div>
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-ink">Orientation</p>
              <Segmented<Orientation>
                options={[
                  { value: 'auto', label: 'Auto' },
                  { value: 'portrait', label: 'Portrait' },
                  { value: 'landscape', label: 'Landscape' },
                ]}
                value={orientation}
                onChange={setOrientation}
                testId="images-orientation"
                ariaLabel="Orientation"
                compact
              />
            </div>
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-ink">Margin</p>
              <Segmented<Margin>
                options={[
                  { value: '0', label: 'None' },
                  { value: '18', label: 'Small' },
                  { value: '36', label: 'Medium' },
                  { value: '54', label: 'Large' },
                ]}
                value={margin}
                onChange={setMargin}
                testId="images-margin"
                ariaLabel="Margin"
                compact
              />
            </div>
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-ink">Image fitting</p>
              <Segmented<FitMode>
                options={[
                  { value: 'fit', label: 'Fit (keep aspect)' },
                  { value: 'fill', label: 'Fill page' },
                ]}
                value={fit}
                onChange={setFit}
                testId="images-fit"
                ariaLabel="Image fitting"
                compact
              />
            </div>
          </div>

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

          <motion.div layout className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2">
            <Icon name="info" size={13} className="mt-[2px] shrink-0 text-muted" />
            <p className="text-[10.5px] leading-[15px] text-muted">
              JPEG and PNG bytes are embedded as-is; only WebP is transcoded locally to PNG first.
            </p>
          </motion.div>
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="PDF created"
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        onPreview={tool.result ? () => void actions.preview(tool.result as ToolOutput) : undefined}
        saveLabel="Save image PDF"
      />
    </ToolScreen>
  );
}
