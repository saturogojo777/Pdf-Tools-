import { describe, expect, it } from 'vitest';
import { COMPRESSION_PRESETS, compressPdf } from '../compress';
import { loadPdf } from '../pdfdoc';
import type { PageRasterizer, RasterOptions } from '../types';
import { makeDensePdf, makePdf, makePng } from './fixtures';

/**
 * The rasterizer is the only canvas-dependent step. In Node we inject a real PNG
 * encoder instead of a browser canvas, so compression, page rebuilding, fallback
 * and size accounting are all exercised against genuine bytes.
 */
function pngRasterizer(size = 48): PageRasterizer {
  const calls: { pageIndex: number; options: RasterOptions }[] = [];
  const rasterize: PageRasterizer & { calls: typeof calls } = async (_bytes, pageIndex, options) => {
    calls.push({ pageIndex, options });
    return {
      data: makePng(size, size),
      mimeType: 'image/png',
      width: size,
      height: size,
    };
  };
  rasterize.calls = calls;
  return rasterize;
}

describe('compressPdf', () => {
  it('rebuilds every page and reports real before/after sizes', async () => {
    const bytes = await makeDensePdf(4);
    const rasterize = pngRasterizer();
    const progress: number[] = [];

    const result = await compressPdf(bytes, 'balanced', {
      rasterize,
      onProgress: (value) => progress.push(value),
    });

    expect(result.pageCount).toBe(4);
    expect(result.beforeSize).toBe(bytes.byteLength);
    expect(result.afterSize).toBe(result.bytes.byteLength);
    expect(result.fellBackToOriginal).toBe(false);
    expect(result.afterSize).toBeLessThan(result.beforeSize);
    expect(result.savedPercent).toBeGreaterThan(0);
    expect(result.metrics.level).toBe('balanced');

    const reloaded = await loadPdf(result.bytes);
    expect(reloaded.getPageCount()).toBe(4);
    const first = reloaded.getPage(0).getSize();
    expect(Math.round(first.width)).toBe(400);
    expect(Math.round(first.height)).toBe(600);

    expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });

  it('passes the preset scale and quality to the rasterizer for each page', async () => {
    const bytes = await makePdf([{ width: 300, height: 400 }, { width: 300, height: 400 }]);
    const rasterize = pngRasterizer();
    await compressPdf(bytes, 'maximum', { rasterize });

    const calls = (rasterize as PageRasterizer & { calls: { pageIndex: number; options: RasterOptions }[] }).calls;
    expect(calls.map((call) => call.pageIndex)).toEqual([0, 1]);
    expect(calls[0]?.options.quality).toBeCloseTo(COMPRESSION_PRESETS.maximum.quality, 5);
    expect(calls[0]?.options.format).toBe('jpeg');
    expect(calls[0]?.options.scale).toBeCloseTo(COMPRESSION_PRESETS.maximum.scale, 5);
  });

  it('keeps the original when rasterization would not save space', async () => {
    const bytes = await makePdf([{ width: 50, height: 50 }]);
    // A large PNG makes the "compressed" build much bigger than the source.
    const rasterize = pngRasterizer(1200);
    const result = await compressPdf(bytes, 'smart', { rasterize });

    expect(result.fellBackToOriginal).toBe(true);
    expect(result.bytes).toBe(bytes);
    expect(result.afterSize).toBe(bytes.byteLength);
    expect(result.notes.join(' ')).toContain('already smaller');
  });

  it('keeps the visual orientation of rotated pages', async () => {
    const bytes = await makeDensePdf(1, true);
    const result = await compressPdf(bytes, 'balanced', { rasterize: pngRasterizer() });
    expect(result.fellBackToOriginal).toBe(false);
    const page = (await loadPdf(result.bytes)).getPage(0);
    const size = page.getSize();
    // 400x600 rotated 90° renders as 600x400; the raster is baked in, so rotation resets.
    expect(Math.round(size.width)).toBe(600);
    expect(Math.round(size.height)).toBe(400);
    expect(page.getRotation().angle).toBe(0);
  });

  it('rejects an empty document', async () => {
    const empty = await makePdf([]);
    await expect(compressPdf(empty, 'smart', { rasterize: pngRasterizer() })).rejects.toMatchObject({
      code: 'CORRUPTED',
    });
  });
});
