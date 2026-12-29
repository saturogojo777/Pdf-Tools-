/**
 * Browser-only rendering layer (pdf.js + canvas). Never imported by unit tests or by
 * any module on the critical page-manipulation path — it is loaded lazily so the
 * offline engine stays dependency-light and testable.
 */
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

const documentCache = new WeakMap<Uint8Array, Promise<PdfjsDocument>>();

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
export async function renderPageToCanvas(
  bytes: ByteArray,
  pageIndex: number,
  options: RenderPageOptions = {},
): Promise<HTMLCanvasElement> {
  const scale = options.scale ?? 1.4;
  const pixelRatio = options.pixelRatio ?? 1;
  const doc = await getDocumentProxy(bytes);
  const page = await doc.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale: scale * pixelRatio });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable on this device');

  context.fillStyle = options.background ?? '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: context, viewport }).promise;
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

export async function getBrowserRasterizer(): Promise<PageRasterizer> {
  return rasterizePage;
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
