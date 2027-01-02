import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  OCR_ASSET_BYTES,
  OCR_DPI,
  OCR_LANGUAGES,
  OCR_QUALITY,
  ocrPdf,
  ocrTextOutput,
  stopOcrEngine,
  type OcrLang,
  type OcrQuality,
  type OcrResult,
} from '@/engine/ocr';
import { detectScannedPages, type ScanProbe } from '@/engine/ocrRender';
import { formatBytes, pluralize } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { useToast } from '@/state/toast';
import { Button } from '@/components/ui/Button';
import { Badge, EmptyState } from '@/components/ui/Controls';
import { Icon } from '@/components/ui/Icon';
import { PageThumb } from '@/components/ui/PageThumb';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, FileSummary, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

/**
 * OCR studio (Phase 6, design option 2).
 *
 * The page grid is the screen: every page carries its own state (already has text / queued /
 * reading / done / nothing found), so the user can see what the engine is doing page by page
 * instead of watching one anonymous bar. Language chips are the only setting, and the cost of the
 * feature (install size, seconds per page) is stated before the run, not after.
 */

type PageStatus = 'text' | 'scan' | 'queued' | 'running' | 'done' | 'empty';

const QUALITY_DPI: Record<OcrQuality, number> = {
  fast: OCR_QUALITY[0].dpi,
  balanced: OCR_QUALITY[1].dpi,
  sharp: OCR_QUALITY[2].dpi,
};

const COST_MB = (OCR_ASSET_BYTES.total / (1024 * 1024)).toFixed(1);

export function OcrTool() {
  const { back } = useRouter();
  const toast = useToast();
  const selection = usePdfSelection({ maxFiles: 1 });
  const file = selection.primary;
  const tool = useToolRun<OcrResult>();
  const actions = useResultActions();

  const [probes, setProbes] = useState<Record<number, ScanProbe>>({});
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [languages, setLanguages] = useState<OcrLang[]>(['eng']);
  const [quality, setQuality] = useState<OcrQuality>('balanced');
  const [pageStatus, setPageStatus] = useState<Record<number, PageStatus>>({});
  const [sheetOpen, setSheetOpen] = useState(false);
  const [probing, setProbing] = useState(false);
  const [savingText, setSavingText] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const running = tool.status === 'running';

  /** Fresh file → fresh state; then probe which pages already carry real text. */
  useEffect(() => {
    abortRef.current?.abort();
    setProbes({});
    setExcluded(new Set());
    setPageStatus({});
    setSheetOpen(false);
    if (!file) {
      setProbing(false);
      return;
    }

    const controller = new AbortController();
    setProbing(true);
    detectScannedPages(file.bytes, {
      signal: controller.signal,
      onPage: (probe) => {
        setProbes((current) => ({ ...current, [probe.pageIndex]: probe }));
        // A page that already has a text layer does not need OCR: start it switched off, but
        // leave the decision with the user by keeping the chip tappable.
        if (probe.hasText) {
          setExcluded((current) => {
            const next = new Set(current);
            next.add(probe.pageIndex);
            return next;
          });
        }
      },
    })
      .catch(() => {
        /* the probe is an optimisation; OCR still runs on every page if it fails */
      })
      .finally(() => {
        if (!controller.signal.aborted) setProbing(false);
      });

    return () => controller.abort();
  }, [file]);

  const pageCount = file?.pageCount ?? 0;

  const included = useMemo(() => {
    const list: number[] = [];
    for (let index = 0; index < pageCount; index += 1) {
      if (!excluded.has(index)) list.push(index);
    }
    return list;
  }, [pageCount, excluded]);

  const togglePage = (index: number) => {
    if (running) return;
    setExcluded((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const toggleLanguage = (code: OcrLang) => {
    if (running) return;
    setLanguages((current) => {
      if (current.includes(code)) {
        // Never let the list go empty: no language means no OCR, which is an error, not a setting.
        return current.length === 1 ? current : current.filter((entry) => entry !== code);
      }
      return [...current, code];
    });
  };

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    void stopOcrEngine();
  }, []);

  const qualityDpi = QUALITY_DPI[quality] ?? OCR_DPI;

  const run = async () => {
    if (!file || included.length === 0) return;
    const controller = new AbortController();
    abortRef.current = controller;
    const targets = included;
    setPageStatus((current) => {
      const next: Record<number, PageStatus> = { ...current };
      for (const index of targets) next[index] = 'queued';
      return next;
    });

    const output = await tool.run(async (report) => {
      return ocrPdf(file.bytes, {
        languages,
        pages: targets,
        dpi: qualityDpi,
        fileName: file.name,
        signal: controller.signal,
        onProgress: report,
        onPageStart: (index) => {
          setPageStatus((current) => ({ ...current, [index]: 'running' }));
        },
        onPageDone: (summary) => {
          setPageStatus((current) => ({
            ...current,
            [summary.page - 1]: summary.recognised ? 'done' : 'empty',
          }));
        },
      });
    });

    abortRef.current = null;
    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs([file]);
      return;
    }
    if (controller.signal.aborted) {
      // A cancel is the user's own choice, not an error banner.
      tool.reset();
      setPageStatus((current) => {
        const next: Record<number, PageStatus> = { ...current };
        for (const index of targets) {
          if (next[index] === 'queued' || next[index] === 'running') next[index] = 'scan';
        }
        return next;
      });
      toast.push({ title: 'OCR stopped', message: 'No file was created. Your scan is unchanged.', tone: 'info' });
    }
  };

  const copyText = async () => {
    const text = tool.result?.text ?? '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.push({ title: 'Text copied', message: 'The recognised text is on your clipboard.', tone: 'success' });
    } catch {
      toast.push({ title: 'Copy unavailable', message: 'Save the .txt file instead.', tone: 'info' });
    }
  };

  const saveText = async () => {
    if (!tool.result) return;
    setSavingText(true);
    try {
      await actions.save(ocrTextOutput(tool.result, file?.name));
    } finally {
      setSavingText(false);
    }
  };

  const statusOf = (index: number): PageStatus => {
    const live = pageStatus[index];
    if (live) return live;
    const probe = probes[index];
    if (probe) return probe.hasText ? 'text' : 'scan';
    return 'scan';
  };

  return (
    <ToolScreen
      title="Make It Searchable"
      subtitle={file ? `${pluralize(pageCount, 'page')} · OCR runs on this phone` : 'Offline OCR for scans and photos'}
      onBack={back}
      testId="ocr-tool"
      footer={
        file ? (
          running ? (
            <div className="space-y-2">
              <Button label="Cancel OCR" icon="close" variant="danger" size="lg" fullWidth testId="ocr-cancel" onClick={cancel} />
              <p className="text-center text-[10.5px] leading-[14px] text-muted">
                Stopping deletes nothing — no file is written until every page is read.
              </p>
            </div>
          ) : (
            <ToolFooter
              running={false}
              progress={0}
              label=""
              hint={
                included.length === 0
                  ? 'Every page is switched off — tap a page to include it'
                  : `${pluralize(included.length, 'page')} will be read · a few seconds each`
              }
            >
              <Button
                label={included.length === 0 ? 'Pick a page to scan' : `Make ${pluralize(included.length, 'page')} searchable`}
                icon="search"
                size="lg"
                fullWidth
                disabled={included.length === 0}
                testId="ocr-run"
                onClick={() => void run()}
              />
            </ToolFooter>
          )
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
          <PdfPicker
            onFiles={selection.addFiles}
            testId="ocr-picker"
            title="Choose a scanned PDF"
            hint="Pages are rendered and read on this phone"
          />
          <SampleButton onClick={() => void selection.addSample('field-notes')} loading={selection.sampleLoading} testId="ocr-sample" />
          <EmptyState
            icon="search"
            title="Scans become real text"
            description="PageForge reads the letters on each page and adds an invisible text layer, so search, copy and select work on scans. Tesseract runs inside the app."
            compact
            testId="ocr-empty"
          />
          <div className="rounded-2xl border border-line bg-surface p-3" data-testid="ocr-cost">
            <p className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
              <Icon name="cloud-off" size={13} className="text-success" />
              Offline, and honest about the cost
            </p>
            <ul className="mt-1.5 space-y-1 text-[11px] leading-[16px] text-muted">
              <li>· The OCR engine ({COST_MB} MB of models and WASM) already ships inside this install — nothing is downloaded.</li>
              <li>· Reading costs time: about a second per page at Balanced on a modern phone, more on old ones.</li>
              <li>· Accuracy depends on the scan: a straight, sharp, well-lit page reads best.</li>
            </ul>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="ocr-file" />

          <div className="rounded-2xl border border-line bg-surface p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[12.5px] font-semibold text-ink">Languages</h2>
              <span className="text-[10.5px] text-muted">Bundled · offline</span>
            </div>
            <div className="flex flex-wrap gap-2" data-testid="ocr-languages">
              {OCR_LANGUAGES.map((language) => {
                const active = languages.includes(language.code);
                return (
                  <button
                    key={language.code}
                    type="button"
                    aria-pressed={active}
                    disabled={running}
                    data-testid={`ocr-lang-${language.code}`}
                    onClick={() => toggleLanguage(language.code)}
                    className={`flex h-12 items-center gap-2 rounded-xl border px-3 text-[12.5px] font-semibold transition-colors ${
                      active ? 'border-accent/40 bg-accent-soft text-accentink' : 'border-line bg-card text-muted'
                    } disabled:opacity-60`}
                  >
                    <Icon name={active ? 'check-circle' : 'info'} size={13} />
                    {language.label}
                    <span className="text-[10px] font-normal opacity-70">{language.native}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[10.5px] leading-[15px] text-muted">
              More languages read slower. Latin script is what the searchable layer records — Urdu and Arabic words are
              still recognised and exported in the .txt file.
            </p>
          </div>

          <div className="rounded-2xl border border-line bg-surface p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[12.5px] font-semibold text-ink">Speed</h2>
              <span className="text-[10.5px] text-muted" data-testid="ocr-quality-dpi">
                {qualityDpi} dpi
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label="Scan quality">
              {OCR_QUALITY.map((option) => {
                const active = quality === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    disabled={running}
                    data-testid={`ocr-quality-${option.id}`}
                    onClick={() => setQuality(option.id)}
                    className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-1 text-center transition-colors ${
                      active ? 'border-accent/40 bg-accent-soft text-accentink' : 'border-line bg-card text-muted'
                    } disabled:opacity-60`}
                  >
                    <span className="text-[12px] font-semibold">{option.label}</span>
                    <span className="text-[9.5px] leading-[12px] opacity-80">{option.hint}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[10.5px] leading-[15px] text-muted" data-testid="ocr-quality-note">
              The engine reads pixels, so the setting that matters is how many are drawn: Balanced draws 56% of
              Sharp's pixels and still keeps normal 10-12 pt print intact. Fast is for dense typed pages, Sharp for
              small print.
            </p>
          </div>

          <div className="rounded-2xl border border-line bg-surface p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[12.5px] font-semibold text-ink">Pages</h2>
              <span className="tnum text-[10.5px] text-muted">
                {probing ? 'Checking pages…' : `${included.length} of ${pageCount} selected`}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {Array.from({ length: pageCount }, (_, index) => {
                const status = statusOf(index);
                const isExcluded = excluded.has(index);
                return (
                  <button
                    key={index}
                    type="button"
                    onClick={() => togglePage(index)}
                    disabled={running}
                    aria-pressed={!isExcluded}
                    aria-label={`Page ${index + 1} — ${statusLabel(status)}${isExcluded ? ', not selected' : ''}`}
                    data-testid={`ocr-page-${index}`}
                    className={`rounded-xl border p-1.5 text-left transition-colors ${
                      isExcluded ? 'border-line/60 bg-canvas opacity-60' : 'border-accent/40 bg-card'
                    } disabled:opacity-70`}
                  >
                    <PageThumb
                      bytes={file.bytes}
                      pageIndex={index}
                      targetWidth={90}
                      dimmed={isExcluded}
                      rounded="rounded-lg"
                      testId={`ocr-thumb-${index}`}
                      label={`Page ${index + 1}`}
                    />
                    <div className="mt-1.5 flex items-center justify-between gap-1">
                      <span className="tnum text-[10px] font-semibold text-muted">{index + 1}</span>
                      <PageChip status={status} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {running ? <RunningPanel progress={tool.progress} label={tool.label} testId="ocr-progress" /> : null}

          {!running && included.length > 0 ? (
            <div className="rounded-2xl border border-line bg-surface p-3" data-testid="ocr-cost">
              <p className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
                <Icon name="cloud-off" size={13} className="text-success" />
                Nothing leaves the phone
              </p>
              <p className="mt-1 text-[11px] leading-[16px] text-muted">
                {COST_MB} MB of OCR engine is already inside the app, so there is no model download and no upload. Budget
                a few seconds per page.
              </p>
            </div>
          ) : null}
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={tool.result?.notes[0] ?? 'Searchable PDF ready'}
        subtitle={tool.result?.notes[1]}
        result={tool.result}
        beforeSize={file?.bytes.byteLength}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        onPreview={
          tool.result
            ? () => {
                void actions.preview(tool.result as OcrResult);
              }
            : undefined
        }
        saveLabel="Save the searchable PDF"
      >
        {tool.result ? (
          <div className="space-y-2" data-testid="ocr-summary">
            <div className="flex items-center justify-between rounded-xl border border-line bg-card px-3 py-2">
              <span className="text-[11.5px] text-muted">Average confidence</span>
              <Badge tone={tool.result.confidence >= 70 ? 'success' : 'warn'} testId="ocr-confidence">
                {tool.result.confidence}%
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-line bg-card px-3 py-2">
                <p className="tnum text-[15px] font-semibold text-ink">{tool.result.pagesProcessed.length}</p>
                <p className="text-[10.5px] text-muted">pages read</p>
              </div>
              <div className="rounded-xl border border-line bg-card px-3 py-2">
                <p className="tnum text-[15px] font-semibold text-ink">{tool.result.emptyPages.length}</p>
                <p className="text-[10.5px] text-muted">with no words</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button label="Copy text" icon="page" variant="secondary" size="md" testId="ocr-copy-text" onClick={() => void copyText()} />
              <Button
                label={savingText ? 'Saving…' : 'Save .txt'}
                icon="download"
                variant="secondary"
                size="md"
                loading={savingText}
                testId="ocr-save-txt"
                onClick={() => void saveText()}
              />
            </div>
            <p className="text-[10.5px] leading-[15px] text-muted">
              The PDF keeps the original scan and adds invisible text · the .txt file holds the same words in plain text
              ({formatBytes(new TextEncoder().encode(tool.result.text).byteLength)}).
            </p>
          </div>
        ) : null}
      </ResultSheet>
    </ToolScreen>
  );
}

function statusLabel(status: PageStatus): string {
  switch (status) {
    case 'text':
      return 'already has text';
    case 'queued':
      return 'queued';
    case 'running':
      return 'reading now';
    case 'done':
      return 'text found';
    case 'empty':
      return 'nothing found';
    default:
      return 'scan';
  }
}

function PageChip({ status }: { status: PageStatus }) {
  const tone: Record<PageStatus, 'neutral' | 'accent' | 'success' | 'warn'> = {
    text: 'neutral',
    scan: 'neutral',
    queued: 'neutral',
    running: 'accent',
    done: 'success',
    empty: 'warn',
  };
  const label: Record<PageStatus, string> = {
    text: 'Text',
    scan: 'Scan',
    queued: 'Queue',
    running: 'OCR…',
    done: 'Done',
    empty: 'Empty',
  };
  return <Badge tone={tone[status]}>{label[status]}</Badge>;
}
