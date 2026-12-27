import { PDFDocument } from '@cantoo/pdf-lib';
import { PdfToolError } from './errors';
import { savePdf } from './pdfdoc';
import type { ImageFile, ProgressReport, RasterPage, ToolOutput } from './types';

export type PagePreset = 'auto' | 'a4' | 'letter';
export type Orientation = 'auto' | 'portrait' | 'landscape';
export type FitMode = 'fit' | 'fill';

export interface ImagesToPdfOptions {
  pagePreset: PagePreset;
  orientation: Orientation;
  /** Margin in PDF points (72 pt = 1 inch). */
  marginPt: number;
  fit: FitMode;
  onProgress?: ProgressReport;
  fileName?: string;
  /** WebP (and any format pdf-lib can't embed directly) is transcoded with a canvas. */
  decodeFallback?: (image: ImageFile) => Promise<RasterPage>;
}

export const PAGE_SIZES = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
} as const;

const MAX_AUTO_SIDE = 842;

export type ImageKind = 'jpeg' | 'png' | 'webp' | 'unknown';

export function sniffImageKind(bytes: Uint8Array): ImageKind {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  return 'unknown';
}

export function imageExtensionKind(fileName: string): ImageKind {
  const lower = fileName.toLowerCase();
  if (/\.jpe?g$/.test(lower)) return 'jpeg';
  if (/\.png$/.test(lower)) return 'png';
  if (/\.webp$/.test(lower)) return 'webp';
  return 'unknown';
}

interface ResolvedImage {
  bytes: Uint8Array;
  kind: 'jpeg' | 'png';
  width: number;
  height: number;
}

async function resolveImage(image: ImageFile, options: ImagesToPdfOptions): Promise<ResolvedImage> {
  const sniffed = sniffImageKind(image.bytes);
  const kind = sniffed !== 'unknown' ? sniffed : imageExtensionKind(image.name || image.mimeType);

  if (kind === 'jpeg' || kind === 'png') {
    return {
      bytes: image.bytes,
      kind,
      width: image.width ?? 0,
      height: image.height ?? 0,
    };
  }

  if (kind === 'webp') {
    if (!options.decodeFallback) {
      throw new PdfToolError('UNSUPPORTED_IMAGE', 'WebP needs on-device decoding');
    }
    const decoded = await options.decodeFallback(image);
    return {
      bytes: decoded.data,
      kind: decoded.mimeType === 'image/png' ? 'png' : 'jpeg',
      width: decoded.width,
      height: decoded.height,
    };
  }

  throw new PdfToolError('INVALID_IMAGE', image.name);
}

function autoPageSize(width: number, height: number, marginPt: number): { width: number; height: number } {
  if (width <= 0 || height <= 0) {
    return { width: PAGE_SIZES.a4.width, height: PAGE_SIZES.a4.height };
  }
  const longest = Math.max(width, height);
  const factor = longest > MAX_AUTO_SIDE ? MAX_AUTO_SIDE / longest : 1;
  return {
    width: Math.max(72, width * factor + marginPt * 2),
    height: Math.max(72, height * factor + marginPt * 2),
  };
}

/**
 * Builds a PDF from images, one page per image, honouring page-size, orientation,
 * margin and fit presets. JPEG/PNG are embedded losslessly from the source bytes.
 */
export async function imagesToPdf(images: ImageFile[], options: ImagesToPdfOptions): Promise<ToolOutput> {
  if (images.length === 0) throw new PdfToolError('EMPTY_SELECTION', 'Add at least one image');

  const doc = await PDFDocument.create();
  doc.setProducer('PageForge (offline)');
  doc.setCreator('PageForge');
  const margin = Math.max(0, options.marginPt);

  for (let index = 0; index < images.length; index += 1) {
    const image = images[index];
    if (!image) continue;
    const resolved = await resolveImage(image, options);

    let pageWidth: number;
    let pageHeight: number;

    if (options.pagePreset === 'auto') {
      const size = autoPageSize(resolved.width, resolved.height, margin);
      pageWidth = size.width;
      pageHeight = size.height;
    } else {
      const base = PAGE_SIZES[options.pagePreset];
      const wantsLandscape =
        options.orientation === 'landscape' ||
        (options.orientation === 'auto' && resolved.width > resolved.height);
      pageWidth = wantsLandscape ? base.height : base.width;
      pageHeight = wantsLandscape ? base.width : base.height;
    }

    const embedded = resolved.kind === 'png' ? await doc.embedPng(resolved.bytes) : await doc.embedJpg(resolved.bytes);
    const page = doc.addPage([pageWidth, pageHeight]);

    const availableWidth = Math.max(1, pageWidth - margin * 2);
    const availableHeight = Math.max(1, pageHeight - margin * 2);
    const aspect = embedded.width / embedded.height;

    let drawWidth = availableWidth;
    let drawHeight = drawWidth / aspect;

    if (options.fit === 'fit') {
      if (drawHeight > availableHeight) {
        drawHeight = availableHeight;
        drawWidth = drawHeight * aspect;
      }
    } else {
      drawHeight = availableHeight;
      drawWidth = availableWidth;
    }

    page.drawImage(embedded, {
      x: (pageWidth - drawWidth) / 2,
      y: (pageHeight - drawHeight) / 2,
      width: drawWidth,
      height: drawHeight,
    });

    options.onProgress?.((index + 1) / (images.length + 1), `Adding image ${index + 1} of ${images.length}`);
  }

  const bytes = await savePdf(doc);
  options.onProgress?.(1, 'PDF ready');

  return {
    bytes,
    fileName: options.fileName ?? 'pageforge-images.pdf',
    mimeType: 'application/pdf',
    size: bytes.byteLength,
    pageCount: images.length,
    notes: [
      `${images.length} image${images.length === 1 ? '' : 's'} → ${images.length} page${images.length === 1 ? '' : 's'}`,
      options.pagePreset === 'auto' ? 'Page size matched to each image' : `Page size ${options.pagePreset.toUpperCase()}`,
      options.marginPt > 0 ? `${options.marginPt}pt margins` : 'No margins',
    ],
    metrics: {
      images: images.length,
      pagePreset: options.pagePreset,
      orientation: options.orientation,
      marginPt: options.marginPt,
      fit: options.fit,
    },
  };
}

/** Reads intrinsic pixel dimensions in the browser (used for presets + previews). */
export async function probeImageSize(bytes: Uint8Array): Promise<{ width: number; height: number }> {
  const blob = new Blob([new Uint8Array(bytes)]);
  const bitmap = await createImageBitmap(blob);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

/** Canvas-based decode for WebP/HEIC-style inputs, returns a PNG raster. */
export async function decodeImageToPng(image: ImageFile): Promise<RasterPage> {
  const blob = new Blob([new Uint8Array(image.bytes)], { type: image.mimeType || 'image/webp' });
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  if (!context) throw new PdfToolError('INVALID_IMAGE', 'Canvas unavailable');
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.split(',')[1] ?? '';
  const binary = atob(base64);
  const data = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) data[i] = binary.charCodeAt(i);
  return { data, mimeType: 'image/png', width: canvas.width, height: canvas.height };
}
