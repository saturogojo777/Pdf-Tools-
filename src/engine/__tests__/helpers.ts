import { inflateSync } from 'node:zlib';

/**
 * Test-only content-stream reader. pdf-lib Flate-compresses page content and encodes
 * drawn glyphs as hex strings, so verification walks the real streams and decodes them.
 */
function contentStreams(bytes: Uint8Array): string[] {
  const latin = new TextDecoder('latin1').decode(bytes);
  const streams: string[] = [];
  let cursor = 0;

  for (;;) {
    const index = latin.indexOf('stream', cursor);
    if (index < 0) break;
    if (latin.slice(index - 3, index) === 'end') {
      cursor = index + 6;
      continue;
    }
    let start = index + 6;
    if (latin[start] === '\r') start += 1;
    if (latin[start] === '\n') start += 1;
    const end = latin.indexOf('endstream', start);
    if (end < 0) break;
    try {
      streams.push(new TextDecoder('latin1').decode(inflateSync(bytes.subarray(start, end))));
    } catch {
      // Not a Flate stream (images, fonts) — skip.
    }
    cursor = end + 9;
  }

  return streams;
}

function decodeHex(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) return '';
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  return new TextDecoder('latin1').decode(bytes);
}

/** Concatenates every glyph run in the document's content streams. */
export function extractPdfText(bytes: Uint8Array): string {
  const content = contentStreams(bytes).join('\n');
  const pieces: string[] = [];
  const pattern = /<([0-9A-Fa-f\s]+)>/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content)) !== null) {
    const decoded = decodeHex(match[1] ?? '');
    if (decoded) pieces.push(decoded);
  }
  return pieces.join('');
}
