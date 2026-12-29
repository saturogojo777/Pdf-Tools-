import { PDFDocument } from '@cantoo/pdf-lib';
import { loadPdf, requirePages, savePdf } from './pdfdoc';
import type { ByteArray, PageRasterizer, ProgressReport, ToolOutput } from './types';

export type CompressionLevel = 'smart' | 'balanced' | 'maximum';

export interface CompressionPreset {
  id: CompressionLevel;
  label: string;
  description: string;
  /** Render scale relative to PDF points (1 pt = 1 px at scale 1). */
  scale: number;
  /** JPEG quality for the rasterized page. */
  quality: number;
  dpi: number;
}

export const COMPRESSION_PRESETS: Record<CompressionLevel, CompressionPreset> = {
  smart: {
    id: 'smart',
    label: 'Smart',
    description: 'Keeps text sharp. Best for reading and sharing.',
    scale: 1.6,
    quality: 0.76,
    dpi: 115,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Half the size, still comfortable on a phone.',
    scale: 1.2,
    quality: 0.6,
    dpi: 86,
  },
  maximum: {
    id: 'maximum',
    label: 'Max',
    description: 'Smallest file. Great for email and forms.',
    scale: 0.9,
    quality: 0.45,
    dpi: 65,
  },
};

export const COMPRESSION_LEVELS: CompressionLevel[] = ['smart', 'balanced', 'maximum'];

/** Keeps a page render inside a sane pixel budget for low-memory phones. */
const MAX_PIXELS_PER_SIDE = 2600;

export interface CompressOptions {
  onProgress?: ProgressReport;
  fileName?: string;
  rasterize: PageRasterizer;
  password?: string;
  /** Renders every page in grayscale (smaller + printer friendly). */
  grayscale?: boolean;
}

export interface CompressResult extends ToolOutput {
  beforeSize: number;
  afterSize: number;
  savedBytes: number;
  savedPercent: number;
  fellBackToOriginal: boolean;
}

/**
 * Real recompression: every page is rendered with pdf.js and re-encoded as a JPEG at
 * the selected quality, then rebuilt into a fresh PDF. Sizes come from the actual
 * output bytes — and if the raster result would be larger, the original is kept.
 */
export async function compressPdf(
  bytes: ByteArray,
  level: CompressionLevel,
  options: CompressOptions,
): Promise<CompressResult> {
  const preset = COMPRESSION_PRESETS[level];
  const source = await loadPdf(bytes, { password: options.password });
  requirePages(source);
  const sourcePages = source.getPages();
  const beforeSize = bytes.byteLength;

  const out = await PDFDocument.create();
  out.setProducer('PageForge (offline)');
  out.setCreator('PageForge');
  out.setTitle(source.getTitle() ?? '');

  options.onProgress?.(0.02, 'Preparing pages');

  for (let index = 0; index < sourcePages.length; index += 1) {
    const page = sourcePages[index];
    if (!page) continue;
    const { width, height } = page.getSize();
    const rotation = ((page.getRotation().angle % 360) + 360) % 360;
    const isQuarterTurn = rotation === 90 || rotation === 270;
    const pageWidth = isQuarterTurn ? height : width;
    const pageHeight = isQuarterTurn ? width : height;

    const scale = Math.min(preset.scale, MAX_PIXELS_PER_SIDE / Math.max(pageWidth, pageHeight));

    const raster = await options.rasterize(bytes, index, {
      scale,
      format: 'jpeg',
      quality: preset.quality,
      background: '#ffffff',
      grayscale: options.grayscale,
    });

    const image = raster.mimeType === 'image/png' ? await out.embedPng(raster.data) : await out.embedJpg(raster.data);
    const target = out.addPage([pageWidth, pageHeight]);
    target.drawImage(image, { x: 0, y: 0, width: pageWidth, height: pageHeight });

    options.onProgress?.(
      0.02 + ((index + 1) / sourcePages.length) * 0.88,
      `Rendering page ${index + 1} of ${sourcePages.length}`,
    );
  }

  options.onProgress?.(0.94, 'Writing PDF');
  const candidate = await savePdf(out);
  const fellBackToOriginal = candidate.byteLength >= beforeSize;
  const finalBytes = fellBackToOriginal ? bytes : candidate;
  const afterSize = finalBytes.byteLength;
  const savedBytes = beforeSize - afterSize;
  const savedPercent = beforeSize === 0 ? 0 : Math.max(0, (savedBytes / beforeSize) * 100);

  options.onProgress?.(1, fellBackToOriginal ? 'Already optimized' : 'Compressed');

  const notes: string[] = [
    `Rendered at ${preset.dpi} DPI · JPEG q${Math.round(preset.quality * 100)}`,
    `All ${sourcePages.length} pages kept`,
  ];
  if (fellBackToOriginal) {
    notes.push('Original was already smaller, so it was kept unchanged');
  }

  return {
    bytes: finalBytes,
    fileName: options.fileName ?? `pageforge-compressed-${level}.pdf`,
    mimeType: 'application/pdf',
    size: afterSize,
    pageCount: sourcePages.length,
    notes,
    metrics: {
      level,
      beforeSize,
      afterSize,
      savedBytes,
      savedPercent: Math.round(savedPercent * 10) / 10,
      fellBackToOriginal,
    },
    beforeSize,
    afterSize,
    savedBytes,
    savedPercent,
    fellBackToOriginal,
  };
}
