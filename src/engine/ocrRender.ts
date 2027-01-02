/**
 * Browser half of OCR: pdf.js rasterises one page and hands back the exact inverse mapping, so the
 * recognised boxes can be written back into PDF user space — including pages that carry /Rotate.
 *
 * Loaded lazily by `ocr.ts`; never imported by unit tests.
 */
import { getDocumentProxy } from './render';
import type { OcrPageImage } from './ocr';
import type { ByteArray } from './types';

/**
 * Cap on either side of the OCR canvas.
 *
 * 300 dpi on A4 is 2480×3508 — about 35 MB of pixels. That is the practical ceiling for one page
 * on a mid-range phone, and it is why pages are recognised one at a time.
 */
export const OCR_MAX_SIDE = 3600;

/** Pages the scan-detector will inspect before it stops guessing and treats the rest as scans. */
export const SCAN_PROBE_LIMIT = 40;

export async function renderPageForOcr(bytes: ByteArray, pageIndex: number, dpi = 300): Promise<OcrPageImage> {
  const doc = await getDocumentProxy(bytes);
  const page = await doc.getPage(pageIndex + 1);
  const base = page.getViewport({ scale: 1 });
  const longest = Math.max(base.width, base.height) || 1;
  const requestedScale = dpi / 72;
  const scale = Math.min(requestedScale, OCR_MAX_SIDE / longest);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable on this device');

  // OCR wants black text on white paper even when the PDF paints a transparent or dark page.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);

  try {
    await page.render({ canvasContext: context, viewport }).promise;
  } finally {
    page.cleanup();
  }

  const toPoint = (x: number, y: number): [number, number] => {
    const [px, py] = viewport.convertToPdfPoint(x, y) as number[];
    return [px ?? 0, py ?? 0];
  };

  return {
    image: canvas,
    width: canvas.width,
    height: canvas.height,
    pointsPerPixel: 1 / scale,
    dpi: Math.round(scale * 72),
    toPoint,
    release: () => {
      // Drop the backing store immediately; a 300 dpi A4 canvas held alive across pages is what
      // pushes the WebView into an out-of-memory kill.
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

export interface ScanProbe {
  /** 0-based page index. */
  pageIndex: number;
  /** True when pdf.js already finds text on the page, so OCR is not needed. */
  hasText: boolean;
  characters: number;
}

export interface DetectScannedPagesOptions {
  pages?: number[];
  limit?: number;
  signal?: AbortSignal;
  onPage?: (probe: ScanProbe) => void;
}

/**
 * Cheap per-page probe: a page that already has extractable text does not need OCR.
 * Only the first `limit` pages are inspected — a page we have not probed is treated as a scan,
 * which is the safe direction (OCR still runs, it just may be unnecessary).
 */
export async function detectScannedPages(
  bytes: ByteArray,
  options: DetectScannedPagesOptions = {},
): Promise<ScanProbe[]> {
  const doc = await getDocumentProxy(bytes);
  const total = doc.numPages;
  const requested = options.pages && options.pages.length > 0
    ? options.pages.filter((index) => index >= 0 && index < total)
    : Array.from({ length: total }, (_, index) => index);
  const limit = Math.max(0, options.limit ?? SCAN_PROBE_LIMIT);
  const targets = requested.slice(0, limit);
  const probes: ScanProbe[] = [];

  for (const pageIndex of targets) {
    if (options.signal?.aborted) break;
    let characters = 0;
    try {
      const page = await doc.getPage(pageIndex + 1);
      try {
        const content = await page.getTextContent();
        characters = content.items.reduce((sum, item) => {
          const value = (item as { str?: unknown }).str;
          return sum + (typeof value === 'string' ? value.trim().length : 0);
        }, 0);
      } finally {
        page.cleanup();
      }
    } catch {
      characters = 0;
    }
    const probe: ScanProbe = { pageIndex, hasText: characters >= 12, characters };
    probes.push(probe);
    options.onPage?.(probe);
  }
  return probes;
}
