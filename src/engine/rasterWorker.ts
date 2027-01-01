/// <reference lib="webworker" />

/**
 * Raster worker: pdf.js + OffscreenCanvas off the UI thread.
 *
 * Compression and PDF→images used to render every page on the main thread, so a 239-page job
 * froze scrolling and taps between frames. The engine already takes a `PageRasterizer`, so this
 * worker simply becomes an alternative implementation of that function.
 *
 * pdf.js still needs its own parse worker; setting `workerSrc` to the emitted module URL lets it
 * nest a dedicated worker when the platform allows it, and fall back to pdf.js's in-thread fake
 * worker (still this worker, not the UI thread) when it does not.
 */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Keep every rasterised page bounded — same ceiling as the main-thread renderer. */
const MAX_RENDER_SIDE = 2600;
const STANDARD_FONT_PATH = '/pdfjs/standard_fonts/';

type OpenMessage = { type: 'open'; id: number; bytes: ArrayBuffer };
type RenderMessage = {
  type: 'render';
  id: number;
  pageIndex: number;
  scale: number;
  format: 'png' | 'jpeg';
  quality: number;
  background?: string;
  grayscale?: boolean;
};
type CloseMessage = { type: 'close'; id: number };
type Incoming = OpenMessage | RenderMessage | CloseMessage;

interface Session {
  doc: Promise<pdfjs.PDFDocumentProxy>;
}

const sessions = new Map<number, Session>();
const scope = self as unknown as DedicatedWorkerGlobalScope;

function desaturate(context: OffscreenCanvasRenderingContext2D, width: number, height: number): void {
  const image = context.getImageData(0, 0, width, height);
  const data = image.data;
  for (let index = 0; index < data.length; index += 4) {
    const grey = 0.299 * (data[index] ?? 0) + 0.587 * (data[index + 1] ?? 0) + 0.114 * (data[index + 2] ?? 0);
    data[index] = grey;
    data[index + 1] = grey;
    data[index + 2] = grey;
  }
  context.putImageData(image, 0, 0);
}

async function renderPage(message: RenderMessage): Promise<void> {
  const session = sessions.get(message.id);
  if (!session) throw new Error('That document is no longer open');
  const doc = await session.doc;
  const page = await doc.getPage(message.pageIndex + 1);
  try {
    const base = page.getViewport({ scale: 1 });
    const longest = Math.max(base.width, base.height) || 1;
    const scale = Math.min(message.scale, MAX_RENDER_SIDE / longest);
    const viewport = page.getViewport({ scale });
    const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('OffscreenCanvas 2D context unavailable');

    context.fillStyle = message.background ?? '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context as unknown as CanvasRenderingContext2D, viewport }).promise;
    if (message.grayscale) desaturate(context, canvas.width, canvas.height);

    const blob = await canvas.convertToBlob({
      type: message.format === 'png' ? 'image/png' : 'image/jpeg',
      quality: message.format === 'png' ? undefined : message.quality,
    });
    const data = await blob.arrayBuffer();
    scope.postMessage(
      {
        type: 'rendered',
        id: message.id,
        pageIndex: message.pageIndex,
        data,
        width: canvas.width,
        height: canvas.height,
        mimeType: blob.type,
      },
      [data],
    );
  } finally {
    page.cleanup();
  }
}

scope.onmessage = (event: MessageEvent<Incoming>) => {
  const message = event.data;
  if (message.type === 'open') {
    const doc = pdfjs.getDocument({
      data: new Uint8Array(message.bytes),
      standardFontDataUrl: STANDARD_FONT_PATH,
      useSystemFonts: true,
      isEvalSupported: false,
    }).promise;
    sessions.set(message.id, { doc });
    void doc
      .then((proxy) => scope.postMessage({ type: 'opened', id: message.id, pages: proxy.numPages }))
      .catch((error: unknown) =>
        scope.postMessage({ type: 'error', id: message.id, message: error instanceof Error ? error.message : String(error) }),
      );
    return;
  }

  if (message.type === 'render') {
    void renderPage(message).catch((error: unknown) =>
      scope.postMessage({ type: 'error', id: message.id, message: error instanceof Error ? error.message : String(error) }),
    );
    return;
  }

  if (message.type === 'close') {
    const session = sessions.get(message.id);
    sessions.delete(message.id);
    void session?.doc.then((doc) => doc.destroy()).catch(() => {});
  }
};
