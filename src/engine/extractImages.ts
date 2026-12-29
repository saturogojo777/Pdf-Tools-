import { PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { PdfToolError } from './errors';
import { toBytes } from './pdfdoc';
import type { ByteArray, BinaryFile, ProgressReport } from './types';

/**
 * Extracts the original images stored inside a PDF (not page renders).
 * Only DCTDecode (JPEG) streams can be written straight out as valid files without a
 * re-encode, so everything else is counted and reported as skipped.
 */

export interface ExtractedImage extends BinaryFile {
  width: number;
  height: number;
  size: number;
}

export interface ExtractImagesResult {
  images: ExtractedImage[];
  scanned: number;
  skipped: number;
  totalBytes: number;
}

export interface ExtractImagesOptions {
  password?: string;
  onProgress?: ProgressReport;
}

function numberFrom(value: unknown): number {
  const asNumber = (value as { asNumber?: () => number } | undefined)?.asNumber?.();
  return typeof asNumber === 'number' ? asNumber : 0;
}

export async function extractEmbeddedImages(
  bytes: ByteArray,
  options: ExtractImagesOptions = {},
): Promise<ExtractImagesResult> {
  options.onProgress?.(0.05, 'Scanning the document');
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(toBytes(bytes), {
      password: options.password,
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
    if (doc.getPageCount() === 0) throw new PdfToolError('NO_PAGES');
  } catch (error) {
    if (error instanceof PdfToolError) throw error;
    const message = error instanceof Error ? error.message : '';
    if (/password/i.test(message)) throw new PdfToolError('WRONG_PASSWORD', 'the document is encrypted');
    throw new PdfToolError('CORRUPTED');
  }

  const entries = doc.context.enumerateIndirectObjects();
  const images: ExtractedImage[] = [];
  let scanned = 0;
  let skipped = 0;
  let counter = 0;

  for (let index = 0; index < entries.length; index += 1) {
    const [, object] = entries[index] ?? [];
    if (!(object instanceof PDFRawStream)) continue;
    const dict = object.dict;
    if (String(dict.lookup(PDFName.of('Subtype')) ?? '') !== '/Image') continue;
    scanned += 1;

    const filter = String(dict.lookup(PDFName.of('Filter')) ?? '');
    const isJpeg = filter.includes('DCTDecode') && !filter.includes('JPXDecode');
    if (!isJpeg || dict.lookup(PDFName.of('ImageMask'))) {
      skipped += 1;
      continue;
    }

    try {
      const contents = object.getContents();
      if (!contents || contents.byteLength === 0) {
        skipped += 1;
        continue;
      }
      counter += 1;
      images.push({
        name: `image-${String(counter).padStart(2, '0')}.jpg`,
        bytes: new Uint8Array(contents),
        mimeType: 'image/jpeg',
        width: numberFrom(dict.lookup(PDFName.of('Width'))),
        height: numberFrom(dict.lookup(PDFName.of('Height'))),
        size: contents.byteLength,
      });
    } catch {
      skipped += 1;
    }

    if (index % 25 === 0) {
      options.onProgress?.(0.1 + (index / Math.max(1, entries.length)) * 0.85, `Found ${images.length} images`);
    }
  }

  if (images.length === 0) {
    throw new PdfToolError('NO_IMAGES', scanned === 0 ? 'this PDF has no embedded photos' : 'no embedded photo could be exported as a file');
  }

  const totalBytes = images.reduce((sum, image) => sum + image.size, 0);
  options.onProgress?.(1, `${images.length} images extracted`);
  return { images, scanned, skipped, totalBytes };
}
