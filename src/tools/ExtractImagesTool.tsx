import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import type { BinaryFile, ToolOutput } from '@/engine/types';
import { extractEmbeddedImages, type ExtractImagesResult } from '@/engine/extractImages';
import { zipFiles } from '@/engine/zip';
import { formatBytes, pluralize } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Controls';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, FileSummary, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

const PREVIEW_LIMIT = 6;

export function ExtractImagesTool() {
  const { back } = useRouter();
  const selection = usePdfSelection({ maxFiles: 1 });
  const file = selection.primary;
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [found, setFound] = useState<ExtractImagesResult | null>(null);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const running = tool.status === 'running';

  const previews = useMemo(() => found?.images.slice(0, PREVIEW_LIMIT) ?? [], [found]);

  useEffect(() => {
    if (previews.length === 0) {
      setPreviewUrls([]);
      return;
    }
    const urls = previews.map((image) => URL.createObjectURL(new Blob([new Uint8Array(image.bytes)], { type: image.mimeType })));
    setPreviewUrls(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [previews]);

  const run = async () => {
    if (!file) return;
    const output = await tool.run(async (report) => {
      const result = await extractEmbeddedImages(file.bytes, { onProgress: report });
      setFound(result);
      const files: BinaryFile[] = result.images.map((image) => ({ name: image.name, bytes: image.bytes, mimeType: image.mimeType }));
      const notes = [
        `${pluralize(result.images.length, 'original photo')} extracted`,
        result.skipped > 0 ? `${result.skipped} non-JPEG image${result.skipped === 1 ? '' : 's'} skipped` : 'Nothing skipped',
        'Full resolution, exactly as stored in the PDF',
      ];
      if (files.length === 1 && files[0]) {
        const single = files[0];
        return {
          bytes: single.bytes,
          fileName: single.name,
          mimeType: single.mimeType,
          size: single.bytes.byteLength,
          pageCount: 1,
          notes,
          metrics: { images: 1, skipped: result.skipped },
        } satisfies ToolOutput;
      }
      const zip = await zipFiles(files, 'pageforge-images.zip');
      return {
        bytes: zip.bytes,
        fileName: zip.fileName,
        mimeType: zip.mimeType,
        size: zip.size,
        pageCount: files.length,
        notes: [...notes, 'ZIP archive'],
        metrics: { images: files.length, skipped: result.skipped },
      } satisfies ToolOutput;
    });
    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs([file]);
    }
  };

  return (
    <ToolScreen
      title="Extract Images"
      subtitle={file ? `${pluralize(file.pageCount, 'page')} · ${file.name}` : 'Original photos, full resolution'}
      onBack={back}
      testId="extract-images-tool"
      footer={
        file ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint="Originals are copied out — nothing is re-rendered"
          >
            <Button
              label="Extract images"
              icon="images"
              size="lg"
              fullWidth
              disabled={running}
              loading={running}
              loadingLabel={tool.label || 'Scanning…'}
              testId="extract-images-run"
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
          <PdfPicker onFiles={selection.addFiles} testId="extract-images-picker" title="Choose a PDF" hint="Pull out its photos" />
          <SampleButton onClick={() => void selection.addSample('portfolio')} loading={selection.sampleLoading} testId="extract-images-sample" />
          <EmptyState
            icon="images"
            title="The originals, not screenshots"
            description="Scanned documents usually store one JPEG per page. PageForge copies those files out at full resolution, with no quality loss."
            compact
            testId="extract-images-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="extract-images-file" />

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

          {found ? (
            <div className="rounded-2xl border border-line bg-surface p-3" data-testid="extract-images-results">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[12px] font-medium text-ink">{pluralize(found.images.length, 'photo')}</p>
                <p className="tnum text-[11px] text-muted">{formatBytes(found.totalBytes)}</p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {previewUrls.map((url, index) => (
                  <motion.div
                    key={url}
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: index * 0.03 }}
                    className="aspect-square overflow-hidden rounded-lg border border-line bg-white"
                  >
                    <img src={url} alt={`Extracted image ${index + 1}`} className="h-full w-full object-cover" />
                  </motion.div>
                ))}
                {found.images.length > previewUrls.length ? (
                  <div className="flex aspect-square items-center justify-center rounded-lg border border-line bg-canvas text-[12px] font-semibold text-muted">
                    +{found.images.length - previewUrls.length}
                  </div>
                ) : null}
              </div>
              {found.skipped > 0 ? (
                <p className="mt-2 text-[10.5px] leading-[15px] text-muted">
                  {found.skipped} image{found.skipped === 1 ? '' : 's'} used a format that cannot be copied out as a file (masks, CMYK or JPX).
                </p>
              ) : null}
            </div>
          ) : (
            <EmptyState
              icon="image"
              title="Ready when you are"
              description="Every embedded photo is copied out byte-for-byte. Non-JPEG images are reported instead of silently converted."
              compact
              testId="extract-images-idle"
            />
          )}
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={tool.result?.mimeType === 'application/zip' ? 'Photos extracted' : 'Photo extracted'}
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        saveLabel={tool.result?.mimeType === 'application/zip' ? 'Save ZIP archive' : 'Save photo'}
      />
    </ToolScreen>
  );
}
