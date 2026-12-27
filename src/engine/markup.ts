import { degrees, rgb, StandardFonts } from '@cantoo/pdf-lib';
import { loadPdf, requirePages, savePdf } from './pdfdoc';
import { PdfToolError } from './errors';
import type { ByteArray, ProgressReport, ToolOutput } from './types';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export type WatermarkLayout = 'center' | 'tiled';

export interface WatermarkOptions {
  text: string;
  fontSize: number;
  opacity: number;
  rotationDeg: number;
  color: RGB;
  layout: WatermarkLayout;
  pages?: number[];
  password?: string;
  onProgress?: ProgressReport;
  fileName?: string;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export async function addWatermark(bytes: ByteArray, options: WatermarkOptions): Promise<ToolOutput> {
  const text = options.text.trim();
  if (text.length === 0) throw new PdfToolError('EMPTY_SELECTION', 'Enter watermark text');

  const doc = await loadPdf(bytes, { password: options.password });
  requirePages(doc);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  const targets = options.pages?.length ? options.pages : pages.map((_, index) => index);
  const opacity = clamp(options.opacity, 0.05, 1);
  const fontSize = clamp(options.fontSize, 6, 120);
  const label = text.slice(0, 80);

  for (let i = 0; i < targets.length; i += 1) {
    const index = targets[i];
    if (index === undefined) continue;
    const page = pages[index];
    if (!page) continue;
    const { width, height } = page.getSize();
    const textWidth = font.widthOfTextAtSize(label, fontSize);

    if (options.layout === 'tiled') {
      const stepX = Math.max(textWidth + 48, 180);
      const stepY = Math.max(fontSize * 4.5, 120);
      for (let y = -stepY; y < height + stepY; y += stepY) {
        for (let x = -stepX; x < width + stepX; x += stepX) {
          page.drawText(label, {
            x,
            y,
            size: fontSize,
            font,
            color: rgb(options.color.r, options.color.g, options.color.b),
            opacity,
            rotate: degrees(clamp(options.rotationDeg, -90, 90)),
          });
        }
      }
    } else {
      page.drawText(label, {
        x: (width - textWidth) / 2,
        y: height / 2 - fontSize / 3,
        size: fontSize,
        font,
        color: rgb(options.color.r, options.color.g, options.color.b),
        opacity,
        rotate: degrees(clamp(options.rotationDeg, -90, 90)),
      });
    }

    options.onProgress?.((i + 1) / (targets.length + 1), `Marking page ${index + 1}`);
  }

  const output = await savePdf(doc);
  options.onProgress?.(1, 'Watermark applied');

  return {
    bytes: output,
    fileName: options.fileName ?? 'pageforge-watermarked.pdf',
    mimeType: 'application/pdf',
    size: output.byteLength,
    pageCount: doc.getPageCount(),
    notes: [
      `"${label}" on ${targets.length} page${targets.length === 1 ? '' : 's'}`,
      options.layout === 'tiled' ? 'Tiled layout' : 'Single centred stamp',
    ],
    metrics: {
      pages: targets.length,
      opacity,
      fontSize,
      layout: options.layout,
    },
  };
}

export type PageNumberFormat = 'n' | 'n-of-total' | 'page-n' | 'page-n-of-total';
export type PageNumberPosition =
  | 'bottom-center'
  | 'bottom-right'
  | 'bottom-left'
  | 'top-center'
  | 'top-right'
  | 'top-left';

export interface PageNumberOptions {
  format: PageNumberFormat;
  startAt: number;
  fontSize: number;
  marginPt: number;
  position: PageNumberPosition;
  skipFirst?: boolean;
  pages?: number[];
  color?: RGB;
  password?: string;
  onProgress?: ProgressReport;
  fileName?: string;
}

function labelFor(format: PageNumberFormat, pageNumber: number, total: number): string {
  switch (format) {
    case 'n':
      return `${pageNumber}`;
    case 'n-of-total':
      return `${pageNumber} / ${total}`;
    case 'page-n':
      return `Page ${pageNumber}`;
    case 'page-n-of-total':
      return `Page ${pageNumber} of ${total}`;
    default:
      return `${pageNumber}`;
  }
}

export async function addPageNumbers(bytes: ByteArray, options: PageNumberOptions): Promise<ToolOutput> {
  const doc = await loadPdf(bytes, { password: options.password });
  requirePages(doc);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const total = pages.length;
  const color = options.color ?? { r: 0.28, g: 0.32, b: 0.4 };
  const fontSize = clamp(options.fontSize, 6, 32);
  const margin = clamp(options.marginPt, 8, 96);

  const explicit = options.pages?.length ? new Set(options.pages) : null;
  let written = 0;

  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index];
    if (!page) continue;
    if (explicit && !explicit.has(index)) continue;
    if (options.skipFirst && index === 0) continue;

    const number = options.startAt + written;
    const label = labelFor(options.format, number, total);
    const { width, height } = page.getSize();
    const textWidth = font.widthOfTextAtSize(label, fontSize);
    const isTop = options.position.startsWith('top');
    const y = isTop ? height - margin - fontSize : margin;
    let x = (width - textWidth) / 2;
    if (options.position.endsWith('right')) x = width - margin - textWidth;
    if (options.position.endsWith('left')) x = margin;

    page.drawText(label, {
      x,
      y,
      size: fontSize,
      font,
      color: rgb(color.r, color.g, color.b),
      opacity: 0.9,
    });

    written += 1;
    options.onProgress?.(written / (explicit ? explicit.size : total), `Numbering page ${index + 1}`);
  }

  const output = await savePdf(doc);
  options.onProgress?.(1, 'Page numbers applied');

  return {
    bytes: output,
    fileName: options.fileName ?? 'pageforge-numbered.pdf',
    mimeType: 'application/pdf',
    size: output.byteLength,
    pageCount: total,
    notes: [
      `${written} page${written === 1 ? '' : 's'} numbered`,
      `Format “${labelFor(options.format, options.startAt === 0 ? 0 : options.startAt, total)}”`,
    ],
    metrics: { pagesNumbered: written, startAt: options.startAt, fontSize, position: options.position },
  };
}
