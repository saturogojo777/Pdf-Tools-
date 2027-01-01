import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, type PDFDocument } from '@cantoo/pdf-lib';
import type { ByteArray } from './types';

/**
 * Decoding for lossless (FlateDecode) page images — the reason "Keep text" compression used to
 * report 139 MB → 139 MB on a scanned textbook.
 *
 * A scan is rarely one big JPEG. Printers and scanners commonly store each page as an uncompressed
 * RGB or Gray bitmap wrapped in FlateDecode (often with PNG predictors), and those streams are
 * several times bigger than the JPEG they would become. Re-encoding them keeps every vector, font
 * and text run untouched — only the bitmap is replaced — so the file shrinks and the text stays
 * selectable.
 *
 * What this module deliberately refuses to touch (and the engine reports as skipped):
 *  - CMYK / ICCBased / Indexed / Separation colour (a canvas round-trip would shift colours),
 *  - images with /SMask or /Mask (the mask would have to be rescaled in lockstep),
 *  - bit depths other than 8, JPX/CCITT/LZW and inverted /Decode arrays.
 */

/** Raw 8-bit samples in PDF row order, after predictors have been undone. */
export interface RawImage {
  width: number;
  height: number;
  /** 1 = gray, 3 = RGB. */
  channels: 1 | 3;
  samples: Uint8Array;
}

/** Inflates a zlib stream. Injected so the engine stays testable in Node. */
export type Inflater = (bytes: ByteArray) => Promise<Uint8Array | null>;

export type RawSkipReason = 'format' | 'color' | 'bits' | 'mask' | 'decode';

export interface RawImageSpec {
  status: 'ok';
  width: number;
  height: number;
  channels: 1 | 3;
  /** 1 = none, 2 = TIFF horizontal, 10–15 = PNG per-row filters. */
  predictor: number;
  contents: ByteArray;
}

export type RawImageDescription = RawImageSpec | { status: 'skip'; reason: RawSkipReason };

function nameOf(value: unknown): string {
  return value ? String(value) : '';
}

function numberOr(value: unknown, fallback: number): number {
  const candidate = value as { asNumber?: () => number } | null;
  if (candidate && typeof candidate.asNumber === 'function') {
    const parsed = candidate.asNumber();
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

/** `/Filter` may be a name or an array; across several decoders we only accept plain Flate. */
function isPlainFlate(filter: unknown): boolean {
  if (!filter) return false;
  if (filter instanceof PDFArray) {
    if (filter.size() !== 1) return false;
    return nameOf(filter.get(0)) === '/FlateDecode';
  }
  return nameOf(filter) === '/FlateDecode';
}

function predictorOf(dict: PDFDict): number {
  const parms = dict.lookup(PDFName.of('DecodeParms')) ?? dict.lookup(PDFName.of('DP'));
  let target: unknown = parms;
  if (parms instanceof PDFArray && parms.size() > 0) target = parms.get(0);
  if (!(target instanceof PDFDict)) return 1;
  return numberOr(target.lookup(PDFName.of('Predictor')), 1);
}

/**
 * Decides whether an image stream can be rebuilt from its own samples.
 * Reads only the dictionary, so it is cheap and side-effect free.
 */
export function describeRawImage(dict: PDFDict, contents: ByteArray | null): RawImageDescription {
  if (!contents || contents.byteLength === 0) return { status: 'skip', reason: 'format' };
  if (dict.lookup(PDFName.of('SMask')) || dict.lookup(PDFName.of('Mask'))) return { status: 'skip', reason: 'mask' };
  if (dict.lookup(PDFName.of('Decode'))) return { status: 'skip', reason: 'decode' };
  if (!isPlainFlate(dict.lookup(PDFName.of('Filter')))) return { status: 'skip', reason: 'format' };

  const bits = numberOr(dict.lookup(PDFName.of('BitsPerComponent')), 0);
  if (bits !== 8) return { status: 'skip', reason: 'bits' };

  const colorSpace = nameOf(dict.lookup(PDFName.of('ColorSpace')));
  const channels: 1 | 3 | null =
    colorSpace === '/DeviceGray' ? 1 : colorSpace === '/DeviceRGB' ? 3 : null;
  if (!channels) return { status: 'skip', reason: 'color' };

  const width = Math.round(numberOr(dict.lookup(PDFName.of('Width')), 0));
  const height = Math.round(numberOr(dict.lookup(PDFName.of('Height')), 0));
  if (width <= 0 || height <= 0) return { status: 'skip', reason: 'format' };

  return { status: 'ok', width, height, channels, predictor: predictorOf(dict), contents };
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Undoes the predictor that FlateDecode applied on top of the samples.
 *
 * PDF uses two families here: predictor 2 is plain horizontal differencing (TIFF), and 10–15 prepend
 * one filter byte per row (PNG). Getting this wrong produces a recognisable garble, so the
 * implementation is exercised by round-trip tests rather than trusted by inspection.
 */
export function undoPredictor(
  data: Uint8Array,
  width: number,
  height: number,
  channels: 1 | 3,
  predictor: number,
): Uint8Array | null {
  const rowSize = width * channels;
  if (rowSize <= 0 || height <= 0) return null;

  if (predictor === 1) {
    if (data.byteLength < rowSize * height) return null;
    return data.slice(0, rowSize * height);
  }

  if (predictor === 2) {
    if (data.byteLength < rowSize * height) return null;
    const out = data.slice(0, rowSize * height);
    for (let row = 0; row < height; row += 1) {
      const base = row * rowSize;
      for (let index = channels; index < rowSize; index += 1) {
        const value = (out[base + index] ?? 0) + (out[base + index - channels] ?? 0);
        out[base + index] = value & 0xff;
      }
    }
    return out;
  }

  if (predictor < 10) return null;
  const stride = rowSize + 1;
  if (data.byteLength < stride * height) return null;

  const out = new Uint8Array(rowSize * height);
  let previous = new Uint8Array(rowSize);
  for (let row = 0; row < height; row += 1) {
    const type = data[row * stride] ?? 0;
    const source = data.subarray(row * stride + 1, row * stride + stride);
    const current = new Uint8Array(rowSize);
    for (let index = 0; index < rowSize; index += 1) {
      const raw = source[index] ?? 0;
      const left = index >= channels ? current[index - channels] ?? 0 : 0;
      const up = previous[index] ?? 0;
      const upLeft = index >= channels ? previous[index - channels] ?? 0 : 0;
      let value: number;
      switch (type) {
        case 0:
          value = raw;
          break;
        case 1:
          value = raw + left;
          break;
        case 2:
          value = raw + up;
          break;
        case 3:
          value = raw + ((left + up) >> 1);
          break;
        case 4:
          value = raw + paeth(left, up, upLeft);
          break;
        default:
          return null;
      }
      current[index] = value & 0xff;
    }
    out.set(current, row * rowSize);
    previous = current;
  }
  return out;
}

/** Rewrites an image stream in place so every reader sees a normal baseline JPEG. */
export function markAsJpeg(dict: PDFDict, width: number, height: number): void {
  dict.delete(PDFName.of('DecodeParms'));
  dict.delete(PDFName.of('DP'));
  dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
  // Canvas JPEGs are three-channel YCbCr. Declaring DeviceRGB for a gray source keeps the pixels
  // identical (R=G=B) and avoids a three-component JPEG being read as a one-component image.
  dict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
  dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
  dict.set(PDFName.of('Width'), PDFNumber.of(width));
  dict.set(PDFName.of('Height'), PDFNumber.of(height));
}

/** Registers the replacement stream for the same object reference, so the page keeps pointing at it. */
export function assignStream(doc: PDFDocument, ref: Parameters<PDFDocument['context']['assign']>[0], dict: PDFDict, bytes: ByteArray): void {
  doc.context.assign(ref, PDFRawStream.of(dict, bytes));
}
