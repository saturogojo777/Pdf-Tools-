// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PDFDocument } from '@cantoo/pdf-lib';
import { App } from '@/App';
import { PdfToolError } from '@/engine/errors';
import { clearDocuments } from '@/lib/fileStore';
import type { OcrResult } from '@/engine/ocr';

/**
 * Phase 6 UI — the OCR studio.
 *
 * The engine and the scan probe are mocked here on purpose: what this screen owns is the studio
 * behaviour (per-page states, language chips, cancel, honest cost copy), not tesseract itself.
 */

const ocrPdf = vi.fn();
const stopOcrEngine = vi.fn(async () => undefined);
const detectScannedPages = vi.fn();

vi.mock('@/engine/ocr', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/ocr')>();
  return { ...actual, ocrPdf: (...args: unknown[]) => ocrPdf(...args), stopOcrEngine: () => stopOcrEngine() };
});

vi.mock('@/engine/ocrRender', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/ocrRender')>();
  return { ...actual, detectScannedPages: (...args: unknown[]) => detectScannedPages(...args) };
});

function fakeResult(): OcrResult {
  return {
    bytes: new Uint8Array([1, 2, 3]),
    fileName: 'scan-searchable.pdf',
    mimeType: 'application/pdf',
    size: 3,
    pageCount: 3,
    notes: ['Searchable PDF ready — 2 of 2 pages had readable text', 'Average confidence 84% · text layer stays on this device'],
    metrics: { averageConfidence: 84 },
    text: '--- Page 1 ---\nRent paid\n\n--- Page 3 ---\nSigned',
    pagesProcessed: [
      { page: 1, words: 2, confidence: 84, recognised: true },
      { page: 3, words: 1, confidence: 84, recognised: true },
    ],
    confidence: 84,
    emptyPages: [],
  };
}

async function scanFile(name = 'scan.pdf', pages = 3): Promise<File> {
  const doc = await PDFDocument.create();
  for (let index = 0; index < pages; index += 1) doc.addPage([595, 842]);
  const bytes = await doc.save();
  return new File([bytes as unknown as BlobPart], name, { type: 'application/pdf' });
}

async function openTool() {
  window.location.hash = '/tool/ocr';
  render(<App />);
  await waitFor(() => expect(screen.getByTestId('ocr-tool')).toBeTruthy(), { timeout: 8000 });
}

async function choose(file: File) {
  const input = screen.getByTestId('ocr-picker-input') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
}

beforeEach(async () => {
  localStorage.clear();
  window.location.hash = '/';
  await clearDocuments();
  ocrPdf.mockReset();
  detectScannedPages.mockReset();
  stopOcrEngine.mockClear();
  // Page 1 is a real text page, pages 2–3 are scans.
  detectScannedPages.mockImplementation(async (_bytes: Uint8Array, options: { onPage?: (probe: unknown) => void }) => {
    const probes = [
      { pageIndex: 0, hasText: true, characters: 220 },
      { pageIndex: 1, hasText: false, characters: 0 },
      { pageIndex: 2, hasText: false, characters: 0 },
    ];
    for (const probe of probes) options.onPage?.(probe);
    return probes;
  });
});

describe('OCR studio', () => {
  it('starts with the picker, the scan promise and the real cost', async () => {
    await openTool();
    expect(screen.getByTestId('ocr-picker')).toBeTruthy();
    expect(screen.getByTestId('ocr-empty')).toBeTruthy();
    const cost = screen.getByTestId('ocr-cost').textContent ?? '';
    expect(cost).toMatch(/MB/);
    expect(cost).toMatch(/nothing is downloaded/i);
    expect(cost).toMatch(/about a second per page at Balanced/i);
    expect(screen.queryByTestId('ocr-run')).toBeNull();
  });

  it('shows a page grid, switches text pages off and reads the engine state', async () => {
    await openTool();
    await choose(await scanFile());

    await waitFor(() => expect(screen.getByTestId('ocr-page-2')).toBeTruthy(), { timeout: 8000 });
    await waitFor(() => expect(screen.getByTestId('ocr-page-0').getAttribute('aria-pressed')).toBe('false'));
    expect(screen.getByTestId('ocr-page-1').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('ocr-tool').textContent).toContain('2 of 3 selected');
    expect(screen.getByTestId('ocr-run').textContent).toContain('2 pages');
  });

  it('includes a page again when it is tapped', async () => {
    await openTool();
    await choose(await scanFile());
    await waitFor(() => expect(screen.getByTestId('ocr-page-0').getAttribute('aria-pressed')).toBe('false'));

    fireEvent.click(screen.getByTestId('ocr-page-0'));
    await waitFor(() => expect(screen.getByTestId('ocr-page-0').getAttribute('aria-pressed')).toBe('true'));
    expect(screen.getByTestId('ocr-tool').textContent).toContain('3 of 3 selected');
  });

  it('toggles languages but never leaves the list empty', async () => {
    await openTool();
    await choose(await scanFile());
    await waitFor(() => expect(screen.getByTestId('ocr-lang-eng')).toBeTruthy());

    expect(screen.getByTestId('ocr-lang-eng').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('ocr-lang-urd'));
    await waitFor(() => expect(screen.getByTestId('ocr-lang-urd').getAttribute('aria-pressed')).toBe('true'));

    // Dropping the last language would make OCR impossible, so the chip refuses to switch off.
    fireEvent.click(screen.getByTestId('ocr-lang-eng'));
    fireEvent.click(screen.getByTestId('ocr-lang-urd'));
    await waitFor(() => expect(screen.getByTestId('ocr-lang-urd').getAttribute('aria-pressed')).toBe('true'));
  });

  it('runs OCR on the selected pages and reports confidence plus the .txt export', async () => {
    ocrPdf.mockImplementation(async (_bytes: Uint8Array, options: { pages: number[] }) => {
      expect(options.pages).toEqual([1, 2]);
      return fakeResult();
    });

    await openTool();
    await choose(await scanFile());
    await waitFor(() => expect(screen.getByTestId('ocr-page-0').getAttribute('aria-pressed')).toBe('false'));

    fireEvent.click(screen.getByTestId('ocr-run'));

    await waitFor(() => expect(screen.getByTestId('ocr-summary')).toBeTruthy(), { timeout: 8000 });
    expect(screen.getByTestId('ocr-confidence').textContent).toContain('84');
    expect(screen.getByTestId('result-sheet').textContent).toContain('Searchable PDF ready');
    expect(screen.getByTestId('ocr-save-txt')).toBeTruthy();
    expect(screen.getByTestId('ocr-copy-text')).toBeTruthy();
    expect(ocrPdf).toHaveBeenCalledTimes(1);
  });

  it('stops cleanly when the user cancels mid-run', async () => {
    ocrPdf.mockImplementation(
      (_bytes: Uint8Array, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(new PdfToolError('OCR_CANCELLED')));
        }),
    );

    await openTool();
    await choose(await scanFile());
    await waitFor(() => expect(screen.getByTestId('ocr-run')).toBeTruthy());

    fireEvent.click(screen.getByTestId('ocr-run'));
    const cancel = await waitFor(() => screen.getByTestId('ocr-cancel'), { timeout: 8000 });
    fireEvent.click(cancel);

    await waitFor(() => expect(stopOcrEngine).toHaveBeenCalled(), { timeout: 8000 });
    await waitFor(() => expect(screen.getByTestId('ocr-run')).toBeTruthy(), { timeout: 8000 });
    expect(screen.queryByTestId('tool-error')).toBeNull();
    expect(screen.queryByTestId('ocr-summary')).toBeNull();
  });

  it('explains a failed run instead of pretending it worked', async () => {
    ocrPdf.mockRejectedValue(new PdfToolError('NO_OCR_TEXT'));

    await openTool();
    await choose(await scanFile());
    await waitFor(() => expect(screen.getByTestId('ocr-run')).toBeTruthy());

    fireEvent.click(screen.getByTestId('ocr-run'));
    await waitFor(() => expect(screen.getByTestId('tool-error')).toBeTruthy(), { timeout: 8000 });
    expect(screen.getByTestId('tool-error').textContent).toContain('No readable text found');
    expect(screen.queryByTestId('ocr-summary')).toBeNull();
  });

  it('offers the three scan resolutions and passes the chosen one to the engine', async () => {
    ocrPdf.mockImplementation(async (_bytes: Uint8Array, options: { dpi: number }) => {
      expect(options.dpi).toBe(150);
      return fakeResult();
    });

    await openTool();
    await choose(await scanFile());
    await waitFor(() => expect(screen.getByTestId('ocr-quality-dpi')).toBeTruthy(), { timeout: 8000 });

    // Balanced is the default, because that is the one that keeps normal print intact.
    expect(screen.getByTestId('ocr-quality-balanced').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('ocr-quality-dpi').textContent).toContain('200');
    expect(screen.getByTestId('ocr-quality-note').textContent).toContain('56%');

    fireEvent.click(screen.getByTestId('ocr-quality-fast'));
    await waitFor(() => expect(screen.getByTestId('ocr-quality-dpi').textContent).toContain('150'));
    expect(screen.getByTestId('ocr-quality-fast').getAttribute('aria-selected')).toBe('true');

    await waitFor(() => expect(screen.getByTestId('ocr-page-0').getAttribute('aria-pressed')).toBe('false'));
    fireEvent.click(screen.getByTestId('ocr-run'));
    await waitFor(() => expect(screen.getByTestId('ocr-summary')).toBeTruthy(), { timeout: 8000 });
  });

  it('shows the measured seconds per page in the result', async () => {
    ocrPdf.mockImplementation(async () => ({
      ...fakeResult(),
      notes: [
        ...fakeResult().notes,
        '1.4 s per page at 200 dpi on 2 lanes — measured on this device',
      ],
    }));

    await openTool();
    await choose(await scanFile());
    await waitFor(() => expect(screen.getByTestId('ocr-page-0').getAttribute('aria-pressed')).toBe('false'));
    fireEvent.click(screen.getByTestId('ocr-run'));

    await waitFor(() => expect(screen.getByTestId('result-sheet')).toBeTruthy(), { timeout: 8000 });
    expect(screen.getByTestId('result-sheet').textContent).toContain('s per page at 200 dpi');
  });
});
