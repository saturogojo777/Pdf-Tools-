import { describe, expect, it } from 'vitest';
import { extractEmbeddedImages } from '../extractImages';
import { readMetadata, writeMetadata } from '../metadata';
import { repairPdf } from '../repair';
import { makeBrokenPdf, makeImagePdf, makeJpeg, makePdf } from './fixtures';

describe('extractEmbeddedImages', () => {
  it('copies the stored JPEG out byte-for-byte', async () => {
    const jpeg = makeJpeg();
    const bytes = await makeImagePdf({ contents: jpeg, width: 640, height: 480 });

    const result = await extractEmbeddedImages(bytes);

    expect(result.images).toHaveLength(1);
    expect(result.images[0]?.bytes).toEqual(jpeg);
    expect(result.images[0]?.name).toBe('image-01.jpg');
    expect(result.images[0]?.mimeType).toBe('image/jpeg');
    expect(result.images[0]?.width).toBe(640);
    expect(result.totalBytes).toBe(jpeg.byteLength);
  });

  it('reports non-JPEG images as skipped instead of converting them', async () => {
    const jpeg = makeJpeg();
    const result = await extractEmbeddedImages(await makeImagePdf({ contents: jpeg, alsoFlate: true }));
    expect(result.images).toHaveLength(1);
    expect(result.scanned).toBe(2);
    expect(result.skipped).toBe(1);
  });

  it('reports a friendly error when nothing can be exported', async () => {
    await expect(extractEmbeddedImages(await makeImagePdf({ filter: 'FlateDecode' }))).rejects.toMatchObject({
      code: 'NO_IMAGES',
    });
  });

  it('rejects a broken file with CORRUPTED', async () => {
    await expect(extractEmbeddedImages(makeBrokenPdf())).rejects.toMatchObject({ code: 'CORRUPTED' });
  });
});

describe('repairPdf', () => {
  it('rebuilds a readable file and reports the page count', async () => {
    const bytes = await makePdf([{}, {}, {}], 'Broken?');
    const result = await repairPdf(bytes);

    expect(result.pageCount).toBe(3);
    expect(result.bytes.byteLength).toBeGreaterThan(0);
    expect(result.notes.length).toBeGreaterThan(1);
    // A clean fixture is already valid, so the original is kept untouched.
    expect(result.fellBackToOriginal).toBe(true);
  });

  it('refuses a file that cannot be parsed at all', async () => {
    await expect(repairPdf(makeBrokenPdf())).rejects.toMatchObject({ code: 'CORRUPTED' });
  });
});

describe('metadata', () => {
  it('reads and writes the document information dictionary', async () => {
    const bytes = await makePdf([{}], 'Original title');

    const before = await readMetadata(bytes);
    expect(before.title).toBe('Original title');

    const output = await writeMetadata(bytes, {
      title: 'Renamed invoice',
      author: 'PageForge',
      keywords: 'invoice, 2026',
    });

    const after = await readMetadata(output.bytes);
    expect(after.title).toBe('Renamed invoice');
    expect(after.author).toBe('PageForge');
    expect(after.keywords).toContain('invoice');
    expect(output.notes.join(' ')).toMatch(/3 fields updated/i);
    expect(output.pageCount).toBe(1);
  });

  it('clears a field when it is set to an empty string', async () => {
    const bytes = await makePdf([{}], 'Temporary');
    const output = await writeMetadata(bytes, { title: '' });
    expect((await readMetadata(output.bytes)).title ?? '').toBe('');
  });

  it('requires at least one changed field', async () => {
    const bytes = await makePdf([{}]);
    await expect(writeMetadata(bytes, {})).rejects.toMatchObject({ code: 'EMPTY_SELECTION' });
  });
});
