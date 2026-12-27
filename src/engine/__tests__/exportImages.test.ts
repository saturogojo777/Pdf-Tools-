import { describe, expect, it } from 'vitest';
import { exportFileName, pdfToImages } from '../exportImages';
import { listZipEntries, zipFiles } from '../zip';
import type { PageRasterizer } from '../types';
import { makePng, makePdf } from './fixtures';

const rasterizer: PageRasterizer = async (_bytes, pageIndex, options) => ({
  data: makePng(8 + pageIndex, 8, [pageIndex * 20, 100, 200]),
  mimeType: options.format === 'png' ? 'image/png' : 'image/jpeg',
  width: 8 + pageIndex,
  height: 8,
});

describe('pdfToImages', () => {
  it('exports only the selected pages with stable names', async () => {
    const bytes = await makePdf([{}, {}, {}, {}]);
    const files = await pdfToImages(bytes, [0, 2], { format: 'png', scale: 2, baseName: 'Field Notes.pdf' }, rasterizer);

    expect(files).toHaveLength(2);
    expect(files[0]?.name).toBe('field-notes-p01.png');
    expect(files[1]?.name).toBe('field-notes-p03.png');
    expect(files.every((file) => file.mimeType === 'image/png')).toBe(true);
  });

  it('uses jpg for jpeg exports and forwards scale/quality to the rasterizer', async () => {
    const bytes = await makePdf([{}]);
    const calls: { scale: number; quality?: number }[] = [];
    const spy: PageRasterizer = async (input, pageIndex, options) => {
      calls.push({ scale: options.scale, quality: options.quality });
      return rasterizer(input, pageIndex, options);
    };

    const files = await pdfToImages(bytes, [0], { format: 'jpeg', scale: 3, quality: 0.55, baseName: 'doc' }, spy);
    expect(files[0]?.name).toBe('doc-p01.jpg');
    expect(calls[0]).toEqual({ scale: 3, quality: 0.55 });
  });

  it('sanitises unsafe base names', () => {
    expect(exportFileName('../../etc/passwd.pdf', 0, 'png')).toBe('etc-passwd-p01.png');
    expect(exportFileName('', 4, 'jpeg')).toBe('page-p05.jpg');
  });

  it('rejects invalid page indices and empty selections', async () => {
    const bytes = await makePdf([{}]);
    await expect(pdfToImages(bytes, [5], { format: 'png', scale: 1 }, rasterizer)).rejects.toMatchObject({
      code: 'INVALID_RANGE',
    });
    await expect(pdfToImages(bytes, [], { format: 'png', scale: 1 }, rasterizer)).rejects.toMatchObject({
      code: 'EMPTY_SELECTION',
    });
  });
});

describe('zipFiles', () => {
  it('packs files into a valid DEFLATE archive and de-duplicates names', async () => {
    const zip = await zipFiles([
      { name: 'page-01.png', bytes: makePng(4, 4), mimeType: 'image/png' },
      { name: 'page-01.png', bytes: makePng(6, 6), mimeType: 'image/png' },
      { name: 'page-02.png', bytes: makePng(5, 5), mimeType: 'image/png' },
    ]);

    expect(zip.fileName).toBe('pageforge-export.zip');
    expect(zip.mimeType).toBe('application/zip');
    expect(zip.entryCount).toBe(3);
    expect(zip.size).toBe(zip.bytes.byteLength);
    expect(await listZipEntries(zip.bytes)).toEqual(['page-01.png', 'page-01-2.png', 'page-02.png']);
  });

  it('rejects an empty file list', async () => {
    await expect(zipFiles([])).rejects.toMatchObject({ code: 'EMPTY_SELECTION' });
  });
});
