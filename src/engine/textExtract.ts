/**
 * Text extraction driver: pdf.js does the parsing (browser layer, lazily loaded),
 * `textLayout` does the pure line rebuilding so that part stays unit-tested.
 */
import { getDocumentProxy } from './render';
import { joinPagesText, layoutTextItems, type TextExport, type TextExportOptions, type TextItemLike } from './textLayout';
import type { ByteArray, ProgressReport } from './types';

export interface ExtractTextOptions extends TextExportOptions {
  password?: string;
  onProgress?: ProgressReport;
  /** Restrict to a subset of pages (0-based). Default: every page. */
  pages?: number[];
}

export interface ExtractedText extends TextExport {
  skippedEmpty: number;
}

export async function extractPdfText(bytes: ByteArray, options: ExtractTextOptions = {}): Promise<ExtractedText> {
  options.onProgress?.(0.02, 'Opening the document');
  const doc = await getDocumentProxy(bytes, options.password);
  const pageCount = doc.numPages;
  const targets = options.pages && options.pages.length > 0
    ? options.pages.filter((index) => index >= 0 && index < pageCount)
    : Array.from({ length: pageCount }, (_, index) => index);

  const pages: string[] = new Array(targets.length);
  for (let position = 0; position < targets.length; position += 1) {
    const index = targets[position] ?? 0;
    try {
      const page = await doc.getPage(index + 1);
      const content = await page.getTextContent();
      const items: TextItemLike[] = content.items.flatMap((item) => {
        const candidate = item as { str?: unknown; transform?: number[]; height?: number; hasEOL?: boolean };
        if (typeof candidate.str !== 'string') return [];
        return [{ str: candidate.str, transform: candidate.transform, height: candidate.height, hasEOL: candidate.hasEOL }];
      });
      pages[position] = layoutTextItems(items);
      page.cleanup();
    } catch {
      pages[position] = '';
    }
    options.onProgress?.(0.05 + ((position + 1) / targets.length) * 0.9, `Reading page ${position + 1} of ${targets.length}`);
  }

  const joined = joinPagesText(pages, options);
  options.onProgress?.(1, 'Text extracted');
  return { ...joined, pages: pageCount, skippedEmpty: joined.emptyPages.length };
}
