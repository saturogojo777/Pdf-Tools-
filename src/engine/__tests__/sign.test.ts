import { describe, expect, it } from 'vitest';
import { signPdf } from '../sign';
import { loadPdf } from '../pdfdoc';
import { makePng, makePdf } from './fixtures';

const signature = () => makePng(240, 90, [16, 24, 40]);

describe('signPdf', () => {
  it('embeds a signature image on the requested page', async () => {
    const bytes = await makePdf([{ width: 400, height: 600 }, { width: 400, height: 600 }]);
    const output = await signPdf(bytes, {
      placements: [{ pageIndex: 1, xPct: 0.1, yPct: 0.7, widthPct: 0.4, pngBytes: signature(), label: 'Signed offline' }],
    });

    expect(output.pageCount).toBe(2);
    expect(output.metrics.signatures).toBe(1);
    expect(output.notes.join(' ')).toContain('1 signature');
    const doc = await loadPdf(output.bytes);
    expect(doc.getPageCount()).toBe(2);
    expect(output.bytes.byteLength).toBeGreaterThan(bytes.byteLength);
  });

  it('adds typed annotations alongside signatures', async () => {
    const bytes = await makePdf([{}]);
    const output = await signPdf(bytes, {
      placements: [{ pageIndex: 0, xPct: 0.15, yPct: 0.8, widthPct: 0.3, pngBytes: signature() }],
      annotations: [
        { pageIndex: 0, xPct: 0.15, yPct: 0.15, text: 'Reviewed 2026-12-27', fontSize: 11 },
      ],
    });
    expect(output.metrics.annotations).toBe(1);
    expect(output.notes.join(' ')).toContain('1 note');
  });

  it('clamps placements that would fall outside the page', async () => {
    const bytes = await makePdf([{ width: 300, height: 300 }]);
    const output = await signPdf(bytes, {
      placements: [{ pageIndex: 0, xPct: 2, yPct: -1, widthPct: 4, pngBytes: signature() }],
    });
    expect(output.pageCount).toBe(1);
    expect(output.bytes.byteLength).toBeGreaterThan(0);
  });

  it('rejects an empty signature payload', async () => {
    const bytes = await makePdf([{}]);
    await expect(signPdf(bytes, { placements: [] })).rejects.toMatchObject({ code: 'EMPTY_SELECTION' });
    await expect(
      signPdf(bytes, {
        placements: [{ pageIndex: 0, xPct: 0.1, yPct: 0.1, widthPct: 0.3, pngBytes: new Uint8Array(0) }],
      }),
    ).rejects.toMatchObject({ code: 'EMPTY_SELECTION' });
  });

  it('rejects a page index outside the document', async () => {
    const bytes = await makePdf([{}]);
    await expect(
      signPdf(bytes, {
        placements: [{ pageIndex: 4, xPct: 0.1, yPct: 0.1, widthPct: 0.3, pngBytes: signature() }],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_RANGE' });
  });
});
