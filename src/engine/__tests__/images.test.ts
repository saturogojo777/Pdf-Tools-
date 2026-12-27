import { describe, expect, it } from 'vitest';
import { imagesToPdf, PAGE_SIZES, sniffImageKind } from '../images';
import { loadPdf } from '../pdfdoc';
import type { RasterPage } from '../types';
import { makeJpeg, makePng } from './fixtures';

const pageGeometry = async (bytes: Uint8Array) => {
  const doc = await loadPdf(bytes);
  return doc.getPages().map((page) => {
    const size = page.getSize();
    return { width: Math.round(size.width), height: Math.round(size.height) };
  });
};

describe('imagesToPdf', () => {
  it('converts a PNG and a JPEG into two real pages', async () => {
    const output = await imagesToPdf(
      [
        { name: 'wide.png', bytes: makePng(400, 200), mimeType: 'image/png', width: 400, height: 200 },
        { name: 'tall.png', bytes: makePng(200, 400), mimeType: 'image/png', width: 200, height: 400 },
      ],
      { pagePreset: 'auto', orientation: 'auto', marginPt: 0, fit: 'fit' },
    );

    expect(output.pageCount).toBe(2);
    const pages = await pageGeometry(output.bytes);
    expect(pages[0]?.width).toBeGreaterThan(pages[0]?.height ?? 0);
    expect(pages[1]?.height).toBeGreaterThan(pages[1]?.width ?? 0);
  });

  it('embeds JPEG bytes directly', async () => {
    const output = await imagesToPdf([{ name: 'tiny.jpg', bytes: makeJpeg(), mimeType: 'image/jpeg' }], {
      pagePreset: 'a4',
      orientation: 'portrait',
      marginPt: 24,
      fit: 'fit',
    });
    expect(output.pageCount).toBe(1);
    const [page] = await pageGeometry(output.bytes);
    expect(page).toEqual({ width: 595, height: 842 });
  });

  it('honours A4 + landscape + margins', async () => {
    const output = await imagesToPdf(
      [{ name: 'photo.png', bytes: makePng(300, 200), mimeType: 'image/png', width: 300, height: 200 }],
      { pagePreset: 'a4', orientation: 'landscape', marginPt: 36, fit: 'fit' },
    );
    const [page] = await pageGeometry(output.bytes);
    expect(page?.width).toBeCloseTo(PAGE_SIZES.a4.height, 0);
    expect(page?.height).toBeCloseTo(PAGE_SIZES.a4.width, 0);
    expect(output.notes.join(' ')).toContain('36pt');
  });

  it('auto-rotates to the image aspect when orientation is auto', async () => {
    const output = await imagesToPdf(
      [{ name: 'pano.png', bytes: makePng(800, 300), mimeType: 'image/png', width: 800, height: 300 }],
      { pagePreset: 'letter', orientation: 'auto', marginPt: 0, fit: 'fit' },
    );
    const [page] = await pageGeometry(output.bytes);
    expect(page?.width).toBeGreaterThan(page?.height ?? 0);
  });

  it('decodes WebP through the injected fallback', async () => {
    const webpBytes = new TextEncoder().encode('RIFF....WEBPVP8 fake');
    const decoded: RasterPage = { data: makePng(64, 64), mimeType: 'image/png', width: 64, height: 64 };
    let called = false;

    const output = await imagesToPdf([{ name: 'shot.webp', bytes: webpBytes, mimeType: 'image/webp' }], {
      pagePreset: 'auto',
      orientation: 'auto',
      marginPt: 12,
      fit: 'fit',
      decodeFallback: async () => {
        called = true;
        return decoded;
      },
    });

    expect(called).toBe(true);
    expect(output.pageCount).toBe(1);
  });

  it('rejects WebP when no decoder is available', async () => {
    const webpBytes = new TextEncoder().encode('RIFF....WEBPVP8 fake');
    await expect(
      imagesToPdf([{ name: 'shot.webp', bytes: webpBytes, mimeType: 'image/webp' }], {
        pagePreset: 'auto',
        orientation: 'auto',
        marginPt: 0,
        fit: 'fit',
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_IMAGE' });
  });

  it('rejects unknown image data and empty selection', async () => {
    await expect(
      imagesToPdf([{ name: 'file.bin', bytes: new TextEncoder().encode('nope'), mimeType: 'application/octet-stream' }], {
        pagePreset: 'auto',
        orientation: 'auto',
        marginPt: 0,
        fit: 'fit',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_IMAGE' });

    await expect(
      imagesToPdf([], { pagePreset: 'auto', orientation: 'auto', marginPt: 0, fit: 'fit' }),
    ).rejects.toMatchObject({ code: 'EMPTY_SELECTION' });
  });

  it('sniffs magic bytes rather than trusting file names', () => {
    expect(sniffImageKind(makePng(2, 2))).toBe('png');
    expect(sniffImageKind(makeJpeg())).toBe('jpeg');
    expect(sniffImageKind(new TextEncoder().encode('RIFF0000WEBPVP8 '))).toBe('webp');
    expect(sniffImageKind(new TextEncoder().encode('GIF89a'))).toBe('unknown');
  });
});
