import { describe, expect, it, vi } from 'vitest';
import { condensePdf, type ImageRecoder } from '../condense';
import { loadPdf } from '../pdfdoc';
import { makeBrokenPdf, makeImagePdf, makePdf } from './fixtures';

/** Stub recoder: replaces the photo with the requested number of bytes. */
function recoder(size: number, calls: { maxDimension: number; quality: number; bytes: number }[] = []): ImageRecoder {
  return async (jpeg, maxDimension, quality) => {
    calls.push({ maxDimension, quality, bytes: jpeg.byteLength });
    return { bytes: new Uint8Array(size), width: 400, height: 300 };
  };
}

describe('condensePdf (keep-text compression)', () => {
  it('shrinks an embedded photo and keeps the pages intact', async () => {
    const bytes = await makeImagePdf({ colorBytes: 60 * 1024, pages: 2 });
    const calls: { maxDimension: number; quality: number; bytes: number }[] = [];
    const progress: number[] = [];

    const result = await condensePdf(bytes, {
      maxDimension: 1920,
      quality: 0.65,
      recode: recoder(8 * 1024, calls),
      onProgress: (value) => progress.push(value),
    });

    expect(result.stats.photos).toBeGreaterThanOrEqual(1);
    expect(result.stats.shrunk).toBe(1);
    expect(result.fellBackToOriginal).toBe(false);
    expect(result.afterSize).toBeLessThan(result.beforeSize);
    expect(result.savedBytes).toBeGreaterThan(0);
    expect(calls[0]).toMatchObject({ maxDimension: 1920, quality: 0.65 });
    expect(progress.at(-1)).toBe(1);
    expect(result.notes.join(' ')).toMatch(/photos re-encoded/i);
    expect(result.notes.join(' ')).toMatch(/text/i);

    const reloaded = await loadPdf(result.bytes);
    expect(reloaded.getPageCount()).toBe(2);
  });

  it('returns the untouched original when the re-encode is not smaller', async () => {
    const bytes = await makeImagePdf({ colorBytes: 20 * 1024 });
    const result = await condensePdf(bytes, { recode: recoder(40 * 1024) });

    expect(result.fellBackToOriginal).toBe(true);
    expect(result.bytes).toBe(bytes);
    expect(result.savedBytes).toBe(0);
    expect(result.stats.noGain).toBe(1);
  });

  it('never re-encodes masks, CMYK or already-small images', async () => {
    const mask = await condensePdf(await makeImagePdf({ imageMask: true }), { recode: recoder(1024) });
    expect(mask.stats.skippedMask).toBe(1);
    expect(mask.stats.shrunk).toBe(0);

    const cmyk = await condensePdf(await makeImagePdf({ colorSpace: 'DeviceCMYK' }), { recode: recoder(1024) });
    expect(cmyk.stats.skippedColor).toBe(1);
    expect(cmyk.stats.shrunk).toBe(0);

    const small = await condensePdf(await makeImagePdf({ colorBytes: 2048 }), { recode: recoder(512) });
    expect(small.stats.skippedSmall).toBe(1);
    expect(small.stats.shrunk).toBe(0);

    const flate = await condensePdf(await makeImagePdf({ filter: 'FlateDecode' }), { recode: recoder(512) });
    expect(flate.stats.skippedFormat).toBe(1);
  });

  it('says so honestly when a document has no photos at all', async () => {
    const bytes = await makePdf([{}, {}]);
    const result = await condensePdf(bytes, { recode: recoder(1024) });
    expect(result.stats.photos).toBe(0);
    expect(result.bytes).toBe(bytes);
    expect(result.notes.join(' ')).toMatch(/no embedded photos/i);
  });

  it('maps a broken file to a friendly error code', async () => {
    await expect(condensePdf(makeBrokenPdf(), { recode: recoder(10) })).rejects.toMatchObject({ code: 'CORRUPTED' });
  });

  it('treats a decode failure as a skip, not a crash', async () => {
    const bytes = await makeImagePdf({ colorBytes: 30 * 1024 });
    const result = await condensePdf(bytes, { recode: vi.fn(async () => null) });
    expect(result.stats.decodeFail).toBe(1);
    expect(result.bytes).toBe(bytes);
  });
});
