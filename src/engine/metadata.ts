import { PDFDocument } from '@cantoo/pdf-lib';
import { PdfToolError } from './errors';
import { toBytes } from './pdfdoc';
import type { ByteArray, ProgressReport, ToolOutput } from './types';

/** Reads and rewrites the document information dictionary (no re-render, no reflow). */

export interface PdfMetadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  creationDate?: string;
}

export const EMPTY_METADATA: PdfMetadata = {
  title: '',
  author: '',
  subject: '',
  keywords: '',
  creator: '',
  producer: '',
};

export interface MetadataOptions {
  password?: string;
  onProgress?: ProgressReport;
}

function safeRead(read: () => string | undefined): string {
  try {
    return read() ?? '';
  } catch {
    return '';
  }
}

export async function readMetadata(bytes: ByteArray, options: MetadataOptions = {}): Promise<PdfMetadata> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(toBytes(bytes), { password: options.password, updateMetadata: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/password/i.test(message)) throw new PdfToolError('PASSWORD_REQUIRED');
    throw new PdfToolError('CORRUPTED');
  }
  return {
    title: safeRead(() => doc.getTitle()),
    author: safeRead(() => doc.getAuthor()),
    subject: safeRead(() => doc.getSubject()),
    keywords: safeRead(() => doc.getKeywords()),
    creator: safeRead(() => doc.getCreator()),
    producer: safeRead(() => doc.getProducer()),
    creationDate: safeRead(() => doc.getCreationDate()?.toISOString()),
  };
}

export interface WriteMetadataOptions extends MetadataOptions {
  fileName?: string;
}

/** Only the fields the caller actually changed are written; empty strings clear a field. */
export async function writeMetadata(
  bytes: ByteArray,
  changes: Partial<PdfMetadata>,
  options: WriteMetadataOptions = {},
): Promise<ToolOutput> {
  options.onProgress?.(0.1, 'Reading metadata');
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(toBytes(bytes), { password: options.password, updateMetadata: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/password/i.test(message)) throw new PdfToolError('PASSWORD_REQUIRED');
    throw new PdfToolError('CORRUPTED');
  }

  const before = await readMetadata(bytes, { password: options.password });
  const applied: string[] = [];
  const assign = (key: keyof PdfMetadata, write: (value: string) => void) => {
    if (!(key in changes)) return;
    const value = (changes[key] ?? '').toString();
    write(value);
    applied.push(key);
  };

  assign('title', (value) => doc.setTitle(value));
  assign('author', (value) => doc.setAuthor(value));
  assign('subject', (value) => doc.setSubject(value));
  assign('keywords', (value) => doc.setKeywords(value.split(/[,;]\s*|\s+/).filter(Boolean)));
  assign('creator', (value) => doc.setCreator(value));
  assign('producer', (value) => doc.setProducer(value));

  if (applied.length === 0) throw new PdfToolError('EMPTY_SELECTION', 'no metadata field was changed');

  options.onProgress?.(0.6, 'Writing the new document info');
  const output = await doc.save({ useObjectStreams: false }) as unknown as ByteArray;
  options.onProgress?.(1, 'Metadata updated');

  const pageCount = doc.getPageCount();
  return {
    bytes: output,
    fileName: options.fileName ?? 'pageforge-metadata.pdf',
    mimeType: 'application/pdf',
    size: output.byteLength,
    pageCount,
    notes: [
      `${applied.length} field${applied.length === 1 ? '' : 's'} updated`,
      changes.title !== undefined && changes.title !== before.title ? `Title: “${changes.title || 'cleared'}”` : 'Page content untouched',
    ],
    metrics: { fields: applied.join(','), pageCount },
  };
}
