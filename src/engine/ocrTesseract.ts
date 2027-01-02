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
import { assertOcrLanguagesAvailable } from './ocrAssetsProbe';
import { traceOcr } from './ocrTrace';

const ASSET_BASE = `${import.meta.env.BASE_URL}tesseract/`;

interface Lane {
  worker: Promise<Tesseract.Worker> | null;
  /** Live progress callback for the page this lane is reading right now. */
  sink: ((fraction: number, label?: string) => void) | null;
  busy: boolean;
}

/**
 * Two lanes, not a pool of ten: each tesseract worker is its own WASM heap, and two heaps plus two
 * 200 dpi A4 canvases is what a mid-range phone survives. Lanes are keyed by the language set
 * because a worker is bound to its traineddata at creation.
 */
const OCR_MAX_LANES = 2;
const lanesByLanguage = new Map<string, Lane[]>();
/** Last tesseract status per lane, so the trace records transitions rather than progress noise. */
const lastStatus = new Map<number, string>();
const waiting: { key: string; resolve: () => void }[] = [];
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

function lanesFor(key: string): Lane[] {
  const existing = lanesByLanguage.get(key);
  if (existing) return existing;
  const created: Lane[] = Array.from({ length: OCR_MAX_LANES }, () => ({ worker: null, sink: null, busy: false }));
  lanesByLanguage.set(key, created);
  return created;
}

async function terminateWorker(): Promise<void> {
  const pending = [...lanesByLanguage.values()].flatMap((lanes) =>
    lanes.map((lane) => lane.worker).filter((value): value is Promise<Tesseract.Worker> => Boolean(value)),
  );
  lanesByLanguage.clear();
  for (const entry of waiting.splice(0)) entry.resolve();
  for (const promise of pending) {
    try {
      const worker = await promise;
      await worker.terminate();
    } catch {
      /* already gone */
    }
  }
}

/** Stops the engine mid-page (used by the screen's Cancel action). */
export async function terminateOcrEngine(): Promise<void> {
  await terminateWorker();
}

/**
 * Claims a free lane for this language set, waiting for one when both are busy. A queue rather than
 * a rejection: the pipeline hands pages over in waves, so a short wait is the normal case.
 */
const LANE_WAIT_MS = 120_000;

function acquireLane(key: string): Promise<number> {
  const lanes = lanesFor(key);
  const free = lanes.findIndex((lane) => !lane.busy);
  if (free >= 0) {
    lanes[free]!.busy = true;
    return Promise.resolve(free);
  }
  // Waiting has to end: when a lane is wedged inside a WASM call its release never arrives, and an
  // unbounded wait parked every later attempt on the screen forever (seen on the device harness).
  return new Promise<number>((resolve, reject) => {
    const waiter = {
      key,
      resolve: () => {
        clearTimeout(timer);
        const again = lanes.findIndex((lane) => !lane.busy);
        const index = again >= 0 ? again : 0;
        lanes[index]!.busy = true;
        resolve(index);
      },
    };
    const timer = setTimeout(() => {
      const at = waiting.indexOf(waiter);
      if (at >= 0) waiting.splice(at, 1);
      traceOcr('lane wait timeout', `${key} after ${Math.round(LANE_WAIT_MS / 1000)}s`);
      reject(new PdfToolError('OCR_FAILED', 'the text engine is still busy — try again'));
    }, LANE_WAIT_MS);
    waiting.push(waiter);
  });
}

/** Drops a worker that stopped answering so the next page starts from a fresh engine. */
function dropLaneWorker(key: string, index: number): void {
  const lane = lanesFor(key)[index];
  if (!lane || !lane.worker) return;
  const pending = lane.worker;
  lane.worker = null;
  traceOcr('worker dropped', `${key} lane ${index}`);
  pending.then((worker) => worker.terminate()).catch(() => undefined);
}

function releaseLane(key: string, index: number): void {
  const lanes = lanesByLanguage.get(key);
  if (!lanes) return;
  const lane = lanes[index];
  if (lane) {
    lane.busy = false;
    lane.sink = null;
  }
  // Hand the freed lane to whoever has been waiting longest for this language set.
  const next = waiting.findIndex((entry) => entry.key === key);
  if (next >= 0) {
    const [waiter] = waiting.splice(next, 1);
    waiter?.resolve();
  }
}

function createLaneWorker(key: string, index: number): Promise<Tesseract.Worker> {
  return (async () => {
    traceOcr('core chosen', key);
    const core = await coreFile();
    traceOcr('core ready', core);
    return Tesseract.createWorker(key, 1, {
      workerPath: `${ASSET_BASE}worker.min.js`,
      corePath: `${ASSET_BASE}core/${core}`,
      langPath: `${ASSET_BASE}lang`,
      // The models ship uncompressed: see scripts/sync-ocr-assets.mjs for why the .gz names broke
      // asset loading on Android.
      gzip: false,
      // The worker script is same-origin; a blob URL would only make CSP stricter for no gain.
      workerBlobURL: false,
      logger: (message: { status?: string; progress?: number }) => {
        // Status transitions go into the trace: if the worker never says anything, the hang is in
        // loading it; if it says "loading tesseract core" and stops, the core is the problem.
        if (message.status && message.status !== lastStatus.get(index)) {
          lastStatus.set(index, message.status);
          traceOcr('status', message.status);
        }
        const sink = lanesByLanguage.get(key)?.[index]?.sink;
        if (!sink) return;
        const value = typeof message.progress === 'number' ? message.progress : 0;
        sink(value, friendlyStatus(message.status));
      },
    });
  })();
}

async function getLaneWorker(key: string, index: number): Promise<Tesseract.Worker> {
  const lane = lanesFor(key)[index];
  if (!lane) throw new PdfToolError('OCR_UNAVAILABLE', 'No free OCR lane');
  if (!lane.worker) lane.worker = createLaneWorker(key, index);
  try {
    const ready = await lane.worker;
    traceOcr('worker ready', `${key} lane ${index}`);
    return ready;
  } catch (error) {
    lane.worker = null;
    throw new PdfToolError('OCR_UNAVAILABLE', error instanceof Error ? error.message : String(error));
  }
}

/** Recognises one already-rasterised page on a free lane. */
/** Raised when a recognition outlived its watchdog: the worker is wedged, not slow. */
class OcrWatchdogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OcrWatchdogError';
  }
}

async function runOnLane(
  key: string,
  index: number,
  page: OcrPageImage,
): Promise<OcrPageText> {
  const worker = await getLaneWorker(key, index);
  // A watchdog, not a timeout tuned for speed: tesseract.js never settles its promise when the WASM
  // worker wedges, so without this the screen would sit on "reading text" forever. The budget scales
  // with the pixels the engine has to read.
  const megapixels = (page.width * page.height) / 1_000_000;
  const budgetMs = Math.max(120_000, Math.round(megapixels * 45_000));
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  traceOcr('engine call', `${megapixels.toFixed(1)} MPix, budget ${Math.round(budgetMs / 1000)}s`);
  try {
    const { data } = await Promise.race([
      worker.recognize(page.image as Parameters<Tesseract.Worker['recognize']>[0], {}, {
        text: true,
        blocks: true,
      }),
      new Promise<never>((_, reject) => {
        watchdog = setTimeout(() => {
          traceOcr('watchdog', `${budgetMs} ms for ${megapixels.toFixed(1)} MPix`);
          reject(new OcrWatchdogError('the text engine stopped responding'));
        }, budgetMs);
      }),
    ]);
    traceOcr('engine returned', `${typeof data.text === 'string' ? data.text.length : 0} chars`);
    return {
      text: typeof data.text === 'string' ? data.text : '',
      confidence: typeof data.confidence === 'number' ? data.confidence : 0,
      lines: linesFromBlocks(data.blocks),
    };
  } finally {
    if (watchdog) clearTimeout(watchdog);
  }
}

export async function recogniseWithTesseract(
  page: OcrPageImage,
  languages: OcrLang[],
  onPageProgress: (fraction: number, label?: string) => void,
): Promise<OcrPageText> {
  const key = languages.join('+');
  // Fail in a sentence if the model is not in this build, instead of hanging inside the worker.
  await assertOcrLanguagesAvailable(languages);

  // One retry, and only after a watchdog: on the device harness the first recognition of a session
  // sometimes wedged on a freshly created worker while the very next attempt on a new worker finished
  // the same page in about a second. A wedged worker is thrown away, never reused.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const index = await acquireLane(key);
    const lane = lanesFor(key)[index];
    if (lane) lane.sink = onPageProgress;
    try {
      return await runOnLane(key, index, page);
    } catch (error) {
      dropLaneWorker(key, index);
      if (error instanceof OcrWatchdogError && attempt === 0) {
        traceOcr('retry after watchdog', `${key} lane ${index}`);
        continue;
      }
      if (error instanceof PdfToolError) throw error;
      // A terminated worker is a cancel, not a failure: let the orchestrator decide using the signal.
      throw new PdfToolError('OCR_FAILED', error instanceof Error ? error.message : String(error));
    } finally {
      releaseLane(key, index);
    }
  }
  throw new PdfToolError('OCR_FAILED', 'the text engine did not answer');
}
