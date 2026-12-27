import JSZip from 'jszip';
import { PdfToolError } from './errors';
import type { BinaryFile } from './types';

export interface ZipOutput {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  size: number;
  entryCount: number;
}

/** Packs files into a real DEFLATE ZIP archive (JSZip, MIT). */
export async function zipFiles(files: BinaryFile[], zipName = 'pageforge-export.zip'): Promise<ZipOutput> {
  if (files.length === 0) throw new PdfToolError('EMPTY_SELECTION');

  const zip = new JSZip();
  const used = new Set<string>();
  for (const file of files) {
    let name = file.name;
    let counter = 2;
    while (used.has(name)) {
      const dot = file.name.lastIndexOf('.');
      name = dot > 0 ? `${file.name.slice(0, dot)}-${counter}${file.name.slice(dot)}` : `${file.name}-${counter}`;
      counter += 1;
    }
    used.add(name);
    zip.file(name, file.bytes);
  }

  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'UNIX',
  });

  return {
    bytes,
    fileName: zipName.endsWith('.zip') ? zipName : `${zipName}.zip`,
    mimeType: 'application/zip',
    size: bytes.byteLength,
    entryCount: files.length,
  };
}

/** Lists the entry names inside a ZIP (used by tests and by the result preview). */
export async function listZipEntries(bytes: Uint8Array): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  return Object.keys(zip.files).filter((name) => !zip.files[name]?.dir);
}
