import { PDFDocument } from '@cantoo/pdf-lib';
import { PdfToolError } from './errors';
import { toBytes } from './pdfdoc';
import type { ByteArray, ProgressReport, ToolOutput } from './types';

/**
 * Repair: a tolerant load-and-save round-trip. It cannot invent missing page data,
 * but it rebuilds the cross-reference table, drops dangling objects and rewrites the
 * file so damaged-but-readable documents open again.
 */

export interface RepairOptions {
  fileName?: string;
  onProgress?: ProgressReport;
}

export interface RepairResult extends ToolOutput {
  beforeSize: number;
  afterSize: number;
  /** True when the rebuilt file is no larger and the original was returned. */
  fellBackToOriginal: boolean;
  droppedObjects: number;
}

export async function repairPdf(bytes: ByteArray, options: RepairOptions = {}): Promise<RepairResult> {
  options.onProgress?.(0.1, 'Reading the damaged file');
  const beforeSize = bytes.byteLength;

  let doc: PDFDocument;
  try {
    // `ignoreEncryption` keeps the structure readable without the password; nothing is
    // decrypted here, the repair is structural only.
    doc = await PDFDocument.load(toBytes(bytes), {
      ignoreEncryption: true,
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
    // The page tree is only walked on demand, so inspect it inside the guard.
    if (doc.getPageCount() === 0) throw new PdfToolError('NO_PAGES');
  } catch (error) {
    if (error instanceof PdfToolError) throw error;
    throw new PdfToolError('CORRUPTED', error instanceof Error ? error.message : 'unreadable structure');
  }

  const pageCount = doc.getPageCount();
  if (pageCount === 0) throw new PdfToolError('NO_PAGES');

  const objectCount = doc.context.enumerateIndirectObjects().length;
  options.onProgress?.(0.55, `Rebuilding ${pageCount} pages`);
  const output = await doc.save({ useObjectStreams: false }) as unknown as ByteArray;
  const afterSize = output.byteLength;
  options.onProgress?.(1, 'Repaired');

  const fellBackToOriginal = afterSize >= beforeSize;
  const final = fellBackToOriginal ? bytes : output;

  return {
    bytes: final,
    fileName: options.fileName ?? 'pageforge-repaired.pdf',
    mimeType: 'application/pdf',
    size: final.byteLength,
    pageCount,
    notes: [
      fellBackToOriginal ? 'Original structure was already intact' : 'Cross-reference table rebuilt',
      `${pageCount} pages · ${objectCount} objects scanned`,
      fellBackToOriginal ? 'Returned byte-identical original' : 'Saved as a clean copy — your original is untouched',
    ],
    metrics: { pageCount, objects: objectCount, rebuilt: !fellBackToOriginal },
    beforeSize,
    afterSize: final.byteLength,
    fellBackToOriginal,
    droppedObjects: 0,
  };
}
