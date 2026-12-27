import { PDFDocument } from '@cantoo/pdf-lib';
import { PdfToolError } from './errors';
import type { ByteArray, PdfSummary } from './types';

/** Hard ceiling so a stray gigabyte file cannot exhaust phone memory. */
export const MAX_PDF_BYTES = 200 * 1024 * 1024;

const HEADER = '%PDF-';

export function byteLength(bytes: ByteArray | ArrayBuffer): number {
  return bytes instanceof Uint8Array ? bytes.byteLength : bytes.byteLength;
}

/** Cheap structural gate before any parser sees the bytes. */
export function assertReadablePdf(bytes: ByteArray, sizeLimit = MAX_PDF_BYTES): void {
  if (!(bytes instanceof Uint8Array)) {
    throw new PdfToolError('NOT_A_PDF', 'Expected raw bytes');
  }
  if (bytes.byteLength === 0) {
    throw new PdfToolError('EMPTY_FILE');
  }
  if (bytes.byteLength > sizeLimit) {
    throw new PdfToolError('TOO_LARGE');
  }
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.byteLength, 1024)));
  if (!head.includes(HEADER)) {
    throw new PdfToolError('NOT_A_PDF');
  }
}

export function hasEncryptDictionary(bytes: ByteArray): boolean {
  const tailStart = Math.max(0, bytes.byteLength - 4096);
  const tail = new TextDecoder('latin1').decode(bytes.subarray(tailStart));
  return /\/Encrypt\s+\d+\s+\d+\s+R/.test(tail) || /\/Encrypt\s*<</.test(tail);
}

export function toBytes(data: ArrayBuffer | Uint8Array): ByteArray {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

/**
 * Loads a PDF with password support and translates library errors into the app's
 * error vocabulary (encrypted / wrong password / corrupted).
 */
export async function loadPdf(bytes: ByteArray, options: { password?: string } = {}): Promise<PDFDocument> {
  assertReadablePdf(bytes);
  try {
    const doc = await PDFDocument.load(bytes, {
      password: options.password,
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
    // A lenient parser can "repair" garbage into a page-less shell. Treat that as
    // damage instead of handing the user an empty document downstream.
    if (doc.getPageCount() === 0) {
      throw new PdfToolError('CORRUPTED', 'Document contains no readable pages');
    }
    return doc;
  } catch (error) {
    if (error instanceof PdfToolError) throw error;
    throw translateLoadError(error, Boolean(options.password));
  }
}

function translateLoadError(error: unknown, hadPassword: boolean): PdfToolError {
  const raw = error instanceof Error ? error.message : String(error);
  if (/en(m|c)rypted/i.test(raw)) {
    if (/password (is )?(incorrect|invalid)|incorrect password|invalid password/i.test(raw)) {
      return new PdfToolError('WRONG_PASSWORD', raw);
    }
    return hadPassword ? new PdfToolError('WRONG_PASSWORD', raw) : new PdfToolError('PASSWORD_REQUIRED', raw);
  }
  if (/password/i.test(raw)) {
    return new PdfToolError(hadPassword ? 'WRONG_PASSWORD' : 'PASSWORD_REQUIRED', raw);
  }
  if (
    error instanceof TypeError ||
    /cannot be loaded|failed to parse|invalid|eof|xref|trailer|object|traverse|Expected instance|not a function/i.test(raw)
  ) {
    return new PdfToolError('CORRUPTED', raw);
  }
  return new PdfToolError('INTERNAL', raw);
}

/** Serializes with object streams (smaller output) and a deterministic timestamp. */
export async function savePdf(doc: PDFDocument, options: { objectStreams?: boolean } = {}): Promise<ByteArray> {
  const bytes = await doc.save({
    useObjectStreams: options.objectStreams ?? true,
    addDefaultPage: false,
    objectsPerTick: 40,
  });
  return toBytes(bytes);
}

export function pageSizes(doc: PDFDocument): { width: number; height: number; rotation: number }[] {
  return doc.getPages().map((page) => {
    const size = page.getSize();
    return { width: size.width, height: size.height, rotation: page.getRotation().angle };
  });
}

export async function summarisePdf(bytes: ByteArray, password?: string): Promise<PdfSummary> {
  assertReadablePdf(bytes);
  const doc = await loadPdf(bytes, { password });
  return {
    pageCount: doc.getPageCount(),
    encrypted: doc.isEncrypted || hasEncryptDictionary(bytes),
    title: doc.getTitle(),
    author: doc.getAuthor(),
  };
}

/** Ensures a document actually has pages before a tool starts promising an output. */
export function requirePages(doc: PDFDocument): void {
  if (doc.getPageCount() === 0) {
    throw new PdfToolError('NO_PAGES');
  }
}

export function ensureExtension(fileName: string, extension: string): string {
  const base = fileName.replace(/\.pdf$/i, '');
  return `${base}${extension}`;
}
