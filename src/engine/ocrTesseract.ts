/**
 * tesseract.js adapter — the only module that knows how words are recognised.
 *
 * Everything is served from inside the app (`public/tesseract/`, filled by
 * `scripts/sync-ocr-assets.mjs`), so no request ever leaves the phone: no jsDelivr, no CDN, no
 * model download. The worker is created once per language set and reused across pages.
 */
import Tesseract from 'tesseract.js';
import { simd } from 'wasm-feature-detect';
import { PdfToolError } from './errors';
import { linesFromBlocks, type OcrLang, type OcrPageImage, type OcrPageText } from './ocr';

const ASSET_BASE = `${import.meta.env.BASE_URL}tesseract/`;

let workerPromise: Promise<Tesseract.Worker> | null = null;
let workerLanguages = '';
let progressSink: ((fraction: number, label?: string) => void) | null = null;
let simdChoice: Promise<string> | null = null;

/** Picks the smallest WASM core this phone can actually run. */
function coreFile(): Promise<string> {
  if (!simdChoice) {
    simdChoice = simd()
      .then((supported) => (supported ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'))
      .catch(() => 'tesseract-core-lstm.wasm.js');
  }
  return simdChoice;
}

/** tesseract's internal status strings are too technical for the progress line. */
function friendlyStatus(status: string | undefined): string | undefined {
  if (!status) return undefined;
  if (status.includes('traineddata')) return 'loading language data';
  if (status.includes('core')) return 'starting the text engine';
  if (status.includes('initializ')) return 'preparing the text engine';
  if (status.includes('recognizing')) return 'reading text';
  return undefined;
}

async function terminateWorker(): Promise<void> {
  const pending = workerPromise;
  workerPromise = null;
  workerLanguages = '';
  progressSink = null;
  if (!pending) return;
  try {
    const worker = await pending;
    await worker.terminate();
  } catch {
    /* already gone */
  }
}

/** Stops the engine mid-page (used by the screen's Cancel action). */
export async function terminateOcrEngine(): Promise<void> {
  await terminateWorker();
}

async function getWorker(languages: OcrLang[]): Promise<Tesseract.Worker> {
  const languageString = languages.join('+');
  if (workerPromise && workerLanguages === languageString) return workerPromise;

  await terminateWorker();
  workerLanguages = languageString;
  workerPromise = (async () => {
    const core = await coreFile();
    return Tesseract.createWorker(languageString, 1, {
      workerPath: `${ASSET_BASE}worker.min.js`,
      corePath: `${ASSET_BASE}core/${core}`,
      langPath: `${ASSET_BASE}lang`,
      gzip: true,
      // The worker script is same-origin; a blob URL would only make CSP stricter for no gain.
      workerBlobURL: false,
      logger: (message: { status?: string; progress?: number }) => {
        if (!progressSink) return;
        const value = typeof message.progress === 'number' ? message.progress : 0;
        progressSink(value, friendlyStatus(message.status));
      },
    });
  })();

  try {
    return await workerPromise;
  } catch (error) {
    await terminateWorker();
    throw new PdfToolError('OCR_UNAVAILABLE', error instanceof Error ? error.message : String(error));
  }
}

/** Recognises one already-rasterised page. */
export async function recogniseWithTesseract(
  page: OcrPageImage,
  languages: OcrLang[],
  onPageProgress: (fraction: number, label?: string) => void,
): Promise<OcrPageText> {
  const worker = await getWorker(languages);
  progressSink = onPageProgress;
  try {
    const { data } = await worker.recognize(page.image as Parameters<Tesseract.Worker['recognize']>[0], {}, {
      text: true,
      blocks: true,
    });
    return {
      text: typeof data.text === 'string' ? data.text : '',
      confidence: typeof data.confidence === 'number' ? data.confidence : 0,
      lines: linesFromBlocks(data.blocks),
    };
  } catch (error) {
    if (error instanceof PdfToolError) throw error;
    // A terminated worker is a cancel, not a failure: let the orchestrator decide using the signal.
    throw new PdfToolError('OCR_FAILED', error instanceof Error ? error.message : String(error));
  } finally {
    progressSink = null;
  }
}
