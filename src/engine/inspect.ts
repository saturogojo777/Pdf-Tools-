import { hasEncryptDictionary, loadPdf, requirePages } from './pdfdoc';
import type { ByteArray, PageInfo } from './types';

export interface PdfMetadata {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
  creationDate?: string;
  modificationDate?: string;
}

export interface InspectResult {
  pageCount: number;
  encrypted: boolean;
  fileSize: number;
  metadata: PdfMetadata;
  pages: PageInfo[];
  /** Average page width/height in points. */
  aspect: number;
}

function readDate(read: () => Date | undefined): string | undefined {
  try {
    const date = read();
    if (date instanceof Date && !Number.isNaN(date.getTime())) {
      return date.toISOString().slice(0, 10);
    }
  } catch {
    /* malformed dates are common in the wild */
  }
  return undefined;
}

function readString(read: () => string | undefined): string | undefined {
  try {
    const value = read();
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** Metadata + per-page geometry, parsed from the real document. */
export async function inspectPdf(bytes: ByteArray, password?: string): Promise<InspectResult> {
  const doc = await loadPdf(bytes, { password });
  requirePages(doc);

  const pages: PageInfo[] = doc.getPages().map((page, index) => {
    const size = page.getSize();
    return {
      index,
      width: Math.round(size.width * 100) / 100,
      height: Math.round(size.height * 100) / 100,
      rotation: page.getRotation().angle,
    };
  });

  const first = pages[0];
  const aspect = first && first.height !== 0 ? first.width / first.height : 0.7071;

  return {
    pageCount: pages.length,
    encrypted: hasEncryptDictionary(bytes),
    fileSize: bytes.byteLength,
    metadata: {
      title: readString(() => doc.getTitle()),
      author: readString(() => doc.getAuthor()),
      subject: readString(() => doc.getSubject()),
      keywords: readString(() => doc.getKeywords()),
      creator: readString(() => doc.getCreator()),
      producer: readString(() => doc.getProducer()),
      creationDate: readDate(() => doc.getCreationDate()),
      modificationDate: readDate(() => doc.getModificationDate()),
    },
    pages,
    aspect,
  };
}
