import { PDFArray, PDFDocument, PDFName, PDFNumber, PDFRawStream } from '@cantoo/pdf-lib';
import { PdfToolError } from './errors';
import { toBytes } from './pdfdoc';
import type { ByteArray, ProgressReport, ToolOutput } from './types';

/**
 * "Keep text" compression: instead of rasterising whole pages (which destroys
 * selectable text), every embedded DCTDecode photo is re-encoded in place and the
 * page content, fonts and vectors are left exactly as they were.
 */

export interface CondensedImage {
  bytes: ByteArray;
  width: number;
  height: number;
}

/**
 * Canvas work is injected, exactly like `PageRasterizer`, so the whole walk is
 * testable in Node where no image decoder exists.
 */
export type ImageRecoder = (
  jpeg: ByteArray,
  maxDimension: number,
  quality: number,
) => Promise<CondensedImage | null>;

export interface CondenseStats {
  photos: number;
  shrunk: number;
  skippedMask: number;
  skippedFormat: number;
  skippedColor: number;
  skippedSmall: number;
  decodeFail: number;
  noGain: number;
  /** `filter=… cs=…` breadcrumbs for the first few skipped images. */
  samples: string[];
}

export interface CondenseOptions {
  /** Longest edge kept for an embedded photo. */
  maxDimension?: number;
  /** JPEG quality for the re-encode (0–1). */
  quality?: number;
  recode: ImageRecoder;
  password?: string;
  fileName?: string;
  onProgress?: ProgressReport;
}

export interface CondenseResult extends ToolOutput {
  beforeSize: number;
  afterSize: number;
  savedBytes: number;
  savedPercent: number;
  stats: CondenseStats;
  /** True when nothing could be shrunk and the untouched original is returned. */
  fellBackToOriginal: boolean;
}

export const CONDENSE_PRESETS = {
  high: { maxDimension: 2560, quality: 0.8, label: 'High quality' },
  medium: { maxDimension: 1920, quality: 0.65, label: 'Balanced' },
} as const;

export type CondensePreset = keyof typeof CONDENSE_PRESETS;

/** Images smaller than this are not worth a re-encode round-trip. */
const MIN_IMAGE_BYTES = 10 * 1024;

function emptyStats(): CondenseStats {
  return {
    photos: 0,
    shrunk: 0,
    skippedMask: 0,
    skippedFormat: 0,
    skippedColor: 0,
    skippedSmall: 0,
    decodeFail: 0,
    noGain: 0,
    samples: [],
  };
}

function summarize(stats: CondenseStats, tinyGain = false): string[] {
  const notes: string[] = [];
  if (stats.shrunk > 0) {
    notes.push(`${stats.shrunk} of ${stats.photos} photos re-encoded`);
  } else if (stats.photos === 0) {
    notes.push('No embedded photos found — the original is returned untouched');
  } else {
    notes.push('No photo could be shrunk, so the original is returned untouched');
  }
  notes.push('Text, links and vectors stay editable');
  const skipped = stats.skippedMask + stats.skippedFormat + stats.skippedColor + stats.skippedSmall + stats.decodeFail + stats.noGain;
  if (skipped > 0) notes.push(`${skipped} images left as-is (masks, CMYK, vector or already small)`);
  // Honesty: a keep-text run that saves under 1 % is not a win. Say why, and name the mode that
  // actually helps this class of file instead of leaving the user with "−0 %".
  if (tinyGain) {
    notes.push('Saving under 1 % — this file is mostly images keep-text cannot re-encode; Rasterise pages cuts scans far more');
  }
  return notes;
}

/**
 * Whether an image's colour space is safe for a canvas round-trip. CMYK is not:
 * a canvas re-encode would visibly shift every colour, so those stay untouched.
 */
function isSafeColorSpace(context: PDFDocument['context'], colorSpace: unknown): boolean {
  const resolve = (value: unknown): unknown => {
    try {
      return context.lookup(value as never) ?? value;
    } catch {
      return value;
    }
  };
  const iccComponents = (value: unknown): number => {
    const profile = resolve(value) as { dict?: { get: (name: PDFName) => unknown } } | undefined;
    const raw = profile?.dict?.get(PDFName.of('N')) as { asNumber?: () => number } | undefined;
    const n = raw?.asNumber?.();
    return typeof n === 'number' ? n : 0;
  };

  const text = colorSpace ? String(colorSpace) : '';
  if (!text || /RGB|Gray|Grey/i.test(text)) return true;
  try {
    const array = resolve(colorSpace);
    if (array instanceof PDFArray && array.size() > 0) {
      const head = String(resolve(array.get(0)) ?? '');
      if (head === '/ICCBased') {
        const n = iccComponents(array.get(1));
        return n === 1 || n === 3;
      }
      if (head === '/Indexed' || head === '/Separation' || head === '/DeviceN') {
        return false;
      }
    }
  } catch {
    return false;
  }
  return false;
}

/** Re-encodes embedded JPEGs in place. Falls back to the original when nothing shrinks. */
export async function condensePdf(bytes: ByteArray, options: CondenseOptions): Promise<CondenseResult> {
  const maxDimension = options.maxDimension ?? CONDENSE_PRESETS.high.maxDimension;
  const quality = options.quality ?? CONDENSE_PRESETS.high.quality;
  options.onProgress?.(0.02, 'Reading the document');

  let doc: PDFDocument;
  let pageCount = 0;
  try {
    doc = await PDFDocument.load(toBytes(bytes), {
      password: options.password,
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
    // Reading the page tree is lazy, so a damaged file only fails here.
    pageCount = doc.getPageCount();
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/password/i.test(message)) {
      throw new PdfToolError('WRONG_PASSWORD', 'the document is encrypted');
    }
    throw new PdfToolError('CORRUPTED', 'the document could not be parsed');
  }

  const context = doc.context;
  const stats = emptyStats();
  const entries = context.enumerateIndirectObjects();
  const sample = (line: string) => {
    if (stats.samples.length < 8) stats.samples.push(line);
  };

  for (let index = 0; index < entries.length; index += 1) {
    const [ref, object] = entries[index] ?? [];
    if (!(object instanceof PDFRawStream) || !ref) continue;
    const dict = object.dict;
    const subtype = dict.lookup(PDFName.of('Subtype'));
    if (String(subtype ?? '') !== '/Image') {
      if (index % 40 === 0) options.onProgress?.(0.05 + (index / entries.length) * 0.85, 'Scanning images');
      continue;
    }
    stats.photos += 1;

    try {
      if (dict.lookup(PDFName.of('ImageMask'))) {
        stats.skippedMask += 1;
        continue;
      }
      const filter = String(dict.lookup(PDFName.of('Filter')) ?? '');
      if (!filter.includes('DCTDecode') || filter.includes('JPXDecode')) {
        stats.skippedFormat += 1;
        sample(`filter=${filter || '(none)'}`);
        continue;
      }
      const colorSpace = dict.lookup(PDFName.of('ColorSpace'));
      if (!isSafeColorSpace(context, colorSpace)) {
        stats.skippedColor += 1;
        sample(`colorspace=${String(colorSpace ?? '(none)').slice(0, 60)}`);
        continue;
      }
      const contents = object.getContents();
      if (!contents || contents.byteLength < MIN_IMAGE_BYTES) {
        stats.skippedSmall += 1;
        continue;
      }
      const recoded = await options.recode(contents, maxDimension, quality);
      if (!recoded) {
        stats.decodeFail += 1;
        sample('decode-failed');
        continue;
      }
      if (recoded.bytes.byteLength >= contents.byteLength) {
        stats.noGain += 1;
        sample(`no-gain ${contents.byteLength}→${recoded.bytes.byteLength}`);
        continue;
      }
      dict.set(PDFName.of('Width'), PDFNumber.of(recoded.width));
      dict.set(PDFName.of('Height'), PDFNumber.of(recoded.height));
      context.assign(ref, PDFRawStream.of(dict, recoded.bytes));
      stats.shrunk += 1;
    } catch {
      // A single odd image must never fail the whole document.
      stats.decodeFail += 1;
    }

    if (index % 10 === 0) {
      options.onProgress?.(0.05 + (index / entries.length) * 0.85, 'Shrinking photos');
    }
  }

  const beforeSize = bytes.byteLength;

  if (stats.shrunk === 0) {
    options.onProgress?.(1, 'Nothing to shrink');
    return {
      bytes,
      fileName: options.fileName ?? 'pageforge-compressed.pdf',
      mimeType: 'application/pdf',
      size: beforeSize,
      pageCount,
      notes: summarize(stats, stats.photos > 0),
      metrics: { mode: 'keep-text', shrunk: 0, photos: stats.photos },
      beforeSize,
      afterSize: beforeSize,
      savedBytes: 0,
      savedPercent: 0,
      stats,
      fellBackToOriginal: true,
    };
  }

  options.onProgress?.(0.94, 'Rebuilding the document');
  const output = await doc.save({ useObjectStreams: true }) as unknown as ByteArray;
  const afterSize = output.byteLength;
  options.onProgress?.(1, 'Compressed');

  const savedBytes = Math.max(0, beforeSize - afterSize);
  const savedRatio = beforeSize > 0 ? savedBytes / beforeSize : 0;
  return {
    bytes: output,
    fileName: options.fileName ?? 'pageforge-compressed.pdf',
    mimeType: 'application/pdf',
    size: afterSize,
    pageCount,
    notes: summarize(stats, savedRatio < 0.01),
    metrics: {
      mode: 'keep-text',
      shrunk: stats.shrunk,
      photos: stats.photos,
      savedBytes,
    },
    beforeSize,
    afterSize,
    savedBytes,
    savedPercent: beforeSize > 0 ? Math.round((savedBytes / beforeSize) * 1000) / 10 : 0,
    stats,
    fellBackToOriginal: afterSize >= beforeSize,
  };
}

/** Browser/image-decoder implementation, kept next to the engine it feeds. */
export async function browserImageRecoder(
  jpeg: ByteArray,
  maxDimension: number,
  quality: number,
): Promise<CondensedImage | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }));
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    // White matte: JPEG has no alpha channel, so transparency must not go black.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) return null;
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}
