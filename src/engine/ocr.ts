/**
 * Offline OCR (Phase 6) — orchestration, invisible text layer and the plain-text export.
 *
 * Everything here is framework-free and DOM-free so it can be unit-tested in Node: the two
 * environment-specific steps (rasterising a page and recognising text) are injected. In the app
 * they resolve to `ocrRender.ts` (pdf.js → canvas) and `ocrTesseract.ts` (tesseract.js worker).
 *
 * Two honesty rules shape this module:
 *  - An empty OCR result is *not* a success. If no page produced a single word we throw, rather
 *    than hand back a "searchable" PDF that searches like a blank sheet.
 *  - The invisible text layer is limited to what the standard WinAnsi font can encode. Urdu and
 *    Arabic words are still recognised and still exported in the .txt file, and the UI says so.
 */
import { StandardFonts, type PDFFont, type PDFPage } from '@cantoo/pdf-lib';
import { PdfToolError } from './errors';
import { traceOcr } from './ocrTrace';
import { loadPdf, savePdf } from './pdfdoc';
import type { ByteArray, ProgressReport, ToolOutput } from './types';

export type OcrLang = 'eng' | 'urd' | 'ara';

export const OCR_LANGUAGES: { code: OcrLang; label: string; native: string }[] = [
  { code: 'eng', label: 'English', native: 'English' },
  { code: 'urd', label: 'Urdu', native: 'اردو' },
  { code: 'ara', label: 'Arabic', native: 'العربية' },
];

/**
 * Target scan resolution.
 *
 * 300 dpi on A4 is 8.7 megapixels of pixels per page, and tesseract's cost scales with them: on a
 * mid-range phone that was the single biggest reason a ten-page scan felt like a coffee break.
 * 200 dpi keeps every glyph of normal 10-12 pt print (it is the floor where small print survives)
 * at 56% of the pixels, and 150 dpi is offered for dense text where speed matters more than the
 * last percent of accuracy.
 */
export const OCR_DPI = 200;

/** The three resolutions the screen offers, with the reason each one exists. */
export const OCR_QUALITY = [
  { id: 'fast', dpi: 150, label: 'Fast', hint: 'Dense typed pages' },
  { id: 'balanced', dpi: 200, label: 'Balanced', hint: 'Normal print · default' },
  { id: 'sharp', dpi: 300, label: 'Sharp', hint: 'Small print, slower' },
] as const;

export type OcrQuality = (typeof OCR_QUALITY)[number]['id'];

/** Pages are recognised on this many lanes at most; two WASM heaps fit, four do not. */
export const OCR_MAX_LANES = 2;

/** Below this many pages the second lane costs more (worker boot) than it saves. */
const LANE_MIN_PAGES = 4;

/**
 * How many recognition lanes to use when the caller does not say.
 *
 * A lane is a WASM worker at full tilt, and the device harness found the hard edge of that: two
 * lanes on a two-core emulator starved the WebView's own thread, so the screen stopped answering
 * while the engine worked. Half the cores, capped at two, keeps the UI alive.
 */
export function defaultLaneCount(pageCount: number, hardwareConcurrency?: number): number {
  if (pageCount < LANE_MIN_PAGES) return 1;
  const cores =
    hardwareConcurrency ??
    (typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : LANE_MIN_PAGES);
  if (!cores || cores < 4) return 1;
  return Math.min(OCR_MAX_LANES, Math.floor(cores / 2));
}

/**
 * Races a promise against the cancel signal. Cancel is a user action, so it has to win even when the
 * engine itself is stuck inside a WASM call that will never settle.
 */
function raceAbort<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  if (signal.aborted) return Promise.reject(cancelledError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(cancelledError());
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

/** Wall-clock helper that survives a browser without performance.now. */
function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export interface OcrBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrLine extends OcrBox {
  text: string;
  confidence: number;
}

export interface OcrPageText {
  text: string;
  confidence: number;
  lines: OcrLine[];
}

/** One rasterised page plus the exact mapping back into PDF user space. */
export interface OcrPageImage {
  /** Handed straight to the recogniser (a canvas in the app, anything in tests). */
  image: unknown;
  width: number;
  height: number;
  /** PDF points per image pixel. */
  pointsPerPixel: number;
  /** Rasterisation resolution, handed to the engine so it never has to guess. */
  dpi?: number;
  /** Image pixel (top-left origin) → PDF user space point. */
  toPoint: (x: number, y: number) => [number, number];
  /** Frees the backing canvas as soon as recognition is done. */
  release?: () => void;
}

export type OcrRenderer = (bytes: ByteArray, pageIndex: number, dpi: number) => Promise<OcrPageImage>;

export type OcrRecognizer = (
  page: OcrPageImage,
  languages: OcrLang[],
  onPageProgress: (fraction: number, label?: string) => void,
) => Promise<OcrPageText>;

export interface OcrDeps {
  render?: OcrRenderer;
  recognize?: OcrRecognizer;
  /** Called with the live worker so UI cancel can stop a page that is already running. */
  onEngine?: (engine: { terminate: () => Promise<void> | void }) => void;
}

export interface OcrPageSummary {
  /** 1-based page number, as printed in the text export. */
  page: number;
  words: number;
  confidence: number;
  /** False when the page produced no readable words (blank or unreadable scan). */
  recognised: boolean;
}

export interface OcrOptions {
  languages: OcrLang[];
  /** 0-based page indexes to process. Default: every page. */
  pages?: number[];
  dpi?: number;
  password?: string;
  fileName?: string;
  onProgress?: ProgressReport;
  signal?: AbortSignal;
  deps?: OcrDeps;
  /** Fired when a page starts, so the studio can show a live per-page state. */
  onPageStart?: (pageIndex: number) => void;
  /** Fired after each page, with the real word count and confidence for that page. */
  onPageDone?: (summary: OcrPageSummary) => void;
  /** Recognition lanes. Defaults to 2 for four pages or more, 1 below that. Capped at 2. */
  concurrency?: number;
}

export interface OcrResult extends ToolOutput {
  /** The recognised text of every processed page, as written to the .txt export. */
  text: string;
  pagesProcessed: OcrPageSummary[];
  confidence: number;
  /** Pages in the chosen range that produced no words at all. */
  emptyPages: number[];
}

const MAX_LINES_PER_PAGE = 4_000;
const MAX_CHARS_PER_PAGE = 40_000;

/**
 * Typographic characters a general-purpose font would encode but that a standard PDF font cannot
 * address byte-for-byte. Mapping them to their ASCII twin keeps the words searchable instead of
 * silently deleting the punctuation (or, worse, the whole line).
 */
const ASCII_FALLBACK: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201a': ',',
  '\u201c': '"',
  '\u201d': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u2015': '-',
  '\u2212': '-',
  '\u2026': '...',
  '\u2022': '*',
  '\u00a0': ' ',
  '\u2009': ' ',
  '\u202f': ' ',
  '\u00ad': '-',
  '\u20ac': 'EUR',
};

/**
 * Characters the standard WinAnsi (Helvetica) font can encode. Everything else — Urdu, Arabic,
 * CJK — cannot be written by a standard PDF font, so it stays out of the invisible layer and is
 * carried by the .txt export instead.
 */
export function winAnsiSafe(text: string, limit = MAX_CHARS_PER_PAGE): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    // Newlines/tabs become spaces: joining them away would glue two words into one.
    if (code === 9 || code === 10 || code === 13) {
      out += ' ';
      continue;
    }
    if (code < 0x20 || code === 0x7f) continue;
    const mapped = ASCII_FALLBACK[char];
    if (mapped !== undefined) {
      out += mapped;
    } else if (code <= 0xff) {
      out += char;
    }
    if (out.length >= limit) break;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Removes characters a standard PDF font cannot represent, keeping word spacing intact. */
export function textLayerText(text: string): string {
  return winAnsiSafe(text).replace(/[^\x20-\x7e\xa0-\xff]/g, '');
}

function cancelledError(): PdfToolError {
  return new PdfToolError('OCR_CANCELLED');
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw cancelledError();
}

/** tesseract's box shape, in image pixels. */
export interface OcrPixels {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface TesseractLineLike {
  text?: string;
  confidence?: number;
  bbox?: OcrPixels;
}

/** Flattens tesseract's block → paragraph → line tree into the flat lines we draw. */
export function linesFromBlocks(blocks: unknown): OcrLine[] {
  const lines: OcrLine[] = [];
  if (!Array.isArray(blocks)) return lines;
  for (const block of blocks as { paragraphs?: unknown }[]) {
    const paragraphs = Array.isArray(block?.paragraphs) ? block.paragraphs : [];
    for (const paragraph of paragraphs as { lines?: unknown }[]) {
      const paragraphLines = Array.isArray(paragraph?.lines) ? paragraph.lines : [];
      for (const line of paragraphLines as TesseractLineLike[]) {
        const text = (line?.text ?? '').replace(/\s+/g, ' ').trim();
        const box = line?.bbox;
        if (text.length === 0 || !box) continue;
        const width = Math.max(0, box.x1 - box.x0);
        const height = Math.max(0, box.y1 - box.y0);
        if (width <= 0 || height <= 0) continue;
        lines.push({
          text,
          confidence: typeof line.confidence === 'number' ? line.confidence : 0,
          x: box.x0,
          y: box.y0,
          width,
          height,
        });
      }
    }
  }
  return lines;
}

/** Normalises whatever the recogniser returned into the shape the writer expects. */
export function normalisePageText(raw: OcrPageText | null | undefined): OcrPageText {
  const lines = (raw?.lines ?? [])
    .map((line) => ({
      ...line,
      text: (line.text ?? '').trim(),
    }))
    .filter((line) => line.text.length > 0)
    .slice(0, MAX_LINES_PER_PAGE);
  return {
    text: (raw?.text ?? '').trim(),
    confidence: Number.isFinite(raw?.confidence) ? Math.round(raw?.confidence ?? 0) : 0,
    lines,
  };
}

/**
 * Writes the invisible text layer for one page.
 *
 * The layer is real text in the content stream (not an image), which is what makes the output
 * searchable in PageForge's reader and in other viewers. Opacity 0 keeps the scan visible.
 */
function writeTextLayer(page: PDFPage, font: PDFFont, pageText: OcrPageText, image: OcrPageImage): number {
  let written = 0;
  for (const line of pageText.lines) {
    const safe = textLayerText(line.text);
    if (safe.length === 0) continue;
    const size = Math.max(1, Math.min(96, line.height * image.pointsPerPixel * 0.92));
    // 0.82 of the box height lands on the line's baseline: low enough not to float above the
    // printed text, high enough that selection rectangles cover the words.
    const [x, y] = image.toPoint(line.x, line.y + line.height * 0.82);
    try {
      page.drawText(safe, { x, y, size, font, opacity: 0 });
      written += 1;
    } catch {
      // A single pathological line must not abort a whole page of good text.
    }
  }
  return written;
}

/** Builds the .txt export: page markers first, then the recognised text. */
export function buildTextExport(rows: { page: number; text: string }[]): string {
  return rows
    .map((row) => {
      const body = row.text.trim();
      return `--- Page ${row.page} ---\n${body.length > 0 ? body : '(no readable text)'}`;
    })
    .join('\n\n');
}

export function textFileName(fileName: string | undefined, suffix = '-ocr'): string {
  const base = (fileName ?? 'document.pdf').replace(/\.[^.]+$/, '');
  return `${base}${suffix}.txt`;
}

function pdfFileName(fileName: string | undefined, suffix = '-searchable.pdf'): string {
  const base = (fileName ?? 'document.pdf').replace(/\.[^.]+$/, '');
  return `${base}${suffix}`;
}

async function defaultRender(bytes: ByteArray, pageIndex: number, dpi: number): Promise<OcrPageImage> {
  const { renderPageForOcr } = await import('./ocrRender');
  return renderPageForOcr(bytes, pageIndex, dpi);
}

async function defaultRecognizer(
  page: OcrPageImage,
  languages: OcrLang[],
  onPageProgress: (fraction: number, label?: string) => void,
): Promise<OcrPageText> {
  const { recogniseWithTesseract } = await import('./ocrTesseract');
  return recogniseWithTesseract(page, languages, onPageProgress);
}

/**
 * Runs OCR over the chosen pages and returns a searchable PDF plus the recognised text.
 *
 * Pages are processed one at a time on a single worker: a phone cannot hold two 300 dpi A4
 * canvases and two WASM heaps at once, and the memory spike is what kills the WebView.
 */
export async function ocrPdf(bytes: ByteArray, options: OcrOptions): Promise<OcrResult> {
  const languages = [...new Set(options.languages ?? [])];
  if (languages.length === 0) {
    throw new PdfToolError('INVALID_RANGE', 'Choose at least one OCR language');
  }
  const dpi = Math.max(150, Math.min(400, options.dpi ?? OCR_DPI));
  const render = options.deps?.render ?? defaultRender;
  const recognize = options.deps?.recognize ?? defaultRecognizer;
  const report = options.onProgress;
  /**
   * Tesseract's logger fires per layout block, which is hundreds of times a second. Forwarding every
   * one of them re-rendered the whole studio (page grid included) on the main thread and made real
   * device runs feel frozen, so progress is coalesced: at most ~8 updates a second, and never twice
   * for the same percent.
   */
  let lastPercent = -1;
  let lastLabel: string | undefined;
  let lastAt = 0;
  const reportProgress = (fraction: number, label?: string) => {
    if (!report) return;
    const percent = Math.round(Math.min(0.96, Math.max(0.02, fraction)) * 100);
    const stamp = now();
    const labelChanged = label !== lastLabel;
    if (percent === lastPercent && !labelChanged) return;
    if (!labelChanged && stamp - lastAt < 120) return;
    lastPercent = percent;
    lastLabel = label;
    lastAt = stamp;
    report(percent / 100, label);
  };

  traceOcr('run begin', `${dpi} dpi, ${(options.pages ?? []).length || 'all'} pages`);
  report?.(0.01, 'Opening the document');
  const source = await loadPdf(bytes, { password: options.password });
  const pageCount = source.getPageCount();

  const requested = options.pages && options.pages.length > 0
    ? [...new Set(options.pages)].filter((index) => index >= 0 && index < pageCount).sort((a, b) => a - b)
    : Array.from({ length: pageCount }, (_, index) => index);
  if (requested.length === 0) {
    throw new PdfToolError('EMPTY_SELECTION');
  }

  // Re-open through pdf-lib: the source document above is only used for page geometry, and
  // drawing into a fresh load keeps annotations/fields of the source untouched by pdf.js.
  const doc = await loadPdf(bytes, { password: options.password });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();

  const summaries: OcrPageSummary[] = [];
  const textRows: { page: number; text: string }[] = [];
  const emptyPages: number[] = [];
  let drawnLines = 0;
  let droppedLines = 0;

  const lanes = Math.max(
    1,
    Math.min(OCR_MAX_LANES, Math.round(options.concurrency ?? defaultLaneCount(requested.length))),
  );
  const pageDurations: number[] = [];

  try {
    // Waves of `lanes` pages: every lane rasterises and recognises its own page, then the results
    // are written back in page order. Two 200 dpi A4 canvases plus two WASM heaps is the ceiling a
    // mid-range phone survives; that is why this is 2 and not "as many as you like".
    for (let waveStart = 0; waveStart < requested.length; waveStart += lanes) {
      throwIfAborted(options.signal);
      const wave = requested.slice(waveStart, waveStart + lanes);
      for (const pageIndex of wave) options.onPageStart?.(pageIndex);

      const settled = await Promise.allSettled(
        wave.map(async (pageIndex) => {
          const label = `Page ${pageIndex + 1} of ${pageCount}`;
          let pageImage: OcrPageImage | null = null;
          const started = now();
          try {
            traceOcr('render start', `page ${pageIndex + 1} ${dpi} dpi`);
            pageImage = await render(bytes, pageIndex, dpi);
            traceOcr('render done', `${pageImage.width}×${pageImage.height}`);
            throwIfAborted(options.signal);
            traceOcr('recognize start', `page ${pageIndex + 1}`);
            const recognised = normalisePageText(
              await raceAbort(recognize(pageImage, languages, (fraction, note) => {
                const inner = Math.min(0.96, Math.max(0, fraction));
                reportProgress(
                  (waveStart + inner) / requested.length,
                  note ? `${label} · ${note}` : label,
                );
              }), options.signal),
            );
            traceOcr('recognize done', `${recognised.lines.length} lines`);
            return { pageIndex, pageImage, recognised, duration: now() - started };
          } catch (error) {
            pageImage?.release?.();
            throw error;
          }
        }),
      );

      // One bad page must not leave the other lane's canvas alive: release what succeeded, then fail.
      const failed = settled.find((entry) => entry.status === 'rejected');
      if (failed && failed.status === 'rejected') {
        for (const entry of settled) {
          if (entry.status === 'fulfilled') entry.value.pageImage.release?.();
        }
        throw failed.reason;
      }
      const outcomes = settled.flatMap((entry) => (entry.status === 'fulfilled' ? [entry.value] : []));

      // Write in page order, whatever order the lanes finished in.
      for (const outcome of outcomes) {
        const { pageIndex, pageImage, recognised, duration } = outcome;
        try {
          throwIfAborted(options.signal);
          const target = pages[pageIndex];
          const words = recognised.lines.reduce(
            (total, textLine) => total + textLine.text.split(/\s+/).filter(Boolean).length,
            0,
          );
          if (target && recognised.lines.length > 0) {
            const written = writeTextLayer(target, font, recognised, pageImage);
            drawnLines += written;
            droppedLines += recognised.lines.length - written;
          }

          if (words === 0) emptyPages.push(pageIndex + 1);
          const summary: OcrPageSummary = {
            page: pageIndex + 1,
            words,
            confidence: recognised.confidence,
            recognised: words > 0,
          };
          summaries.push(summary);
          options.onPageDone?.(summary);
          textRows.push({ page: pageIndex + 1, text: recognised.text });
          pageDurations.push(duration);
        } finally {
          pageImage.release?.();
        }
      }
      reportProgress(
        Math.min(0.96, (waveStart + wave.length) / requested.length),
        `Page ${wave[wave.length - 1]! + 1} of ${pageCount} done`,
      );
    }
  } catch (error) {
    if (error instanceof PdfToolError && error.code === 'OCR_CANCELLED') throw error;
    if (options.signal?.aborted) throw cancelledError();
    if (error instanceof PdfToolError) throw error;
    throw new PdfToolError('OCR_FAILED', error instanceof Error ? error.message : String(error));
  }

  const recognisedPages = summaries.filter((summary) => summary.recognised);
  if (recognisedPages.length === 0) {
    throw new PdfToolError('NO_OCR_TEXT');
  }

  report?.(0.97, 'Writing the searchable PDF');
  const outputBytes = await savePdf(doc);
  const confidence = Math.round(
    recognisedPages.reduce((total, summary) => total + summary.confidence, 0) / recognisedPages.length,
  );
  const text = buildTextExport(textRows);
  const notes = [
    `Searchable PDF ready — ${recognisedPages.length} of ${requested.length} pages had readable text`,
    `Average confidence ${confidence}% · text layer stays on this device`,
  ];
  const averageMs =
    pageDurations.length > 0
      ? Math.round(pageDurations.reduce((total, value) => total + value, 0) / pageDurations.length)
      : 0;
  if (averageMs > 0) {
    notes.push(
      `${(averageMs / 1000).toFixed(1)} s per page at ${dpi} dpi${
        lanes > 1 ? ` on ${lanes} lanes` : ''
      } — measured on this device`,
    );
  }
  if (emptyPages.length > 0) {
    notes.push(`${emptyPages.length} page${emptyPages.length === 1 ? '' : 's'} produced no words (blank or too faint)`);
  }
  if (droppedLines > 0) {
    notes.push(`${droppedLines} line${droppedLines === 1 ? '' : 's'} outside the Latin text layer — the .txt export keeps them`);
  }

  return {
    bytes: outputBytes,
    fileName: pdfFileName(options.fileName),
    mimeType: 'application/pdf',
    size: outputBytes.byteLength,
    pageCount,
    notes,
    metrics: {
      pagesRequested: requested.length,
      pagesRecognised: recognisedPages.length,
      emptyPages: emptyPages.length,
      averageConfidence: confidence,
      textLayerLines: drawnLines,
      droppedLines,
      languages: languages.join('+'),
      dpi,
      lanes,
      averageMs,
    },
    text,
    pagesProcessed: summaries,
    confidence,
    emptyPages,
  };
}

/** The .txt companion file (same recognised text, no PDF around it). */
export function ocrTextOutput(result: OcrResult, fileName?: string): ToolOutput {
  const bytes = new TextEncoder().encode(result.text.endsWith('\n') ? result.text : `${result.text}\n`);
  return {
    bytes,
    fileName: textFileName(fileName ?? result.fileName),
    mimeType: 'text/plain',
    size: bytes.byteLength,
    pageCount: result.pageCount,
    notes: [`Plain text export — ${result.pagesProcessed.length} pages`],
    metrics: { ...result.metrics },
  };
}

/**
 * Stops the tesseract worker immediately. Imported lazily so the UI can call it from a Cancel
 * button without pulling the OCR runtime into screens that never use it.
 */
export async function stopOcrEngine(): Promise<void> {
  try {
    const module = await import('./ocrTesseract');
    await module.terminateOcrEngine();
  } catch {
    /* worker was never started */
  }
}

/** Re-exported for the UI so it can show the real cost of the feature. */
export { OCR_ASSET_BYTES } from './ocrAssets.generated';
