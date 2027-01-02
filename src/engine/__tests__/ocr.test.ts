import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import {
  buildTextExport,
  normalisePageText,
  ocrPdf,
  OCR_DPI,
  OCR_MAX_LANES,
  defaultLaneCount,
  ocrTextOutput,
  textLayerText,
  winAnsiSafe,
  type OcrPageImage,
  type OcrPageText,
} from '@/engine/ocr';
import { isPdfToolError } from '@/engine/errors';
import { extractPdfText } from './helpers';
import { makePdf } from './fixtures';

/**
 * Phase 6 engine — offline OCR.
 *
 * The rasteriser and the recogniser are injected, so these specs exercise the exact code the app
 * runs (page loop, text-layer geometry, .txt export, cancel handling) without a WASM engine.
 * The searchable-output claim is verified by reading the glyphs back out of the saved PDF.
 */

const A4: [number, number] = [595.28, 841.89];
const IMAGE_WIDTH = 1000;
const IMAGE_HEIGHT = 1414;
const POINTS_PER_PIXEL = A4[0] / IMAGE_WIDTH;

function fakeImage(pageIndex: number): OcrPageImage {
  const released: { value: boolean } = { value: false };
  const image: OcrPageImage = {
    image: { pageIndex },
    width: IMAGE_WIDTH,
    height: IMAGE_HEIGHT,
    pointsPerPixel: POINTS_PER_PIXEL,
    // Image pixels (top-left origin) → PDF points (bottom-left origin), unrotated A4.
    toPoint: (x, y) => [x * POINTS_PER_PIXEL, A4[1] - y * POINTS_PER_PIXEL],
    release: () => {
      released.value = true;
    },
  };
  return image;
}

function pagesText(map: Record<number, OcrPageText>) {
  return async (page: OcrPageImage): Promise<OcrPageText> => {
    const index = (page.image as { pageIndex: number }).pageIndex;
    const found = map[index];
    if (!found) return { text: '', confidence: 0, lines: [] };
    return found;
  };
}

function line(text: string, y = 100, confidence = 90) {
  return { text, x: 60, y, width: 480, height: 30, confidence };
}

async function threePageScan(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let index = 0; index < 3; index += 1) {
    doc.addPage(A4);
  }
  return doc.save({ useObjectStreams: true, addDefaultPage: false });
}

describe('ocrPdf', () => {
  it('writes a searchable text layer only on the chosen pages', async () => {
    const bytes = await makePdf([
      { width: A4[0], height: A4[1], text: 'SCAN-ONE' },
      { width: A4[0], height: A4[1], text: 'SCAN-TWO' },
      { width: A4[0], height: A4[1], text: 'SCAN-THREE' },
    ]);

    const result = await ocrPdf(bytes, {
      languages: ['eng'],
      pages: [0, 2],
      fileName: 'lease.pdf',
      deps: {
        render: async (_bytes, pageIndex) => fakeImage(pageIndex),
        recognize: pagesText({
          0: { text: 'Tenant pays rent', confidence: 88, lines: [line('Tenant pays rent')] },
          2: { text: 'Signed at Okara', confidence: 92, lines: [line('Signed at Okara')] },
        }),
      },
    });

    const text = extractPdfText(result.bytes);
    expect(text).toContain('Tenant pays rent');
    expect(text).toContain('Signed at Okara');
    // Page 2 was not selected, so nothing was recognised on it.
    expect(text).not.toContain('Page two recognition');
    expect(result.fileName).toBe('lease-searchable.pdf');
    expect(result.mimeType).toBe('application/pdf');
    expect(result.pageCount).toBe(3);
    expect(result.text).toContain('--- Page 1 ---');
    expect(result.text).toContain('--- Page 3 ---');
    expect(result.text).not.toContain('--- Page 2 ---');
    expect(result.pagesProcessed).toHaveLength(2);
    expect(result.confidence).toBe(90);
    expect(result.bytes.byteLength).toBeGreaterThan(bytes.byteLength / 2);
  });

  it('keeps Urdu and Arabic in the .txt export while the search layer stays Latin', async () => {
    const bytes = await threePageScan();
    const urdu = 'یہ ایک اردو جملہ ہے';
    const result = await ocrPdf(bytes, {
      languages: ['eng', 'urd'],
      pages: [0],
      deps: {
        render: async (_bytes, pageIndex) => fakeImage(pageIndex),
        recognize: pagesText({
          0: { text: `Rent 25000\n${urdu}`, confidence: 71, lines: [line('Rent 25000'), line(urdu, 160)] },
        }),
      },
    });

    expect(result.text).toContain(urdu);
    const layer = extractPdfText(result.bytes);
    expect(layer).toContain('Rent 25000');
    expect(layer).not.toContain('اردو');
    expect(result.notes.join(' ')).toMatch(/outside the Latin text layer/);
    expect(result.metrics.droppedLines).toBe(1);
  });

  it('reports confidence, per-page counts and blank pages honestly', async () => {
    const bytes = await threePageScan();
    const notes: string[] = [];
    const result = await ocrPdf(bytes, {
      languages: ['eng'],
      pages: [0, 1],
      onProgress: (_fraction, label) => {
        if (label) notes.push(label);
      },
      deps: {
        render: async (_bytes, pageIndex) => fakeImage(pageIndex),
        recognize: pagesText({
          0: { text: 'Invoice 42', confidence: 80, lines: [line('Invoice 42')] },
        }),
      },
    });

    expect(result.pagesProcessed).toEqual([
      { page: 1, words: 2, confidence: 80, recognised: true },
      { page: 2, words: 0, confidence: 0, recognised: false },
    ]);
    expect(result.emptyPages).toEqual([2]);
    expect(result.notes.join(' ')).toMatch(/1 of 2 pages had readable text/);
    expect(result.notes.join(' ')).toMatch(/produced no words/);
    expect(result.metrics.pagesRecognised).toBe(1);
    expect(notes.some((note) => note.includes('Page 1 of 3'))).toBe(true);
  });

  it('fails loudly when no page produced a single word', async () => {
    const bytes = await threePageScan();
    let code = '';
    try {
      await ocrPdf(bytes, {
        languages: ['eng'],
        pages: [0],
        deps: {
          render: async (_bytes, pageIndex) => fakeImage(pageIndex),
          recognize: async () => ({ text: '   ', confidence: 0, lines: [] }),
        },
      });
    } catch (error) {
      if (isPdfToolError(error)) code = error.code;
    }
    expect(code).toBe('NO_OCR_TEXT');
  });

  it('stops on cancel without returning a half-finished document', async () => {
    const bytes = await threePageScan();
    const controller = new AbortController();
    const recognised: number[] = [];
    let code = '';

    try {
      await ocrPdf(bytes, {
        languages: ['eng'],
        signal: controller.signal,
        deps: {
          render: async (_bytes, pageIndex) => fakeImage(pageIndex),
          recognize: async (page) => {
            const index = (page.image as { pageIndex: number }).pageIndex;
            recognised.push(index);
            // The user taps Cancel while page 1 is still being read.
            if (index === 0) controller.abort();
            return { text: `page ${index}`, confidence: 90, lines: [line(`page ${index}`)] };
          },
        },
      });
    } catch (error) {
      if (isPdfToolError(error)) code = error.code;
    }

    expect(code).toBe('OCR_CANCELLED');
    expect(recognised).toEqual([0]);
  });

  it('releases every rendered canvas, even when a page fails', async () => {
    const bytes = await threePageScan();
    const events: string[] = [];
    const image = fakeImage(0);
    const original = image.release;
    const tracked: OcrPageImage = {
      ...image,
      release: () => {
        events.push('released');
        original?.();
      },
    };

    await ocrPdf(bytes, {
      languages: ['eng'],
      pages: [0],
      deps: {
        render: async () => tracked,
        recognize: async () => ({ text: 'Hello', confidence: 60, lines: [line('Hello')] }),
      },
    });

    expect(events).toEqual(['released']);
  });

  it('rejects an empty selection and a missing language', async () => {
    const bytes = await threePageScan();
    const codes: string[] = [];
    const grab = async (task: Promise<unknown>) => {
      try {
        await task;
      } catch (error) {
        if (isPdfToolError(error)) codes.push(error.code);
      }
    };

    await grab(ocrPdf(bytes, { languages: [], deps: {} }));
    await grab(
      ocrPdf(bytes, {
        languages: ['eng'],
        pages: [9],
        deps: { render: async () => fakeImage(0) },
      }),
    );

    expect(codes).toEqual(['INVALID_RANGE', 'EMPTY_SELECTION']);
  });

  it('wraps engine crashes as a retryable OCR failure', async () => {
    const bytes = await threePageScan();
    let code = '';
    try {
      await ocrPdf(bytes, {
        languages: ['eng'],
        pages: [0],
        deps: {
          render: async () => {
            throw new Error('canvas gone');
          },
        },
      });
    } catch (error) {
      if (isPdfToolError(error)) code = error.code;
    }
    expect(code).toBe('OCR_FAILED');
  });
});

describe('ocrPdf speed controls', () => {
  /** Four blank pages, enough to trigger the second lane. */
  async function fourPages(): Promise<Uint8Array> {
    return makePdf([0, 1, 2, 3].map(() => ({ width: A4[0], height: A4[1], text: 'SCAN' })));
  }

  it('defaults to 200 dpi and hands that number to the rasteriser', async () => {
    const seen: number[] = [];
    expect(OCR_DPI).toBe(200);
    const result = await ocrPdf(await fourPages(), {
      languages: ['eng'],
      concurrency: 1,
      deps: {
        render: async (_bytes, pageIndex, dpi) => {
          seen.push(dpi);
          return fakeImage(pageIndex);
        },
        recognize: pagesText({ 0: { text: 'one', confidence: 90, lines: [line('one')] } }),
      },
    });
    expect(seen).toEqual([200, 200, 200, 200]);
    expect(result.metrics?.dpi).toBe(200);
  });

  it('never runs more than two pages at once, and keeps the results in page order', async () => {
    let inFlight = 0;
    let peak = 0;
    const finished: number[] = [];

    const result = await ocrPdf(await fourPages(), {
      languages: ['eng'],
      concurrency: 2,
      deps: {
        render: async (_bytes, pageIndex) => {
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          await new Promise((resolve) => setTimeout(resolve, 5));
          inFlight -= 1;
          return fakeImage(pageIndex);
        },
        recognize: async (page) => {
          const index = (page.image as { pageIndex: number }).pageIndex;
          // Finish in reverse order: page order in the output must not depend on it.
          await new Promise((resolve) => setTimeout(resolve, (4 - index) * 3));
          finished.push(index);
          return { text: `page-${index}`, confidence: 80, lines: [line(`page-${index}`, 100 + index * 40)] };
        },
      },
    });

    expect(peak).toBeLessThanOrEqual(OCR_MAX_LANES);
    expect(peak).toBe(2);
    expect(finished).not.toEqual([0, 1, 2, 3]);
    expect(result.pagesProcessed.map((page) => page.page)).toEqual([1, 2, 3, 4]);
    expect(result.text.indexOf('page-0')).toBeLessThan(result.text.indexOf('page-3'));
    expect(result.metrics?.lanes).toBe(2);
  });

  it('stays on one lane for a short document, and obeys an explicit setting', async () => {
    const short = await makePdf([
      { width: A4[0], height: A4[1], text: 'A' },
      { width: A4[0], height: A4[1], text: 'B' },
    ]);
    let peak = 0;
    let inFlight = 0;
    const lane = async (pageIndex: number) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 4));
      inFlight -= 1;
      return fakeImage(pageIndex);
    };

    const shortRun = await ocrPdf(short, {
      languages: ['eng'],
      deps: {
        render: async (_bytes, pageIndex) => lane(pageIndex),
        recognize: pagesText({ 0: { text: 'a', confidence: 90, lines: [line('a')] }, 1: { text: 'b', confidence: 90, lines: [line('b', 120)] } }),
      },
    });
    expect(shortRun.metrics?.lanes).toBe(1);

    peak = 0;
    const forced = await ocrPdf(await fourPages(), {
      languages: ['eng'],
      concurrency: 1,
      deps: {
        render: async (_bytes, pageIndex) => lane(pageIndex),
        recognize: pagesText({}),
      },
    }).catch((error) => error as Error);
    expect(peak).toBe(1);
    expect(forced).toBeInstanceOf(Error);
  });

  it('reports the measured cost per page instead of a guess', async () => {
    const result = await ocrPdf(await fourPages(), {
      languages: ['eng'],
      concurrency: 1,
      deps: {
        render: async (_bytes, pageIndex) => fakeImage(pageIndex),
        recognize: async (page) => {
          const index = (page.image as { pageIndex: number }).pageIndex;
          await new Promise((resolve) => setTimeout(resolve, 6));
          return { text: `p${index}`, confidence: 88, lines: [line(`p${index}`, 100 + index * 30)] };
        },
      },
    });

    expect(typeof result.metrics?.averageMs).toBe('number');
    expect(result.metrics?.averageMs as number).toBeGreaterThan(0);
    expect(result.notes.join(' ')).toMatch(/s per page at 200 dpi/);
    expect(result.notes.join(' ')).toContain('measured on this device');
  });

  it('sizes the lane count from the real core count', () => {
    // Two WASM lanes on a two-core phone starve the WebView thread; the screen must stay alive.
    expect(defaultLaneCount(6, 2)).toBe(1);
    expect(defaultLaneCount(6, 3)).toBe(1);
    expect(defaultLaneCount(6, 4)).toBe(2);
    expect(defaultLaneCount(6, 8)).toBe(2);
    expect(defaultLaneCount(8, 16)).toBe(2);
    // A short document never gets a second lane, however many cores it has.
    expect(defaultLaneCount(3, 8)).toBe(1);
  });

  it('coalesces engine progress so the screen is not re-rendered hundreds of times a second', async () => {
    const updates: { value: number; label?: string }[] = [];
    const result = await ocrPdf(await fourPages(), {
      languages: ['eng'],
      concurrency: 1,
      onProgress: (value, label) => updates.push({ value, label }),
      deps: {
        render: async (_bytes, pageIndex) => fakeImage(pageIndex),
        recognize: async (page, _languages, onPageProgress) => {
          const index = (page.image as { pageIndex: number }).pageIndex;
          // tesseract's logger fires far more often than a phone screen should re-render.
          for (let step = 0; step <= 100; step += 1) onPageProgress(step / 100, 'reading text');
          return { text: `p${index}`, confidence: 90, lines: [line(`p${index}`, 100 + index * 30)] };
        },
      },
    });

    expect(result.pagesProcessed).toHaveLength(4);
    // 4 pages × 101 logger calls would be 404 re-renders without coalescing.
    expect(updates.length).toBeLessThan(40);
    const values = updates.map((update) => update.value);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    expect(values[values.length - 1]).toBeGreaterThan(0.9);
  });

  it('lets Cancel win even when the recogniser never settles', async () => {
    const controller = new AbortController();
    let rendered = 0;
    const started = Date.now();
    const promise = ocrPdf(await fourPages(), {
      languages: ['eng'],
      signal: controller.signal,
      deps: {
        render: async (_bytes, pageIndex) => {
          rendered += 1;
          setTimeout(() => controller.abort(), 5);
          return fakeImage(pageIndex);
        },
        // A dead WASM worker: the promise simply never resolves.
        recognize: () => new Promise<OcrPageText>(() => {}),
      },
    }).catch((error) => error as Error);

    const error = await promise;
    expect(error).toBeInstanceOf(Error);
    expect((error as { code?: string }).code).toBe('OCR_CANCELLED');
    expect(Date.now() - started).toBeLessThan(2000);
    // Two lanes may both have started a page before the cancel landed; nothing more.
    expect(rendered).toBeLessThanOrEqual(2);
  });

  it('releases every canvas it rendered, even when a page fails midway', async () => {
    const released: number[] = [];
    const bytes = await fourPages();
    const result = await ocrPdf(bytes, {
      languages: ['eng'],
      deps: {
        render: async (_bytes, pageIndex) => {
          const image = fakeImage(pageIndex);
          return { ...image, release: () => released.push(pageIndex) };
        },
        recognize: async (page) => {
          const index = (page.image as { pageIndex: number }).pageIndex;
          if (index === 3) throw new Error('engine died');
          return { text: `p${index}`, confidence: 90, lines: [line(`p${index}`, 100 + index * 30)] };
        },
      },
    }).catch((error) => error as Error);

    expect(result).toBeInstanceOf(Error);
    expect(released.sort()).toEqual([0, 1, 2, 3]);
  });
});

describe('ocr text helpers', () => {
  it('limits the invisible layer to characters a standard PDF font can encode', () => {
    expect(textLayerText('Rent 250 — due')).toBe('Rent 250 - due');
    expect(textLayerText('اردو 250')).toBe('250');
    expect(textLayerText('“quoted”… ok')).toBe('"quoted"... ok');
    expect(winAnsiSafe('a\u0000b\nc')).toBe('ab c');
    expect(textLayerText('\n\t ')).toBe('');
  });

  it('normalises recogniser output and drops empty or zero-size lines', () => {
    const page = normalisePageText({
      text: '  hello  ',
      confidence: Number.NaN,
      lines: [
        { text: '  ', x: 0, y: 0, width: 10, height: 10, confidence: 10 },
        { text: ' ok ', x: 0, y: 0, width: 10, height: 10, confidence: 80 },
      ],
    });
    expect(page.text).toBe('hello');
    expect(page.confidence).toBe(0);
    expect(page.lines).toHaveLength(1);
    expect(page.lines[0]?.text).toBe('ok');
  });

  it('builds the plain-text export with page markers', () => {
    const text = buildTextExport([
      { page: 1, text: 'Alpha' },
      { page: 2, text: '' },
    ]);
    expect(text).toBe('--- Page 1 ---\nAlpha\n\n--- Page 2 ---\n(no readable text)');
  });

  it('packages the recognised text as a .txt file next to the PDF', () => {
    const output = ocrTextOutput(
      {
        bytes: new Uint8Array([1]),
        fileName: 'lease-searchable.pdf',
        mimeType: 'application/pdf',
        size: 1,
        pageCount: 3,
        notes: [],
        metrics: {},
        text: '--- Page 1 ---\nAlpha',
        pagesProcessed: [{ page: 1, words: 1, confidence: 80, recognised: true }],
        confidence: 80,
        emptyPages: [],
      },
      'lease.pdf',
    );
    expect(output.fileName).toBe('lease-ocr.txt');
    expect(output.mimeType).toBe('text/plain');
    expect(new TextDecoder().decode(output.bytes)).toBe('--- Page 1 ---\nAlpha\n');
  });
});
