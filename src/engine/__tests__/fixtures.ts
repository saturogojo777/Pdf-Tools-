import { deflateSync } from 'node:zlib';
import { degrees, PDFDict, PDFDocument, PDFName, PDFRawStream, rgb, StandardFonts } from '@cantoo/pdf-lib';

export interface FixturePage {
  width?: number;
  height?: number;
  text?: string;
  rotation?: 0 | 90 | 180 | 270;
}

export const A4: [number, number] = [595.28, 841.89];
export const LETTER: [number, number] = [612, 792];
export const LANDSCAPE: [number, number] = [841.89, 595.28];

/** Builds a real PDF fixture; page sizes are unique per document so order is verifiable. */
export async function makePdf(pages: FixturePage[], title?: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (title) doc.setTitle(title);
  doc.setProducer('PageForge test fixture');
  const font = await doc.embedFont(StandardFonts.Helvetica);

  pages.forEach((spec, index) => {
    const page = doc.addPage([spec.width ?? 300, spec.height ?? 400]);
    page.drawText(spec.text ?? `Fixture page ${index + 1}`, {
      x: 24,
      y: (spec.height ?? 400) - 60,
      size: 12,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
    if (spec.rotation) page.setRotation(degrees(spec.rotation));
  });

  return doc.save({ useObjectStreams: true, addDefaultPage: false });
}

export async function makeEncryptedPdf(password: string, pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('Vault');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let index = 0; index < pages; index += 1) {
    doc.addPage([400, 500]).drawText(`Secret page ${index + 1}`, { x: 30, y: 400, size: 12, font });
  }
  doc.encrypt({ userPassword: password, ownerPassword: `${password}-owner`, algorithm: 'AES-256' });
  return doc.save();
}

// --- Minimal real PNG encoder (RGBA, no external deps) -----------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i] ?? 0;
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(typeBytes, 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(concat(typeBytes, data)));
  return out;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/** Encodes a solid-colour RGBA PNG that pdf-lib can embed for real. */
export function makePng(width = 40, height = 30, color: [number, number, number] = [99, 102, 241]): Uint8Array {
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width);
  ihdrView.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowLength = width * 4 + 1;
  const raw = new Uint8Array(rowLength * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowLength;
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < width; x += 1) {
      const offset = rowStart + 1 + x * 4;
      raw[offset] = color[0];
      raw[offset + 1] = color[1];
      raw[offset + 2] = color[2];
      raw[offset + 3] = 255;
    }
  }

  const idat = new Uint8Array(deflateSync(raw));
  return concat(
    concat(concat(concat(signature, chunk('IHDR', ihdr)), chunk('IDAT', idat)), chunk('IEND', new Uint8Array(0))),
    new Uint8Array(0),
  );
}

/** 1×1 baseline JPEG, used to prove JPEG embedding works end-to-end. */
export const TINY_JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

export function makeJpeg(): Uint8Array {
  return Uint8Array.from(Buffer.from(TINY_JPEG_BASE64, 'base64'));
}

/** Bytes that begin like a PDF but cannot be parsed. */
export function makeBrokenPdf(): Uint8Array {
  return new TextEncoder().encode('%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R >>\n%%%%BROKEN');
}

/** Text-heavy PDF so compression has real bytes to save (small docs legitimately fall back). */
export async function makeDensePdf(pageCount = 4, rotatedFirst = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.addPage([400, 600]);
    for (let line = 0; line < 240; line += 1) {
      page.drawText(`Dense line ${line} of genuinely repetitive document content for compression`, {
        x: 12,
        y: 588 - line * 2.4,
        size: 5,
        font,
        color: rgb(0.2, 0.2, 0.2),
      });
    }
    if (rotatedFirst && index === 0) page.setRotation(degrees(90));
  }
  return doc.save({ useObjectStreams: true, addDefaultPage: false });
}

/**
 * Builds a PDF containing one real low-level image XObject, so the condense and
 * extract engines can be tested against genuine DCTDecode streams.
 */
export async function makeImagePdf(
  options: {
    filter?: 'DCTDecode' | 'FlateDecode';
    colorSpace?: 'DeviceRGB' | 'DeviceCMYK';
    imageMask?: boolean;
    contents?: Uint8Array;
    colorBytes?: number;
    width?: number;
    height?: number;
    pages?: number;
    /** Adds a second, non-JPEG image so "skipped" accounting can be asserted. */
    alsoFlate?: boolean;
  } = {},
): Promise<Uint8Array> {
  const {
    filter = 'DCTDecode',
    colorSpace = 'DeviceRGB',
    imageMask = false,
    colorBytes = 14 * 1024,
    width = 800,
    height = 600,
    pages = 1,
    alsoFlate = false,
  } = options;
  const doc = await PDFDocument.create();
  const contents = options.contents ?? new Uint8Array(colorBytes).fill(0x2a);
  const dict = doc.context.obj({
    Type: 'XObject',
    Subtype: 'Image',
    Width: width,
    Height: height,
    ColorSpace: colorSpace,
    BitsPerComponent: 8,
    Filter: filter,
  }) as PDFDict;
  if (imageMask) dict.set(PDFName.of('ImageMask'), doc.context.obj(true));
  const ref = doc.context.register(PDFRawStream.of(dict, contents));

  if (alsoFlate) {
    const flateDict = doc.context.obj({
      Type: 'XObject',
      Subtype: 'Image',
      Width: width,
      Height: height,
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: 8,
      Filter: 'FlateDecode',
    }) as PDFDict;
    doc.context.register(PDFRawStream.of(flateDict, new Uint8Array(4096).fill(0x11)));
  }

  // Registering is enough for the object to be serialised; painting it on a page also
  // makes the fixture behave like a real document.
  for (let index = 0; index < pages; index += 1) {
    doc.addPage([width, height]).node.setXObject(PDFName.of('Im1'), ref);
  }
  return doc.save({ useObjectStreams: false });
}
