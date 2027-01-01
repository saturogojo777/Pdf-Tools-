// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { splitIntoChunks, extractPages, splitToSinglePages } from '@/engine/split';
import { mergePdfs } from '@/engine/merge';
import { rotateAllPages } from '@/engine/merge';
import { organizePdf } from '@/engine/organize';
import { readMetadata, writeMetadata } from '@/engine/metadata';
import { extractPdfText } from '@/engine/textExtract';
import { protectPdf, unlockPdf, verifyPassword } from '@/engine/security';
import { repairPdf } from '@/engine/repair';
import { comparePdfs } from '@/engine/compare';
import { imagesToPdf } from '@/engine/images';
import type { RasterPage } from '@/engine/types';

async function stressPdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i += 1) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Stress page ${i + 1} of ${pages}`, { x: 48, y: 780, size: 18, font, color: rgb(0.1, 0.1, 0.2) });
    for (let line = 0; line < 20; line += 1) {
      page.drawText(`Line ${line + 1}: the quick brown fox jumps over the lazy dog ${i}-${line}`, {
        x: 48, y: 740 - line * 18, size: 10, font, color: rgb(0.25, 0.25, 0.3),
      });
    }
  }
  return doc.save();
}

const PNG_1PX = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
);

const fakeRaster = async (): Promise<RasterPage> => ({
  data: PNG_1PX, mimeType: 'image/png', width: 1, height: 1,
});

const failures: string[] = [];
const timed = async (label: string, run: () => Promise<string>) => {
  const start = Date.now();
  try {
    const detail = await run();
    console.log(`AUDIT | ${label.padEnd(26)} | ${String(Date.now() - start).padStart(6)} ms | OK | ${detail}`);
  } catch (error) {
    const message = (error as Error).message;
    // Text extraction needs pdf.js's worker, which only exists in a browser/WebView.
    const skipped = label.includes('extract text') && message.includes('Worker is not defined');
    if (!skipped) failures.push(label);
    console.log(`AUDIT | ${label.padEnd(26)} | ${String(Date.now() - start).padStart(6)} ms | ${skipped ? 'SKIP' : 'FAIL'} | ${message}`);
  }
};

describe('engine audit on stress documents', () => {
  it('walks every engine function', async () => {
    console.log(`AUDIT | pages | size`);
    const small = await stressPdf(6);
    const big = await stressPdf(120);
    console.log(`AUDIT | 6 pages: ${small.length} B · 120 pages: ${big.length} B`);

    await timed('split → chunks of 25', async () => {
      const out = await splitIntoChunks(big, 25);
      return `${out.length} files, ${out.reduce((n, f) => n + f.size, 0)} B`;
    });
    await timed('extract pages 1-3', async () => {
      const out = await extractPages(big, [0, 1, 2]);
      return `${out.size} B`;
    });
    await timed('split → single pages (120)', async () => {
      const out = await splitToSinglePages(big, Array.from({ length: 120 }, (_, i) => i));
      return `${out.length} files`;
    });
    await timed('merge 2 × 120 pages', async () => {
      const out = await mergePdfs([{ name: 'a.pdf', bytes: big }, { name: 'b.pdf', bytes: big }]);
      return `${out.size} B`;
    });
    await timed('rotate 120 pages 90°', async () => {
      const out = await rotateAllPages(big, 90);
      return `${out.size} B`;
    });
    await timed('organize (reverse 120)', async () => {
      const order = Array.from({ length: 120 }, (_, i) => 119 - i);
      const out = await organizePdf(big, { order, rotations: {} });
      return `${out.size} B`;
    });
    await timed('metadata read', async () => {
      const meta = await readMetadata(big);
      return `title=${meta.title ?? '—'}`;
    });
    await timed('metadata write', async () => {
      const out = await writeMetadata(big, { title: 'Audit', author: 'PageForge' });
      return `${out.size} B`;
    });
    await timed('extract text (120 pages)', async () => {
      const out = await extractPdfText(big);
      return `${out.pages} pages, ${out.characters} chars`;
    });
    await timed('protect (AES-128)', async () => {
      const out = await protectPdf(big, { userPassword: 'audit-pass' });
      return `${out.size} B`;
    });
    await timed('verify password', async () => {
      const locked = await protectPdf(big, { userPassword: 'audit-pass' });
      return `${await verifyPassword(locked.bytes, 'audit-pass')}`;
    });
    await timed('unlock', async () => {
      const locked = await protectPdf(big, { userPassword: 'audit-pass' });
      const out = await unlockPdf(locked.bytes, { password: 'audit-pass' });
      return `${out.size} B`;
    });
    await timed('repair (truncated copy)', async () => {
      const out = await repairPdf(big.slice(0, Math.floor(big.length * 0.92)));
      return `${out.pageCount} pages recovered`;
    });
    await timed('compare 120 vs 120', async () => {
      const out = await comparePdfs(big, big);
      return `${out.rows.length} rows, ${out.changed} changed, identical=${out.identical}`;
    });
    await timed('images → pdf (2 photos)', async () => {
      const out = await imagesToPdf(
        [
          { name: 'a.png', bytes: PNG_1PX, mimeType: 'image/png', width: 1, height: 1 },
          { name: 'b.png', bytes: PNG_1PX, mimeType: 'image/png', width: 1, height: 1 },
        ],
        { pagePreset: 'auto', orientation: 'auto', marginPt: 0, fit: 'fit' },
      );
      return `${out.size} B`;
    });
    await timed('condense images (stub raster)', async () => {
      const { condensePdf } = await import('@/engine/condense');
      const out = await condensePdf(small, { recode: async () => ({ bytes: PNG_1PX, width: 1, height: 1 }) });
      return `pages=${out.pageCount} saved=${out.savedBytes} B (${out.savedPercent.toFixed(1)}%)`;
    });
    void fakeRaster;
    expect(failures).toEqual([]);
  }, 240_000);
});
