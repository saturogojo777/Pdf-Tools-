import { loadPdf, requirePages, assertReadablePdf } from './pdfdoc';
import { PdfToolError } from './errors';
import type { BinaryFile, ByteArray, PageRasterizer, ProgressReport } from './types';

export type ExportFormat = 'png' | 'jpeg';

export interface PdfToImagesOptions {
  format: ExportFormat;
  /** Render scale (1 = 72dpi, 2 = 144dpi). */
  scale: number;
  quality?: number;
  baseName?: string;
  onProgress?: ProgressReport;
}

export function exportFileName(baseName: string, pageIndex: number, format: ExportFormat): string {
  const clean = baseName
    .replace(/\.[^./\\]+$/, '')
    .replace(/^[.\s/\\]+/, '')
    .replace(/[^\w-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  const safeBase = clean.length > 0 ? clean : 'page';
  return `${safeBase}-p${String(pageIndex + 1).padStart(2, '0')}.${format === 'png' ? 'png' : 'jpg'}`;
}

/**
 * Renders selected pages to PNG/JPG files. Rasterization is injected so the same
 * naming/selection logic is verified in Node against real PDF fixtures.
 */
export async function pdfToImages(
  bytes: ByteArray,
  pageIndices: number[],
  options: PdfToImagesOptions,
  rasterize: PageRasterizer,
): Promise<BinaryFile[]> {
  assertReadablePdf(bytes);
  const doc = await loadPdf(bytes);
  requirePages(doc);
  const pageCount = doc.getPageCount();

  if (pageIndices.length === 0) throw new PdfToolError('EMPTY_SELECTION');
  for (const index of pageIndices) {
    if (!Number.isInteger(index) || index < 0 || index >= pageCount) {
      throw new PdfToolError('INVALID_RANGE', `Document has ${pageCount} pages`);
    }
  }

  const base = options.baseName ?? 'pageforge';
  const files: BinaryFile[] = [];

  for (let position = 0; position < pageIndices.length; position += 1) {
    const pageIndex = pageIndices[position];
    if (pageIndex === undefined) continue;
    const raster = await rasterize(bytes, pageIndex, {
      scale: options.scale,
      format: options.format,
      quality: options.quality ?? 0.85,
      background: '#ffffff',
    });
    files.push({
      name: exportFileName(base, pageIndex, options.format),
      bytes: raster.data,
      mimeType: raster.mimeType,
    });
    options.onProgress?.((position + 1) / pageIndices.length, `Page ${position + 1} of ${pageIndices.length}`);
  }

  return files;
}
