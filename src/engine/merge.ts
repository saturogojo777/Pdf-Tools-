import { degrees, PDFDocument } from '@cantoo/pdf-lib';
import { loadPdf, requirePages, savePdf } from './pdfdoc';
import { PdfToolError } from './errors';
import type { ByteArray, ProgressReport, ToolOutput } from './types';

export interface MergeSource {
  name: string;
  bytes: ByteArray;
  password?: string;
}

export interface MergeOptions {
  onProgress?: ProgressReport;
  fileName?: string;
  /** Written into the output metadata so the origin is explicit. */
  title?: string;
}

/**
 * Concatenates PDFs in the given order. Each source is parsed independently, so a
 * broken or encrypted file fails loudly instead of silently producing a partial merge.
 */
export async function mergePdfs(sources: MergeSource[], options: MergeOptions = {}): Promise<ToolOutput> {
  if (sources.length < 1) {
    throw new PdfToolError('EMPTY_SELECTION', 'Add at least one PDF to merge');
  }

  const out = await PDFDocument.create();
  out.setProducer('PageForge (offline)');
  out.setCreator('PageForge');
  if (options.title) out.setTitle(options.title);

  let totalPages = 0;
  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index];
    if (!source) continue;
    options.onProgress?.(index / (sources.length + 1), `Reading ${source.name}`);
    const doc = await loadPdf(source.bytes, { password: source.password });
    requirePages(doc);
    const copied = await out.copyPages(doc, doc.getPageIndices());
    for (const page of copied) {
      out.addPage(page);
      totalPages += 1;
    }
    options.onProgress?.((index + 1) / (sources.length + 1), `Added ${source.name}`);
  }

  if (totalPages === 0) throw new PdfToolError('NO_PAGES');
  options.onProgress?.(0.94, 'Writing merged PDF');
  const bytes = await savePdf(out);
  options.onProgress?.(1, 'Merged');

  return {
    bytes,
    fileName: options.fileName ?? 'pageforge-merged.pdf',
    mimeType: 'application/pdf',
    size: bytes.byteLength,
    pageCount: totalPages,
    notes: [`${sources.length} files merged`, `${totalPages} pages in order`],
    metrics: {
      sources: sources.length,
      pageCount: totalPages,
    },
  };
}

/** Adds one rotation step (clockwise, in degrees) to every page of a document. */
export async function rotateAllPages(bytes: ByteArray, angle: 90 | 180 | 270, password?: string): Promise<ToolOutput> {
  const doc = await loadPdf(bytes, { password });
  requirePages(doc);
  for (const page of doc.getPages()) {
    const current = page.getRotation().angle;
    page.setRotation(degrees((current + angle) % 360));
  }
  const out = await savePdf(doc);
  return {
    bytes: out,
    fileName: 'pageforge-rotated.pdf',
    mimeType: 'application/pdf',
    size: out.byteLength,
    pageCount: doc.getPageCount(),
    notes: [`Rotated every page by ${angle}°`],
    metrics: { angle, pageCount: doc.getPageCount() },
  };
}
