import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToolOutput } from '@/engine/types';
import { signPdf } from '@/engine/sign';
import { loadPdf } from '@/engine/pdfdoc';
import { clamp } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState, Field, Slider } from '@/components/ui/Controls';
import { Icon } from '@/components/ui/Icon';
import { PageThumb } from '@/components/ui/PageThumb';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { SignaturePad, type SignatureInk } from '@/components/SignaturePad';
import { forgetSignature, loadSignatures, saveSignature, type SavedSignature } from '@/lib/signatures';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, FileSummary, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

interface Placement {
  xPct: number;
  yPct: number;
  widthPct: number;
}

export function SignTool() {
  const { back } = useRouter();
  const selection = usePdfSelection();
  const file = selection.primary;
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);

  const [ink, setInk] = useState<SignatureInk | null>(null);
  const [saved, setSaved] = useState<SavedSignature[]>(() => loadSignatures());
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSizes, setPageSizes] = useState<{ width: number; height: number }[]>([]);
  const [placement, setPlacement] = useState<Placement>({ xPct: 0.12, yPct: 0.7, widthPct: 0.4 });
  const [note, setNote] = useState('');
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ startX: number; startY: number; originX: number; originY: number; width: number; height: number } | null>(null);

  useEffect(() => {
    if (!file) {
      setPageSizes([]);
      setPageIndex(0);
      return;
    }
    void loadPdf(file.bytes)
      .then((doc) => {
        setPageSizes(doc.getPages().map((page) => {
          const size = page.getSize();
          return { width: size.width, height: size.height };
        }));
        setPageIndex(0);
      })
      .catch(() => setPageSizes([]));
  }, [file]);

  const current = pageSizes[pageIndex];
  const pageAspect = current ? current.width / current.height : 0.7071;
  const signatureAspect = ink ? ink.width / ink.height : 3;
  const signatureHeightPct = current ? (placement.widthPct * current.width) / signatureAspect / current.height : 0.1;

  const startDrag = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const rect = overlayRef.current?.getBoundingClientRect();
      if (!rect) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = {
        startX: event.clientX,
        startY: event.clientY,
        originX: placement.xPct,
        originY: placement.yPct,
        width: rect.width,
        height: rect.height,
      };
    },
    [placement.xPct, placement.yPct],
  );

  const moveDrag = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const state = drag.current;
      if (!state) return;
      const dx = (event.clientX - state.startX) / state.width;
      const dy = (event.clientY - state.startY) / state.height;
      setPlacement((currentPlacement) => ({
        ...currentPlacement,
        xPct: clamp(state.originX + dx, 0, Math.max(0, 1 - currentPlacement.widthPct)),
        yPct: clamp(state.originY + dy, 0, Math.max(0, 1 - signatureHeightPct)),
      }));
    },
    [signatureHeightPct],
  );

  const endDrag = useCallback(() => {
    drag.current = null;
  }, []);

  const running = tool.status === 'running';
  const canApply = Boolean(file && ink);

  const run = async () => {
    if (!file || !ink) return;
    const output = await tool.run((report) =>
      signPdf(file.bytes, {
        placements: [
          {
            pageIndex,
            xPct: placement.xPct,
            yPct: placement.yPct,
            widthPct: placement.widthPct,
            pngBytes: ink.pngBytes,
          },
        ],
        annotations: note.trim()
          ? [{ pageIndex, xPct: 0.07, yPct: 0.93, text: note.trim(), fontSize: 11 }]
          : undefined,
        onProgress: report,
        fileName: `${file.name.replace(/\.pdf$/i, '')}-signed.pdf`,
      }),
    );
    if (output) {
      setSheetOpen(true);
      // Keep the drawn signature for next time (on-device only, newest three).
      setSaved(saveSignature(ink.dataUrl));
      void actions.rememberInputs([file]);
    }
  };

  /** Reuses a remembered signature: decode it back into pad-shaped ink. */
  const useSaved = async (entry: SavedSignature) => {
    const response = await fetch(entry.dataUrl);
    const pngBytes = new Uint8Array(await response.arrayBuffer());
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('decode'));
      image.src = entry.dataUrl;
    });
    setInk({ pngBytes, dataUrl: entry.dataUrl, width: image.width, height: image.height });
    setPlacement({ xPct: 0.12, yPct: 0.7, widthPct: 0.4 });
  };

  return (
    <ToolScreen
      title="Sign & Annotate"
      subtitle={file ? `Page ${pageIndex + 1} of ${file.pageCount}` : 'Draw · drag · apply'}
      onBack={back}
      testId="sign-tool"
      footer={
        file ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint={ink ? 'The signature is embedded as a real image' : 'Draw a signature to continue'}
          >
            <Button
              label="Apply signature"
              icon="sign"
              size="lg"
              fullWidth
              disabled={!canApply || running}
              loading={running}
              loadingLabel={tool.label || 'Signing…'}
              testId="sign-run"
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
          <PdfPicker onFiles={selection.addFiles} testId="sign-picker" title="Choose a PDF to sign" hint="Signatures stay on this device" />
          <SampleButton onClick={() => void selection.addSample('invoice')} loading={selection.sampleLoading} testId="sign-sample" />
          <EmptyState
            icon="sign"
            title="A signature that stays yours"
            description="Draw once, drag it into place, scale to fit, then apply. No signature is ever uploaded or stored in the cloud."
            compact
            testId="sign-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="sign-file" />

          <div className="rounded-2xl border border-line bg-surface p-3">
            <p className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              <span>Signature</span>
              <span className="text-[10px] font-normal normal-case tracking-normal text-muted/80">transparent PNG</span>
            </p>
            <SignaturePad
              testId="sign-pad"
              onChange={(next) => {
                setInk(next);
                if (next) setPlacement({ xPct: 0.12, yPct: 0.7, widthPct: 0.4 });
              }}
            />
            {saved.length > 0 ? (
              <div className="mt-2.5 border-t border-line pt-2.5" data-testid="sign-saved">
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">Recent signatures</p>
                <div className="flex flex-wrap gap-2">
                  {saved.map((entry) => (
                    <div key={entry.id} className="relative">
                      <button
                        type="button"
                        onClick={() => void useSaved(entry)}
                        data-testid={`sign-saved-${entry.id}`}
                        aria-label="Use this saved signature"
                        className="flex h-12 w-24 items-center justify-center rounded-lg border border-line bg-white px-1.5"
                      >
                        <img src={entry.dataUrl} alt="" className="max-h-10 w-full object-contain" draggable={false} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSaved(forgetSignature(entry.id))}
                        data-testid={`sign-saved-forget-${entry.id}`}
                        aria-label="Forget this saved signature"
                        className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full border border-line bg-surface text-muted"
                      >
                        <Icon name="close" size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <div className="rounded-2xl border border-line bg-surface p-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Placement</p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPageIndex((index) => Math.max(0, index - 1))}
                  disabled={pageIndex === 0}
                  aria-label="Previous page"
                  data-testid="sign-prev-page"
                  className="flex h-12 w-12 items-center justify-center rounded-lg text-muted disabled:opacity-30"
                >
                  <Icon name="chevron-left" size={16} />
                </button>
                <span className="tnum min-w-[52px] text-center text-[11.5px] font-semibold text-ink">
                  {pageIndex + 1} / {file.pageCount}
                </span>
                <button
                  type="button"
                  onClick={() => setPageIndex((index) => Math.min(file.pageCount - 1, index + 1))}
                  disabled={pageIndex >= file.pageCount - 1}
                  aria-label="Next page"
                  data-testid="sign-next-page"
                  className="flex h-12 w-12 items-center justify-center rounded-lg text-muted disabled:opacity-30"
                >
                  <Icon name="chevron-right" size={16} />
                </button>
              </div>
            </div>

            <div
              className="relative mx-auto w-full max-w-[300px] touch-none select-none overflow-hidden rounded-lg border border-line"
              style={{ aspectRatio: `${pageAspect}` }}
              data-testid="sign-placement-area"
            >
              <div className="absolute inset-0">
                <PageThumb
                  bytes={file.bytes}
                  pageIndex={pageIndex}
                  targetWidth={300}
                  rounded="rounded-lg"
                  testId="sign-placement-page"
                  label={`Page ${pageIndex + 1}`}
                />
              </div>
              {ink ? (
                <div
                  ref={overlayRef}
                  className="absolute inset-0"
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label="Drag signature to reposition"
                    data-testid="sign-signature"
                    onPointerDown={startDrag}
                    onKeyDown={(event) => {
                      const step = 0.02;
                      if (event.key === 'ArrowLeft') setPlacement((p) => ({ ...p, xPct: clamp(p.xPct - step, 0, 1 - p.widthPct) }));
                      if (event.key === 'ArrowRight') setPlacement((p) => ({ ...p, xPct: clamp(p.xPct + step, 0, 1 - p.widthPct) }));
                      if (event.key === 'ArrowUp') setPlacement((p) => ({ ...p, yPct: clamp(p.yPct - step, 0, 1 - signatureHeightPct) }));
                      if (event.key === 'ArrowDown') setPlacement((p) => ({ ...p, yPct: clamp(p.yPct + step, 0, 1 - signatureHeightPct) }));
                    }}
                    className="absolute cursor-grab active:cursor-grabbing"
                    style={{
                      left: `${placement.xPct * 100}%`,
                      top: `${placement.yPct * 100}%`,
                      width: `${placement.widthPct * 100}%`,
                    }}
                  >
                    <img src={ink.dataUrl} alt="Your signature" className="w-full select-none" draggable={false} />
                    <span className="pointer-events-none absolute -inset-1 rounded border border-dashed border-accent/60" aria-hidden="true" />
                  </div>
                </div>
              ) : (
                <span className="absolute inset-0 flex items-center justify-center px-6 text-center text-[11px] text-muted">
                  Draw a signature above, then drag it here
                </span>
              )}
            </div>

            <div className="mt-3">
              <Slider
                label="Signature size"
                value={Math.round(placement.widthPct * 100)}
                min={10}
                max={70}
                onChange={(value) => setPlacement((currentPlacement) => ({ ...currentPlacement, widthPct: value / 100 }))}
                display={`${Math.round(placement.widthPct * 100)}% width`}
                testId="sign-size"
              />
            </div>
          </div>

          <Field
            label="Note (optional)"
            value={note}
            onChange={setNote}
            placeholder="e.g. Reviewed 27 Dec 2026"
            testId="sign-note"
            hint="Draws under the page margin"
            autoComplete="off"
          />

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

          <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2">
            <Icon name="info" size={13} className="mt-[2px] shrink-0 text-muted" />
            <p className="text-[10.5px] leading-[15px] text-muted">
              The signature is embedded as a transparent PNG on the selected page. Drag it or use arrow keys when a
              keyboard is connected.
            </p>
          </div>

          <div
            className="flex items-start gap-2 rounded-xl border border-warn/25 bg-warn-soft px-3 py-2"
            data-testid="sign-certificate-note"
          >
            <Icon name="shield" size={13} className="mt-[2px] shrink-0 text-warn" />
            <p className="text-[10.5px] leading-[15px] text-ink">
              This is a visible signature stamp, not a certificate signature: it shows who signed, but it does not
              prove the file has not been changed since. Keep the original PDF for anything legal.
            </p>
          </div>
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Document signed"
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        onPreview={tool.result ? () => void actions.preview(tool.result as ToolOutput) : undefined}
        saveLabel="Save signed PDF"
      />
    </ToolScreen>
  );
}
