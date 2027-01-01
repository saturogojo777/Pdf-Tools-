import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import {
  buildTextExport,
  normalisePageText,
  ocrPdf,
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
