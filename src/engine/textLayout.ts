/** Pure text-layout helpers: pdf.js text items → readable lines. No DOM, fully testable. */

export interface TextItemLike {
  str: string;
  /** pdf.js text matrix: [a, b, c, d, e, f] — `e`/`f` are x/y in PDF space. */
  transform?: number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

export interface LayoutOptions {
  /** Fraction of the glyph height that still counts as "the same line". */
  lineTolerance?: number;
  /** Insert a blank line between paragraphs separated by more than this (× height). */
  paragraphGap?: number;
}

/** Rebuilds line breaks from text-item positions, then trims trailing spaces. */
export function layoutTextItems(items: TextItemLike[], options: LayoutOptions = {}): string {
  const tolerance = options.lineTolerance ?? 0.55;
  const paragraphGap = options.paragraphGap ?? 1.9;
  const lines: string[] = [];
  let current = '';
  let lastY: number | null = null;
  let lastHeight = 0;
  let pendingBlankLine = false;

  const flush = () => {
    const line = current.replace(/\s+$/, '');
    if (line.length > 0) lines.push(line);
    current = '';
  };

  for (const item of items) {
    const text = item.str ?? '';
    if (text.length === 0) continue;

    const y = item.transform?.[5];
    const height = item.height ?? Math.abs(item.transform?.[3] ?? 10);

    if (typeof y === 'number' && lastY !== null && height > 0 && lastHeight > 0) {
      const delta = Math.abs(y - lastY);
      const reference = Math.max(height, lastHeight);
      if (delta > reference * tolerance) {
        flush();
        if (delta > reference * paragraphGap) pendingBlankLine = true;
      } else if (needsSpace(current, text)) {
        current += ' ';
      }
    } else if (current.length > 0 && needsSpace(current, text)) {
      current += ' ';
    }

    if (pendingBlankLine) {
      if (lines.length > 0) lines.push('');
      pendingBlankLine = false;
    }

    current += text;
    if (typeof y === 'number') lastY = y;
    if (height > 0) lastHeight = height;

    if (item.hasEOL) {
      flush();
      lastY = null;
    }
  }
  flush();

  // Collapse a leading/trailing run of blank lines without touching inner ones.
  while (lines.length > 0 && lines[0] === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}

/** pdf.js often splits a word into fragments; only add a space when it is missing. */
function needsSpace(current: string, next: string): boolean {
  if (current.length === 0) return false;
  const lastChar = current[current.length - 1] ?? '';
  const firstChar = next[0] ?? '';
  return !/\s/.test(lastChar) && !/\s/.test(firstChar);
}

export interface TextExport {
  text: string;
  pages: number;
  characters: number;
  words: number;
  /** True when at least one page had no extractable text (scanned image). */
  hasEmptyPages: boolean;
  emptyPages: number[];
}

export interface TextExportOptions {
  /** Marks each page, e.g. "--- Page 3 ---". Off by default. */
  pageMarkers?: boolean;
  /** Blank line count between pages. */
  pageGap?: number;
}

/** Joins per-page text into one exportable string plus honest statistics. */
export function joinPagesText(pages: string[], options: TextExportOptions = {}): TextExport {
  const gap = '\n'.repeat(Math.max(1, options.pageGap ?? 2));
  const body = pages
    .map((page, index) => {
      const trimmed = page.replace(/\n{3,}/g, '\n\n').trim();
      if (!options.pageMarkers) return trimmed;
      return `--- Page ${index + 1} ---\n${trimmed}`;
    })
    .filter((page) => page.length > 0)
    .join(gap);

  const text = `${body}${body.length > 0 ? '\n' : ''}`;
  const emptyPages = pages.reduce<number[]>((acc, page, index) => {
    if (page.trim().length === 0) acc.push(index + 1);
    return acc;
  }, []);

  return {
    text,
    pages: pages.length,
    characters: body.length,
    words: body.split(/\s+/).filter(Boolean).length,
    hasEmptyPages: emptyPages.length > 0,
    emptyPages,
  };
}
