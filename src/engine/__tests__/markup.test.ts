import { describe, expect, it } from 'vitest';
import { addPageNumbers, addWatermark } from '../markup';
import { loadPdf, savePdf } from '../pdfdoc';
import { makePdf } from './fixtures';

import { extractPdfText } from './helpers';

/** Decodes the Flate-compressed content streams and hex glyph runs back to text. */
const containsText = (bytes: Uint8Array, needle: string): boolean => extractPdfText(bytes).includes(needle);

describe('addWatermark', () => {
  it('stamps the text on every page and keeps page geometry', async () => {
    const bytes = await makePdf([{ width: 300, height: 400 }, { width: 320, height: 420 }]);
    const output = await addWatermark(bytes, {
      text: 'CONFIDENTIAL',
      fontSize: 40,
      opacity: 0.3,
      rotationDeg: 45,
      color: { r: 0.4, g: 0.4, b: 0.9 },
      layout: 'center',
    });

    expect(output.pageCount).toBe(2);
    expect(output.bytes.byteLength).toBeGreaterThan(0);
    expect(containsText(output.bytes, 'CONFIDENTIAL')).toBe(true);

    const doc = await loadPdf(output.bytes);
    expect(doc.getPages().map((page) => Math.round(page.getSize().width))).toEqual([300, 320]);
  });

  it('can tile across a page and target a subset', async () => {
    const bytes = await makePdf([{}, {}, {}]);
    const output = await addWatermark(bytes, {
      text: 'DRAFT',
      fontSize: 18,
      opacity: 0.2,
      rotationDeg: 30,
      color: { r: 0.6, g: 0.6, b: 0.6 },
      layout: 'tiled',
      pages: [0, 2],
    });
    expect(output.pageCount).toBe(3);
    expect(output.notes.join(' ')).toContain('2 pages');
    expect(containsText(output.bytes, 'DRAFT')).toBe(true);
  });

  it('rejects empty watermark text', async () => {
    await expect(
      addWatermark(await makePdf([{}]), {
        text: '   ',
        fontSize: 20,
        opacity: 0.3,
        rotationDeg: 45,
        color: { r: 0, g: 0, b: 0 },
        layout: 'center',
      }),
    ).rejects.toMatchObject({ code: 'EMPTY_SELECTION' });
  });

  it('clamps opacity and font size into sane ranges', async () => {
    const output = await addWatermark(await makePdf([{}]), {
      text: 'SAFE',
      fontSize: 500,
      opacity: 5,
      rotationDeg: 200,
      color: { r: 0, g: 0, b: 0 },
      layout: 'center',
    });
    expect(output.metrics.fontSize).toBe(120);
    expect(output.metrics.opacity).toBe(1);
  });
});

describe('addPageNumbers', () => {
  it('numbers pages with the chosen format and start offset', async () => {
    const bytes = await makePdf([{}, {}, {}]);
    const output = await addPageNumbers(bytes, {
      format: 'page-n-of-total',
      startAt: 3,
      fontSize: 10,
      marginPt: 24,
      position: 'bottom-center',
    });

    expect(output.pageCount).toBe(3);
    expect(containsText(output.bytes, 'Page 3 of 3')).toBe(true);
    expect(containsText(output.bytes, 'Page 5 of 3')).toBe(true);
    expect(output.metrics.pagesNumbered).toBe(3);
  });

  it('can skip the cover page', async () => {
    const bytes = await makePdf([{}, {}, {}]);
    const output = await addPageNumbers(bytes, {
      format: 'n',
      startAt: 1,
      fontSize: 9,
      marginPt: 20,
      position: 'top-right',
      skipFirst: true,
    });
    expect(output.metrics.pagesNumbered).toBe(2);
    expect(output.notes.join(' ')).toContain('2 pages numbered');
  });

  it('round-trips through a reload', async () => {
    const bytes = await makePdf([{}, {}]);
    const output = await addPageNumbers(bytes, {
      format: 'n-of-total',
      startAt: 1,
      fontSize: 11,
      marginPt: 18,
      position: 'bottom-right',
    });
    const doc = await loadPdf(output.bytes);
    const saved = await savePdf(doc);
    expect(saved.byteLength).toBeGreaterThan(0);
    expect(doc.getPageCount()).toBe(2);
  });
});
