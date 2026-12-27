import { PDFDocument } from '@cantoo/pdf-lib';
import { loadPdf, requirePages, savePdf } from './pdfdoc';
import { PdfToolError } from './errors';
import type { ByteArray, ProgressReport, ToolOutput } from './types';

/** Parses "1-3, 5, 8-9" into zero-based page indices, de-duplicated and sorted. */
export function parsePageRanges(input: string, pageCount: number): number[] {
  const cleaned = input.trim();
  if (cleaned.length === 0) throw new PdfToolError('EMPTY_SELECTION');
  const picked = new Set<number>();

  for (const chunk of cleaned.split(',')) {
    const token = chunk.trim();
    if (token.length === 0) continue;

    const range = token.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) {
        throw new PdfToolError('INVALID_RANGE', token);
      }
      if (start < 1 || end > pageCount) {
        throw new PdfToolError('INVALID_RANGE', `Document has ${pageCount} pages`);
      }
      for (let page = start; page <= end; page += 1) picked.add(page - 1);
      continue;
    }

    const single = token.match(/^(\d+)$/);
    if (single) {
      const page = Number(single[1]);
      if (!Number.isInteger(page) || page < 1 || page > pageCount) {
        throw new PdfToolError('INVALID_RANGE', `Document has ${pageCount} pages`);
      }
      picked.add(page - 1);
      continue;
    }

    throw new PdfToolError('INVALID_RANGE', token);
  }

  if (picked.size === 0) throw new PdfToolError('EMPTY_SELECTION');
  return [...picked].sort((a, b) => a - b);
}

/** Compacts page indices back into "1-3, 5" (1-based, human readable). */
export function formatPageRanges(indices: number[]): string {
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start: number | null = null;
  let previous: number | null = null;

  for (const index of sorted) {
    if (start === null || previous === null) {
      start = index;
      previous = index;
      continue;
    }
    if (index === previous + 1) {
      previous = index;
      continue;
    }
    parts.push(start === previous ? `${start + 1}` : `${start + 1}-${previous + 1}`);
    start = index;
    previous = index;
  }
  if (start !== null && previous !== null) {
    parts.push(start === previous ? `${start + 1}` : `${start + 1}-${previous + 1}`);
  }
  return parts.join(', ');
}

export interface ExtractOptions {
  onProgress?: ProgressReport;
  fileName?: string;
}

function assertIndices(indices: number[], pageCount: number): void {
  if (indices.length === 0) throw new PdfToolError('EMPTY_SELECTION');
  for (const index of indices) {
    if (!Number.isInteger(index) || index < 0 || index >= pageCount) {
      throw new PdfToolError('INVALID_RANGE', `Page ${index + 1} is outside this document`);
    }
  }
}

/** Extracts the selected pages of one document into a single new PDF, in order. */
export async function extractPages(
  bytes: ByteArray,
  pageIndices: number[],
  options: ExtractOptions & { password?: string } = {},
): Promise<ToolOutput> {
  const source = await loadPdf(bytes, { password: options.password });
  requirePages(source);
  const ordered = [...new Set(pageIndices)].sort((a, b) => a - b);
  assertIndices(ordered, source.getPageCount());

  const out = await PDFDocument.create();
  out.setProducer('PageForge (offline)');
  out.setCreator('PageForge');

  const copied = await out.copyPages(source, ordered);
  copied.forEach((page, position) => {
    out.addPage(page);
    options.onProgress?.((position + 1) / (ordered.length + 1), 'Copying pages');
  });

  const output = await savePdf(out);
  options.onProgress?.(1, 'Done');

  return {
    bytes: output,
    fileName: options.fileName ?? 'pageforge-extract.pdf',
    mimeType: 'application/pdf',
    size: output.byteLength,
    pageCount: copied.length,
    notes: [`Extracted pages ${formatPageRanges(ordered)}`],
    metrics: { extracted: copied.length, sourcePages: source.getPageCount() },
  };
}

/** Splits each selected page into its own single-page PDF. */
export async function splitToSinglePages(
  bytes: ByteArray,
  pageIndices: number[],
  options: { password?: string; onProgress?: ProgressReport } = {},
): Promise<ToolOutput[]> {
  const source = await loadPdf(bytes, { password: options.password });
  requirePages(source);
  assertIndices(pageIndices, source.getPageCount());

  const results: ToolOutput[] = [];
  for (let position = 0; position < pageIndices.length; position += 1) {
    const pageIndex = pageIndices[position];
    if (pageIndex === undefined) continue;
    const single = await extractPages(bytes, [pageIndex], { password: options.password });
    results.push({
      ...single,
      fileName: `page-${String(pageIndex + 1).padStart(2, '0')}.pdf`,
    });
    options.onProgress?.((position + 1) / pageIndices.length, `Page ${position + 1} of ${pageIndices.length}`);
  }
  return results;
}

/** Splits a document into consecutive chunks of `pagesPerFile` pages. */
export async function splitIntoChunks(
  bytes: ByteArray,
  pagesPerFile: number,
  options: { password?: string; onProgress?: ProgressReport } = {},
): Promise<ToolOutput[]> {
  if (!Number.isInteger(pagesPerFile) || pagesPerFile < 1) {
    throw new PdfToolError('INVALID_RANGE', 'Pages per file must be 1 or more');
  }
  const source = await loadPdf(bytes, { password: options.password });
  requirePages(source);
  const total = source.getPageCount();
  const chunkCount = Math.ceil(total / pagesPerFile);
  const results: ToolOutput[] = [];

  for (let chunk = 0; chunk < chunkCount; chunk += 1) {
    const start = chunk * pagesPerFile;
    const end = Math.min(start + pagesPerFile, total);
    const indices = Array.from({ length: end - start }, (_, offset) => start + offset);
    const output = await extractPages(bytes, indices, {
      password: options.password,
      fileName: `part-${String(chunk + 1).padStart(2, '0')}.pdf`,
    });
    results.push(output);
    options.onProgress?.((chunk + 1) / chunkCount, `Part ${chunk + 1} of ${chunkCount}`);
  }

  return results;
}
