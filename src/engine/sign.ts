import { rgb, StandardFonts } from '@cantoo/pdf-lib';
import { loadPdf, requirePages, savePdf } from './pdfdoc';
import { PdfToolError } from './errors';
import type { ByteArray, ProgressReport, ToolOutput } from './types';
import type { RGB } from './markup';

export interface SignaturePlacement {
  pageIndex: number;
  /** Fractions of the page box, origin top-left (natural for the drag UI). */
  xPct: number;
  yPct: number;
  widthPct: number;
  pngBytes: ByteArray;
  label?: string;
}

export interface TextAnnotation {
  pageIndex: number;
  xPct: number;
  yPct: number;
  text: string;
  fontSize: number;
  color?: RGB;
}

export interface SignOptions {
  placements: SignaturePlacement[];
  annotations?: TextAnnotation[];
  password?: string;
  onProgress?: ProgressReport;
  fileName?: string;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * Embeds signature images and typed annotations into the document at the placement
 * the user dragged to. Signature PNGs are embedded as real PDF images.
 */
export async function signPdf(bytes: ByteArray, options: SignOptions): Promise<ToolOutput> {
  const placements = options.placements.filter((placement) => placement.pngBytes.byteLength > 0);
  const annotations = options.annotations ?? [];
  if (placements.length === 0 && annotations.length === 0) {
    throw new PdfToolError('EMPTY_SELECTION', 'Draw a signature or add a note first');
  }

  const doc = await loadPdf(bytes, { password: options.password });
  requirePages(doc);
  const pages = doc.getPages();
  const total = placements.length + annotations.length;
  let done = 0;

  for (const placement of placements) {
    const page = pages[placement.pageIndex];
    if (!page) throw new PdfToolError('INVALID_RANGE', `Page ${placement.pageIndex + 1}`);
    const image = await doc.embedPng(placement.pngBytes);
    const { width, height } = page.getSize();
    const widthPct = Math.min(0.85, Math.max(0.08, placement.widthPct));
    const drawWidth = width * widthPct;
    const drawHeight = drawWidth * (image.height / image.width);
    const x = clamp01(placement.xPct) * width;
    const topOffset = clamp01(placement.yPct) * height;
    const y = Math.max(0, Math.min(height - drawHeight, height - topOffset - drawHeight));

    page.drawImage(image, { x, y, width: drawWidth, height: drawHeight });

    if (placement.label) {
      const font = await doc.embedFont(StandardFonts.Helvetica);
      page.drawText(placement.label.slice(0, 60), {
        x,
        y: Math.max(2, y - 14),
        size: 9,
        font,
        color: rgb(0.35, 0.39, 0.47),
      });
    }

    done += 1;
    options.onProgress?.(done / total, 'Placing signature');
  }

  if (annotations.length > 0) {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const annotation of annotations) {
      const page = pages[annotation.pageIndex];
      if (!page) throw new PdfToolError('INVALID_RANGE', `Page ${annotation.pageIndex + 1}`);
      const { width, height } = page.getSize();
      const color = annotation.color ?? { r: 0.12, g: 0.16, b: 0.24 };
      page.drawText(annotation.text.slice(0, 200), {
        x: clamp01(annotation.xPct) * width,
        y: height - clamp01(annotation.yPct) * height,
        size: Math.min(28, Math.max(6, annotation.fontSize)),
        font,
        color: rgb(color.r, color.g, color.b),
      });
      done += 1;
      options.onProgress?.(done / total, 'Adding note');
    }
  }

  const output = await savePdf(doc);
  options.onProgress?.(1, 'Signed');

  const touched = new Set([
    ...placements.map((placement) => placement.pageIndex),
    ...annotations.map((annotation) => annotation.pageIndex),
  ]);

  return {
    bytes: output,
    fileName: options.fileName ?? 'pageforge-signed.pdf',
    mimeType: 'application/pdf',
    size: output.byteLength,
    pageCount: doc.getPageCount(),
    notes: [
      `${placements.length} signature${placements.length === 1 ? '' : 's'} · ${annotations.length} note${annotations.length === 1 ? '' : 's'}`,
      `Applied to ${touched.size} page${touched.size === 1 ? '' : 's'}`,
    ],
    metrics: {
      signatures: placements.length,
      annotations: annotations.length,
      pages: touched.size,
    },
  };
}
