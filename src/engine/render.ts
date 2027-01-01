/**
 * Browser-only rendering layer (pdf.js + canvas). Never imported by unit tests or by
 * any module on the critical page-manipulation path — it is loaded lazily so the
 * offline engine stays dependency-light and testable.
 */
import { LruCache } from '@/lib/lru';
import { toTextBoxes, type TextBox } from './textBoxes';
import type { ByteArray, PageRasterizer, RasterOptions, RasterPage } from './types';

type PdfjsModule = typeof import('pdfjs-dist');
type PdfjsDocument = Awaited<ReturnType<PdfjsModule['getDocument']>['promise']>;

let pdfjsPromise: Promise<PdfjsModule> | null = null;

const STANDARD_FONT_PATH = `${import.meta.env.BASE_URL}pdfjs/standard_fonts/`;

async function getPdfjs(): Promise<PdfjsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [lib, workerModule] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.mjs'),
        // Bundled by Vite as a real module worker, so the same code path works in the
        // dev preview and inside the Capacitor WebView with no CDN or file:// tricks.
        import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker'),
      ]);
      lib.GlobalWorkerOptions.workerPort = new workerModule.default();
      return lib as unknown as PdfjsModule;
    })();
  }
  return pdfjsPromise;
}

/**
 * Open-document budget.
 *
 * A WeakMap never released anything while the screen held the bytes, so multi-file flows
 * (merge, compare, images→PDF, thumbnails) could keep several fully decoded documents alive.
 * An LRU capped at four keeps the active document pinned in practice and destroys the rest.
 */
const DOCUMENT_CACHE_LIMIT = 4;
const documentCache = new LruCache<ByteArray, Promise<PdfjsDocument>>(DOCUMENT_CACHE_LIMIT, (_key, task) => {
  void task
    .then((doc) => doc.destroy())
    .catch(() => {
      /* already gone */
    });
});

/** Number of documents currently held open (tests assert the cap). */
export function openDocumentCount(): number {
  return documentCache.size;
}

/** Drops every cached document — used when the library is cleared. */
export function releaseDocuments(): void {
  documentCache.clear();
}

/** Loads (and caches) a pdf.js document for a byte array instance. */
export async function getDocumentProxy(bytes: ByteArray, password?: string): Promise<PdfjsDocument> {
  if (!password) {
    const cached = documentCache.get(bytes);
    if (cached) return cached;
    const task = (async () => {
      const pdfjs = await getPdfjs();
      return pdfjs.getDocument({
        data: new Uint8Array(bytes),
        standardFontDataUrl: STANDARD_FONT_PATH,
        useSystemFonts: true,
        isEvalSupported: false,
      }).promise;
    })();
    documentCache.set(bytes, task);
    try {
      return await task;
    } catch (error) {
      documentCache.delete(bytes);
      throw error;
    }
  }

  const pdfjs = await getPdfjs();
  return pdfjs.getDocument({
    data: new Uint8Array(bytes),
    password,
    standardFontDataUrl: STANDARD_FONT_PATH,
    useSystemFonts: true,
    isEvalSupported: false,
  }).promise;
}

export async function releaseDocument(bytes: ByteArray): Promise<void> {
  const task = documentCache.get(bytes);
  documentCache.delete(bytes);
  if (!task) return;
  try {
    const doc = await task;
    await doc.destroy();
  } catch {
    /* already gone */
  }
}

export interface PageViewportInfo {
  width: number;
  height: number;
  rotation: number;
}

export async function getPageViewportInfo(bytes: ByteArray, pageIndex: number): Promise<PageViewportInfo> {
  const doc = await getDocumentProxy(bytes);
  const page = await doc.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale: 1 });
  return { width: viewport.width, height: viewport.height, rotation: viewport.rotation };
}

export interface RenderPageOptions {
  scale?: number;
  background?: string;
  /** Multiplies the backing store for crisp rendering on high-DPI screens. */
  pixelRatio?: number;
  grayscale?: boolean;
}

/**
 * Luminance conversion (Rec. 601) done on the real pixels. A CSS/canvas filter is not
 * used because pdf.js paints through its own context and can reset filter state mid-page.
 */
function desaturateCanvas(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = frame.data;
  for (let index = 0; index < pixels.length; index += 4) {
    const gray = Math.round((pixels[index] ?? 0) * 0.299 + (pixels[index + 1] ?? 0) * 0.587 + (pixels[index + 2] ?? 0) * 0.114);
    pixels[index] = gray;
    pixels[index + 1] = gray;
    pixels[index + 2] = gray;
  }
  context.putImageData(frame, 0, 0);
}

/** Renders a page onto a canvas sized to the requested scale. */
/**
 * Hard ceiling for any rasterised page, in device pixels per side.
 * A 23 MB A3-ish drawing at 2x used to allocate ~40 MB per canvas; several of those at once
 * (thumbnail grid + reader page + export) is what killed the WebView on device.
 */
export const MAX_RENDER_SIDE = 2600;

export async function renderPageToCanvas(
  bytes: ByteArray,
  pageIndex: number,
  options: RenderPageOptions = {},
): Promise<HTMLCanvasElement> {
  const requested = (options.scale ?? 1.4) * (options.pixelRatio ?? 1);
  const doc = await getDocumentProxy(bytes);
  const page = await doc.getPage(pageIndex + 1);
  const base = page.getViewport({ scale: 1 });
  const longest = Math.max(base.width, base.height) || 1;
  const scale = Math.min(requested, MAX_RENDER_SIDE / longest);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable on this device');

  context.fillStyle = options.background ?? '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);

  try {
    await page.render({ canvasContext: context, viewport }).promise;
  } finally {
    // pdf.js keeps decoded fonts/images on the page object for a re-render we never do here.
    // Releasing them is the difference between a flat and a growing memory profile on long files.
    page.cleanup();
  }
  if (options.grayscale) desaturateCanvas(canvas);
  return canvas;
}

export function canvasToDataUrl(canvas: HTMLCanvasElement, format: 'png' | 'jpeg' = 'jpeg', quality = 0.85): string {
  return canvas.toDataURL(format === 'png' ? 'image/png' : 'image/jpeg', quality);
}

export async function canvasToRaster(
  canvas: HTMLCanvasElement,
  format: 'png' | 'jpeg',
  quality: number,
): Promise<RasterPage> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, format === 'png' ? 'image/png' : 'image/jpeg', quality);
  });
  if (!blob) throw new Error('Could not encode the rendered page');
  const data = new Uint8Array(await blob.arrayBuffer());
  return {
    data,
    mimeType: format === 'png' ? 'image/png' : 'image/jpeg',
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Renders a page and returns a revocable object URL.
 * Data URLs were used before: they stayed in memory forever and a page grid of a 239-page
 * document was enough to push the WebView into an out-of-memory kill (the black screen).
 */
export async function renderPageThumbnailUrl(
  bytes: ByteArray,
  pageIndex: number,
  targetWidth = 150,
): Promise<string> {
  const doc = await getDocumentProxy(bytes);
  const page = await doc.getPage(pageIndex + 1);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.max(0.12, Math.min(2, targetWidth / base.width));
  const canvas = await renderPageToCanvas(bytes, pageIndex, { scale });
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', 0.7);
  });
  // Free the backing store immediately; the blob owns the pixels from here.
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('Could not encode the page thumbnail');
  // jsdom and some older WebViews have no object URLs; fall back to a data URL there.
  if (typeof URL.createObjectURL !== 'function') {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Could not read the page thumbnail'));
      reader.readAsDataURL(blob);
    });
  }
  return URL.createObjectURL(blob);
}

/** Renders a page as a revocable image URL for the reader canvas. */
export async function renderPageImageUrl(
  bytes: ByteArray,
  pageIndex: number,
  options: RenderPageOptions & { quality?: number } = {},
): Promise<string> {
  const canvas = await renderPageToCanvas(bytes, pageIndex, options);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', options.quality ?? 0.9);
  });
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('Could not encode the page');
  if (typeof URL.createObjectURL !== 'function') {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Could not read the page'));
      reader.readAsDataURL(blob);
    });
  }
  return URL.createObjectURL(blob);
}

/** Renders a page and returns a thumbnail data URL. */
export async function renderPageThumbnail(
  bytes: ByteArray,
  pageIndex: number,
  targetWidth = 150,
): Promise<string> {
  const doc = await getDocumentProxy(bytes);
  const page = await doc.getPage(pageIndex + 1);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.max(0.12, Math.min(2, targetWidth / base.width));
  const canvas = await renderPageToCanvas(bytes, pageIndex, { scale });
  return canvasToDataUrl(canvas, 'jpeg', 0.72);
}

/** The default rasterizer used by compression and PDF→image export in the app. */
export const rasterizePage: PageRasterizer = async (
  bytes: ByteArray,
  pageIndex: number,
  options: RasterOptions,
): Promise<RasterPage> => {
  const canvas = await renderPageToCanvas(bytes, pageIndex, {
    scale: options.scale,
    background: options.background ?? '#ffffff',
    grayscale: options.grayscale,
  });
  return canvasToRaster(canvas, options.format, options.quality ?? 0.8);
};

/**
 * Rasterizer handed to compression and PDF→images.
 *
 * In a WebView with OffscreenCanvas this runs in a worker, so the page never freezes mid-job;
 * anywhere else it stays the proven main-thread renderer.
 */
export async function getBrowserRasterizer(): Promise<PageRasterizer> {
  const { workerRasterizer } = await import('./rasterClient');
  return workerRasterizer(rasterizePage);
}

export interface PdfJsMetadata {
  pageCount: number;
  title?: string;
  author?: string;
  subject?: string;
  creator?: string;
  producer?: string;
  creationDate?: string;
  keywords?: string;
}

export async function readPdfJsMetadata(bytes: ByteArray): Promise<PdfJsMetadata> {
  const doc = await getDocumentProxy(bytes);
  const data = await doc.getMetadata();
  const info = (data.info ?? {}) as Record<string, unknown>;
  const str = (value: unknown): string | undefined =>
    typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
  return {
    pageCount: doc.numPages,
    title: str(info.Title),
    author: str(info.Author),
    subject: str(info.Subject),
    creator: str(info.Creator),
    producer: str(info.Producer),
    creationDate: str(info.CreationDate),
    keywords: str(info.Keywords),
  };
}

export interface QuickDocInfo {
  pageCount: number;
  encrypted: boolean;
  fileSize: number;
  metadata: {
    title?: string;
    author?: string;
    subject?: string;
    keywords?: string;
    creator?: string;
    producer?: string;
    creationDate?: string;
    modificationDate?: string;
  };
  firstPage: { width: number; height: number; rotation: number } | null;
}

const pdfDate = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string' || raw.length === 0) return undefined;
  const digits = raw.replace(/^D:/, '');
  const match = digits.match(/^(\d{4})(\d{2})?(\d{2})?/);
  if (!match) return raw;
  const [, year, month, day] = match;
  return [year, month ?? '01', day ?? '01'].join('-');
};

/**
 * Opens a document with pdf.js only — the renderer we need anyway.
 *
 * The reader used to run a full pdf-lib parse (`inspectPdf`) before showing anything, which on a
 * 23 MB / 239-page file froze the tap for seconds and was the main source of "lag then it goes
 * black". This returns the same facts (pages, size, encryption, metadata, page 1 geometry) from a
 * single pdf.js document that the page canvas reuses.
 */
export async function inspectDocument(bytes: ByteArray): Promise<QuickDocInfo> {
  const fileSize = bytes.length;
  try {
    const doc = await getDocumentProxy(bytes);
    const pageCount = doc.numPages;
    const meta = await doc.getMetadata().catch(() => null);
    const raw = (meta?.info ?? {}) as Record<string, unknown>;
    const text = (key: string): string | undefined => {
      const value = raw[key];
      return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
    };
    let firstPage: QuickDocInfo['firstPage'] = null;
    try {
      const page = await doc.getPage(1);
      const viewport = page.getViewport({ scale: 1 });
      firstPage = { width: viewport.width, height: viewport.height, rotation: viewport.rotation };
    } catch {
      /* a document with no readable first page is still a document */
    }
    return {
      pageCount,
      encrypted: false,
      fileSize,
      metadata: {
        title: text('Title'),
        author: text('Author'),
        subject: text('Subject'),
        keywords: text('Keywords'),
        creator: text('Creator'),
        producer: text('Producer'),
        creationDate: pdfDate(raw.CreationDate),
        modificationDate: pdfDate(raw.ModDate),
      },
      firstPage,
    };
  } catch (error) {
    // pdf.js signals password protection with a named exception instead of parsing the file twice.
    if ((error as { name?: string } | null)?.name === 'PasswordException') {
      return { pageCount: 0, encrypted: true, fileSize, metadata: {}, firstPage: null };
    }
    throw error;
  }
}

export interface PageGeometry {
  width: number;
  height: number;
}

/** Page box for every page, in PDF points — the scroll reader needs these to lay out pages. */
export async function getPageSizes(bytes: ByteArray): Promise<PageGeometry[]> {
  const doc = await getDocumentProxy(bytes);
  const sizes: PageGeometry[] = [];
  for (let index = 0; index < doc.numPages; index += 1) {
    const page = await doc.getPage(index + 1);
    const viewport = page.getViewport({ scale: 1 });
    sizes.push({ width: viewport.width, height: viewport.height });
    page.cleanup();
  }
  return sizes;
}

export interface PdfOutlineEntry {
  title: string;
  /** Zero-based target page, or null when the destination cannot be resolved. */
  pageIndex: number | null;
  depth: number;
}

/** Flattens the PDF outline (table of contents) into a list the reader can render. */
export async function getOutline(bytes: ByteArray): Promise<PdfOutlineEntry[]> {
  const doc = await getDocumentProxy(bytes);
  const raw = await doc.getOutline();
  if (!raw || raw.length === 0) return [];

  const resolvePage = async (item: { dest?: unknown }): Promise<number | null> => {
    try {
      let destination = item.dest;
      if (typeof destination === 'string') {
        destination = await doc.getDestination(destination);
      }
      if (!Array.isArray(destination) || destination.length === 0) return null;
      const ref = destination[0] as Parameters<typeof doc.getPageIndex>[0];
      return await doc.getPageIndex(ref);
    } catch {
      return null;
    }
  };

  const entries: PdfOutlineEntry[] = [];
  const walk = async (items: typeof raw, depth: number): Promise<void> => {
    for (const item of items) {
      if (item.title && typeof item.title === 'string') {
        entries.push({ title: item.title.trim(), pageIndex: await resolvePage(item), depth });
      }
      const children = (item as { items?: typeof raw }).items;
      if (children && children.length > 0 && depth < 6) await walk(children, depth + 1);
    }
  };
  await walk(raw, 0);
  return entries.slice(0, 400);
}

/** Plain text of one page, for the reader's "copy this page" action. */
export async function getPageTextString(bytes: ByteArray, pageIndex: number): Promise<string> {
  const doc = await getDocumentProxy(bytes);
  const page = await doc.getPage(pageIndex + 1);
  try {
    const content = await page.getTextContent();
    return content.items
      .map((item) => (typeof (item as { str?: unknown }).str === 'string' ? (item as { str: string }).str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  } finally {
    page.cleanup();
  }
}

/**
 * Positioned text boxes for one page, normalised 0..1 for the reader's selection layer.
 *
 * Reads the pdf.js viewport first so rotated pages map correctly, and cleans the page up afterwards
 * so a 300-page document does not accumulate parsed operator lists.
 */
export async function getPageTextBoxes(bytes: ByteArray, pageIndex: number): Promise<TextBox[]> {
  const doc = await getDocumentProxy(bytes);
  const page = await doc.getPage(pageIndex + 1);
  try {
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    // pdf.js text items carry the fields the pure mapper needs; the cast keeps pdf.js types out.
    const items = content.items as unknown as Parameters<typeof toTextBoxes>[0];
    return toTextBoxes(items, { width: viewport.width, height: viewport.height, transform: viewport.transform as unknown as number[] });
  } finally {
    page.cleanup();
  }
}
