// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { deflateSync, inflateSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from '@cantoo/pdf-lib';
import { condensePdf } from '@/engine/condense';
import { describeRawImage, undoPredictor } from '@/engine/rawImage';
import { inspectPdf } from '@/engine/inspect';

/**
 * B9 — lossless page images.
 *
 * Scanned textbooks are usually FlateDecode bitmaps, not JPEGs, which is why "Keep text" compression
 * reported 139 MB → 139 MB on a real device. These tests cover the predictor maths, the
 * classification rules, and a full engine pass that rewrites a Flate image into a JPEG.
 */

/** PNG-style row filtering: the inverse of `undoPredictor` for predictor 10–15. */
function applyPngPredictor(samples: Uint8Array, width: number, height: number, channels: 1 | 3): Uint8Array {
  const rowSize = width * channels;
  const out = new Uint8Array(height * (rowSize + 1));
  const filters = [0, 1, 2, 3, 4];
  for (let row = 0; row < height; row += 1) {
    const type = filters[row % filters.length] ?? 0;
    const base = row * rowSize;
    out[row * (rowSize + 1)] = type;
    for (let index = 0; index < rowSize; index += 1) {
      const value = samples[base + index] ?? 0;
      const left = index >= channels ? samples[base + index - channels] ?? 0 : 0;
      const up = row > 0 ? samples[base - rowSize + index] ?? 0 : 0;
      const upLeft = row > 0 && index >= channels ? samples[base - rowSize + index - channels] ?? 0 : 0;
      let encoded: number;
      switch (type) {
        case 1:
          encoded = value - left;
          break;
        case 2:
          encoded = value - up;
          break;
        case 3:
          encoded = value - ((left + up) >> 1);
          break;
        case 4: {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - upLeft);
          const predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
          encoded = value - predictor;
          break;
        }
        default:
          encoded = value;
      }
      out[row * (rowSize + 1) + 1 + index] = encoded & 0xff;
    }
  }
  return out;
}

/** TIFF predictor 2: horizontal differencing only, no per-row filter byte. */
function applyTiffPredictor(samples: Uint8Array, width: number, height: number, channels: 1 | 3): Uint8Array {
  const rowSize = width * channels;
  const out = samples.slice();
  for (let row = 0; row < height; row += 1) {
    const base = row * rowSize;
    for (let index = rowSize - 1; index >= channels; index -= 1) {
      out[base + index] = ((samples[base + index] ?? 0) - (samples[base + index - channels] ?? 0)) & 0xff;
    }
  }
  return out;
}

function sampleBuffer(size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  let seed = 7;
  for (let index = 0; index < size; index += 1) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    bytes[index] = seed & 0xff;
  }
  return bytes;
}

describe('png predictors', () => {
  it.each([
    { channels: 3 as const, width: 9, height: 4 },
    { channels: 1 as const, width: 7, height: 6 },
  ])('round-trips every filter type ($channels channels)', ({ channels, width, height }) => {
    const samples = sampleBuffer(width * height * channels);
    const encoded = applyPngPredictor(samples, width, height, channels);
    const decoded = undoPredictor(encoded, width, height, channels, 12);
    expect(decoded).not.toBeNull();
    expect(Array.from(decoded ?? [])).toEqual(Array.from(samples));
  });

  it('round-trips the TIFF predictor', () => {
    const samples = sampleBuffer(8 * 5 * 3);
    const encoded = applyTiffPredictor(samples, 8, 5, 3);
    const decoded = undoPredictor(encoded, 8, 5, 3, 2);
    expect(Array.from(decoded ?? [])).toEqual(Array.from(samples));
  });

  it('rejects a truncated stream instead of emitting garbled pixels', () => {
    expect(undoPredictor(new Uint8Array(10), 64, 64, 3, 1)).toBeNull();
    expect(undoPredictor(new Uint8Array(10), 64, 64, 3, 12)).toBeNull();
    expect(undoPredictor(new Uint8Array(10), 64, 64, 3, 5)).toBeNull();
  });
});

describe('image classification', () => {
  async function imageDict(entries: Record<string, unknown>, contents: Uint8Array | null = new Uint8Array(2048)) {
    const doc = await PDFDocument.create();
    const dict = doc.context.obj({
      Type: 'XObject',
      Subtype: 'Image',
      Width: PDFNumber.of(16),
      Height: PDFNumber.of(16),
      ...entries,
    });
    return { doc, dict, contents };
  }

  it('accepts an 8-bit Flate RGB bitmap', async () => {
    const { dict, contents } = await imageDict({
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: PDFNumber.of(8),
      Filter: 'FlateDecode',
    });
    const described = describeRawImage(dict, contents);
    expect(described.status).toBe('ok');
    if (described.status === 'ok') {
      expect(described.channels).toBe(3);
      expect(described.predictor).toBe(1);
    }
  });

  it('reads the predictor out of DecodeParms', async () => {
    const { doc, dict, contents } = await imageDict({
      ColorSpace: 'DeviceGray',
      BitsPerComponent: PDFNumber.of(8),
      Filter: 'FlateDecode',
    });
    dict.set(PDFName.of('DecodeParms'), doc.context.obj({ Predictor: PDFNumber.of(12), Colors: PDFNumber.of(1) }));
    const described = describeRawImage(dict, contents);
    expect(described.status).toBe('ok');
    if (described.status === 'ok') expect(described.predictor).toBe(12);
  });

  it.each([
    ['CMYK colour', { ColorSpace: 'DeviceCMYK', BitsPerComponent: PDFNumber.of(8), Filter: 'FlateDecode' }, 'color'],
    ['4-bit samples', { ColorSpace: 'DeviceRGB', BitsPerComponent: PDFNumber.of(4), Filter: 'FlateDecode' }, 'bits'],
    ['a JPEG stream', { ColorSpace: 'DeviceRGB', BitsPerComponent: PDFNumber.of(8), Filter: 'DCTDecode' }, 'format'],
    ['an inverted Decode array', { ColorSpace: 'DeviceRGB', BitsPerComponent: PDFNumber.of(8), Filter: 'FlateDecode', Decode: [1, 0, 1, 0, 1, 0] }, 'decode'],
  ])('refuses %s', async (_label, entries, reason) => {
    const { dict, contents } = await imageDict(entries as Record<string, unknown>);
    const described = describeRawImage(dict, contents);
    expect(described.status).toBe('skip');
    if (described.status === 'skip') expect(described.reason).toBe(reason);
  });

  it('refuses an image that carries a soft mask', async () => {
    const doc = await PDFDocument.create();
    const maskRef = doc.context.register(PDFRawStream.of(doc.context.obj({ Subtype: 'Image' }), new Uint8Array(4)));
    const dict = doc.context.obj({
      Subtype: 'Image',
      Width: PDFNumber.of(16),
      Height: PDFNumber.of(16),
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: PDFNumber.of(8),
      Filter: 'FlateDecode',
      SMask: maskRef,
    });
    const described = describeRawImage(dict, new Uint8Array(2048));
    expect(described.status).toBe('skip');
    if (described.status === 'skip') expect(described.reason).toBe('mask');
  });
});

describe('browser inflate (the code path the phone runs)', () => {
  it('inflates a real zlib stream through DecompressionStream', async () => {
    const { browserInflate } = await import('@/engine/condense');
    const source = sampleBuffer(4096);
    const inflated = await browserInflate(new Uint8Array(deflateSync(source)));
    expect(inflated).not.toBeNull();
    expect(Array.from(inflated ?? [])).toEqual(Array.from(source));
  });

  it('returns null for bytes that are not zlib', async () => {
    const { browserInflate } = await import('@/engine/condense');
    await expect(browserInflate(new Uint8Array([1, 2, 3, 4, 5]))).resolves.toBeNull();
  });
});

describe('keep-text compression of a lossless scan', () => {
  const WIDTH = 220;
  const HEIGHT = 220;

  async function flateScan(): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 400]);
    const samples = sampleBuffer(WIDTH * HEIGHT * 3);
    const encoded = applyPngPredictor(samples, WIDTH, HEIGHT, 3);
    const dict = doc.context.obj({
      Type: 'XObject',
      Subtype: 'Image',
      Width: PDFNumber.of(WIDTH),
      Height: PDFNumber.of(HEIGHT),
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: PDFNumber.of(8),
      Filter: 'FlateDecode',
      DecodeParms: doc.context.obj({
        Predictor: PDFNumber.of(12),
        Colors: PDFNumber.of(3),
        BitsPerComponent: PDFNumber.of(8),
        Columns: PDFNumber.of(WIDTH),
      }),
    });
    const ref = doc.context.register(PDFRawStream.of(dict, new Uint8Array(deflateSync(encoded))));
    page.node.set(PDFName.of('Scan'), ref);
    return doc.save();
  }

  it('rewrites the bitmap to a JPEG and keeps the page count', async () => {
    const bytes = await flateScan();
    const tiny = new Uint8Array(900); // stands in for the JPEG the canvas would produce
    const out = await condensePdf(bytes, {
      inflate: async (compressed) => new Uint8Array(inflateSync(compressed)),
      recodeRaw: async () => ({ bytes: tiny, width: 128, height: 128 }),
      recode: async () => null,
    });

    expect(out.stats.shrunkLossless).toBe(1);
    expect(out.stats.shrunk).toBe(1);
    expect(out.afterSize).toBeLessThan(out.beforeSize);
    expect(out.notes.join(' ')).toContain('lossless page images converted to JPEG');

    const reopened = await PDFDocument.load(out.bytes);
    expect(reopened.getPageCount()).toBe(1);
    const images = reopened.context
      .enumerateIndirectObjects()
      .map(([, object]) => object)
      .filter((object): object is PDFRawStream => object instanceof PDFRawStream)
      .map((stream) => stream.dict)
      .filter((dict) => String(dict.lookup(PDFName.of('Subtype')) ?? '') === '/Image');
    expect(images).toHaveLength(1);
    const rewritten = images[0] ?? reopened.context.obj({});
    expect(String(rewritten.lookup(PDFName.of('Filter')) ?? '')).toBe('/DCTDecode');
    expect(String(rewritten.lookup(PDFName.of('DecodeParms')) ?? '')).toBe('');
    expect((rewritten.lookup(PDFName.of('Width')) as PDFNumber).asNumber()).toBe(128);
    expect((rewritten.lookup(PDFName.of('ColorSpace')) ?? '').toString()).toBe('/DeviceRGB');
    await expect(inspectPdf(out.bytes)).resolves.toMatchObject({ pageCount: 1 });
  });

  it('leaves a masked bitmap alone and says why', async () => {
    const bytes = await flateScan();
    const doc = await PDFDocument.load(bytes);
    const first = doc.context
      .enumerateIndirectObjects()
      .find(([, object]) => object instanceof PDFRawStream && String(object.dict.lookup(PDFName.of('Subtype'))) === '/Image');
    if (!first) throw new Error('fixture image missing');
    const maskRef = doc.context.register(PDFRawStream.of(doc.context.obj({ Subtype: 'Image' }), new Uint8Array(4)));
    (first[1] as PDFRawStream).dict.set(PDFName.of('SMask'), maskRef);
    const withMask = await doc.save();

    const out = await condensePdf(withMask, {
      inflate: async (compressed) => new Uint8Array(inflateSync(compressed)),
      recodeRaw: async () => ({ bytes: new Uint8Array(900), width: 128, height: 128 }),
      recode: async () => null,
    });
    expect(out.stats.shrunkLossless).toBe(0);
    expect(out.stats.skippedFormat).toBeGreaterThanOrEqual(1);
    expect(out.fellBackToOriginal).toBe(true);
    expect(out.bytes).toBe(withMask);
  });

  it('skips the lossless path entirely when the platform cannot inflate', async () => {
    const bytes = await flateScan();
    const out = await condensePdf(bytes, {
      inflate: async () => null,
      recodeRaw: async () => ({ bytes: new Uint8Array(900), width: 128, height: 128 }),
      recode: async () => null,
    });
    expect(out.stats.shrunkLossless).toBe(0);
    expect(out.stats.decodeFail).toBe(1);
    expect(out.bytes).toBe(bytes);
  });
});
