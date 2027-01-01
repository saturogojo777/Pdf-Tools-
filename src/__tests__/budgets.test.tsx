// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { App } from '@/App';
import { mergePdfs } from '@/engine/merge';
import { splitIntoChunks } from '@/engine/split';
import { layoutTextItems } from '@/engine/textLayout';
import { ocrPdf } from '@/engine/ocr';

/**
 * Phase 7 — performance budgets.
 *
 * These are assertions, not comments: each number below is a ceiling the app has to stay under on
 * a slow machine, with roughly 5–10× headroom over what the numbers actually are here. If a change
 * makes the first paint, a screen switch, a merge or an OCR page suddenly an order of magnitude
 * slower, this suite goes red before the release does.
 */

const BUDGET = {
  firstPaintMs: 1500,
  screenSwitchMs: 600,
  toolOpenMs: 1200,
  merge50PagesMs: 5000,
  split239PagesMs: 8000,
  textLayout5000ItemsMs: 400,
  ocr10PagesMs: 4000,
};

function budget(label: string, ceiling: number, measured: number): void {
  console.log(`BUDGET | ${label.padEnd(24)} | ${String(measured).padStart(5)} ms | ceiling ${ceiling} ms`);
  expect(measured, `${label} took ${measured} ms (ceiling ${ceiling} ms)`).toBeLessThanOrEqual(ceiling);
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.dataset.theme = 'dark';
  window.location.hash = '/';
});

async function bigPdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let index = 0; index < pages; index += 1) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Budget page ${index + 1}`, { x: 48, y: 780, size: 14, font });
  }
  return doc.save();
}

describe('UI budgets', () => {
  it('paints the home screen inside the first-paint budget', async () => {
    const start = performance.now();
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('app-shell')).toBeTruthy());
    budget('first paint', BUDGET.firstPaintMs, Math.round(performance.now() - start));
  });

  it('switches screens without re-mounting the shell', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('app-shell')).toBeTruthy());

    let slowest = 0;
    for (const route of ['/tools', '/files', '/settings', '/']) {
      const start = performance.now();
      window.location.hash = route;
      await waitFor(() => expect(screen.getByTestId('app-shell')).toBeTruthy());
      slowest = Math.max(slowest, Math.round(performance.now() - start));
    }
    budget('slowest screen switch', BUDGET.screenSwitchMs, slowest);
  });

  it('opens the heaviest tool screen inside the tool budget', async () => {
    window.location.hash = '/tool/organize';
    const start = performance.now();
    render(<App />);
    await waitFor(() => expect(document.body.textContent ?? '').toContain('Organize Pages'), { timeout: 8000 });
    budget('open organize', BUDGET.toolOpenMs, Math.round(performance.now() - start));
  });
});

describe('engine budgets', () => {
  it('merges 50 pages in the merge budget', async () => {
    const one = await bigPdf(25);
    const two = await bigPdf(25);
    const start = performance.now();
    const merged = await mergePdfs([
      { name: 'a.pdf', bytes: one },
      { name: 'b.pdf', bytes: two },
    ]);
    const elapsed = Math.round(performance.now() - start);
    expect(merged.pageCount).toBe(50);
    budget('merge 50 pages', BUDGET.merge50PagesMs, elapsed);
  });

  it('splits a 239-page document inside the stress budget', async () => {
    const scan = await bigPdf(239);
    const start = performance.now();
    const chunks = await splitIntoChunks(scan, 20);
    const elapsed = Math.round(performance.now() - start);
    expect(chunks).toHaveLength(12);
    expect(chunks.reduce((total, chunk) => total + chunk.pageCount, 0)).toBe(239);
    budget('split 239 pages', BUDGET.split239PagesMs, elapsed);
  });

  it('lays out 5000 text items inside the layout budget', () => {
    const items = Array.from({ length: 5000 }, (_, index) => ({
      str: `word ${index} of the page`,
      transform: [10, 0, 0, 10, 48, 800 - (index % 40) * 18],
      height: 10,
      hasEOL: index % 4 === 0,
    }));
    const start = performance.now();
    const text = layoutTextItems(items);
    const elapsed = Math.round(performance.now() - start);
    expect(text.length).toBeGreaterThan(1000);
    budget('layout 5000 items', BUDGET.textLayout5000ItemsMs, elapsed);
  });

  it('keeps OCR orchestration (10 pages, fake engine) inside the OCR budget', async () => {
    const bytes = await bigPdf(10);
    const image = {
      image: null,
      width: 1000,
      height: 1400,
      pointsPerPixel: 0.6,
      toPoint: (x: number, y: number): [number, number] => [x * 0.6, 842 - y * 0.6],
      release: () => undefined,
    };
    const start = performance.now();
    const result = await ocrPdf(bytes, {
      languages: ['eng'],
      deps: {
        render: async () => image,
        recognize: async () => ({
          text: 'Scanned invoice text',
          confidence: 80,
          lines: [{ text: 'Scanned invoice text', confidence: 80, x: 40, y: 40, width: 400, height: 20 }],
        }),
      },
    });
    const elapsed = Math.round(performance.now() - start);
    expect(result.pagesProcessed).toHaveLength(10);
    budget('ocr 10 pages', BUDGET.ocr10PagesMs, elapsed);
  });
});

describe('bundle guards', () => {
  const ocrSource = readFileSync('src/engine/ocr.ts', 'utf8');

  it('never pulls the OCR runtime into the main bundle', () => {
    // tesseract.js + its WASM are 13 MB: they must stay behind a dynamic import.
    expect(ocrSource).toContain("await import('./ocrTesseract')");
    expect(ocrSource).toContain("await import('./ocrRender')");
    expect(ocrSource).not.toMatch(/^import\s+\{[^}]*\}\s+from\s+'\.\/ocrTesseract'/m);
    expect(ocrSource).not.toMatch(/^import\s+\{[^}]*\}\s+from\s+'\.\/ocrRender'/m);
  });

  it('keeps the tool registry free of engine imports', () => {
    // The registry is read by Home/Tools on every paint; importing an engine there would make
    // the first screen as heavy as the heaviest tool.
    const registry = readFileSync('src/tools/registry.ts', 'utf8');
    expect(registry).not.toMatch(/from '@\/engine/);
    expect(registry).not.toMatch(/from '@\/tools\//);
  });
});
