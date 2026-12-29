import { PDFDocument } from '@cantoo/pdf-lib';
import { PdfToolError } from './errors';
import { toBytes } from './pdfdoc';
import type { ByteArray, ProgressReport } from './types';

/**
 * Structural + textual comparison of two documents. Text reading is injected (pdf.js
 * lives in the browser layer), so the comparison logic itself is testable in Node.
 */

export type PageStatus = 'same' | 'changed' | 'added' | 'removed';

export interface PageComparison {
  /** 1-based index in the wider of the two documents. */
  page: number;
  status: PageStatus;
  sizeA?: string;
  sizeB?: string;
  wordsA?: number;
  wordsB?: number;
}

export interface CompareOptions {
  passwordA?: string;
  passwordB?: string;
  /** Optional text reader; without it the comparison stays structural. */
  readText?: (bytes: ByteArray, pageIndex: number) => Promise<string>;
  onProgress?: ProgressReport;
  /** Page rows kept in the result (the report always includes every row). */
  maxRows?: number;
}

export interface CompareResult {
  identical: boolean;
  pagesA: number;
  pagesB: number;
  changed: number;
  added: number;
  removed: number;
  sizeA: number;
  sizeB: number;
  textCompared: boolean;
  rows: PageComparison[];
  report: string;
  notes: string[];
}

function roundSize(page: { width: number; height: number }): string {
  return `${Math.round(page.width)}×${Math.round(page.height)}`;
}

async function openPdf(bytes: ByteArray, password: string | undefined): Promise<PDFDocument> {
  try {
    const doc = await PDFDocument.load(toBytes(bytes), { password, updateMetadata: false, throwOnInvalidObject: false });
    // Force the page tree to be walked now so damage is reported as a load failure.
    doc.getPageCount();
    return doc;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/password/i.test(message)) throw new PdfToolError('WRONG_PASSWORD', 'one of the documents is encrypted');
    throw new PdfToolError('CORRUPTED');
  }
}

const sameBytes = (a: ByteArray, b: ByteArray): boolean => {
  if (a.byteLength !== b.byteLength) return false;
  for (let index = 0; index < a.byteLength; index += 1) {
    if (a[index] !== b[index]) return false;
  }
  return true;
};

export async function comparePdfs(a: ByteArray, b: ByteArray, options: CompareOptions = {}): Promise<CompareResult> {
  options.onProgress?.(0.05, 'Opening both documents');
  const docA = await openPdf(a, options.passwordA);
  const docB = await openPdf(b, options.passwordB);

  const pagesA = docA.getPageCount();
  const pagesB = docB.getPageCount();
  const rows: PageComparison[] = [];
  let changed = 0;
  let added = 0;
  let removed = 0;

  const total = Math.max(pagesA, pagesB, 1);
  for (let index = 0; index < total; index += 1) {
    const sizeA = index < pagesA ? roundSize(docA.getPage(index).getSize()) : undefined;
    const sizeB = index < pagesB ? roundSize(docB.getPage(index).getSize()) : undefined;

    if (sizeA && !sizeB) {
      removed += 1;
      rows.push({ page: index + 1, status: 'removed', sizeA });
    } else if (!sizeA && sizeB) {
      added += 1;
      rows.push({ page: index + 1, status: 'added', sizeB });
    } else if (sizeA !== sizeB) {
      changed += 1;
      rows.push({ page: index + 1, status: 'changed', sizeA, sizeB });
    } else {
      rows.push({ page: index + 1, status: 'same', sizeA, sizeB });
    }
    if (index % 10 === 0) {
      options.onProgress?.(0.1 + ((index + 1) / total) * 0.5, `Comparing page ${index + 1} of ${total}`);
    }
  }

  let textCompared = false;
  let wordsA = 0;
  let wordsB = 0;
  if (options.readText) {
    textCompared = true;
    const shared = Math.min(pagesA, pagesB);
    for (let index = 0; index < shared; index += 1) {
      const [textA, textB] = await Promise.all([
        options.readText(a, index).catch(() => ''),
        options.readText(b, index).catch(() => ''),
      ]);
      const countA = textA.split(/\s+/).filter(Boolean).length;
      const countB = textB.split(/\s+/).filter(Boolean).length;
      wordsA += countA;
      wordsB += countB;
      const row = rows[index];
      if (!row) continue;
      row.wordsA = countA;
      row.wordsB = countB;
      const normalizedA = textA.replace(/\s+/g, ' ').trim();
      const normalizedB = textB.replace(/\s+/g, ' ').trim();
      if (row.status === 'same' && normalizedA !== normalizedB) {
        row.status = 'changed';
        changed += 1;
      }
      options.onProgress?.(0.6 + ((index + 1) / shared) * 0.35, `Reading text on page ${index + 1}`);
    }
  }

  const identical = sameBytes(a, b);
  const differing = rows.filter((row) => row.status !== 'same').length;
  const report = buildReport({
    rows,
    pagesA,
    pagesB,
    sizeA: a.byteLength,
    sizeB: b.byteLength,
    identical,
    textCompared,
    wordsA,
    wordsB,
  });

  const notes = identical
    ? ['The two files are byte-identical', `${pagesA} pages · nothing to review`]
    : [
        differing === 0 ? 'Same page count and page sizes' : `${differing} page${differing === 1 ? '' : 's'} differ`,
        `${pagesA} → ${pagesB} pages`,
        textCompared ? 'Page text compared' : 'Structure only — text layer not compared',
      ];

  options.onProgress?.(1, 'Comparison ready');
  const maxRows = options.maxRows ?? 40;
  return {
    identical,
    pagesA,
    pagesB,
    changed,
    added,
    removed,
    sizeA: a.byteLength,
    sizeB: b.byteLength,
    textCompared,
    rows: maxRows > 0 ? rows.slice(0, maxRows) : rows,
    report,
    notes,
  };
}

function buildReport(input: {
  rows: PageComparison[];
  pagesA: number;
  pagesB: number;
  sizeA: number;
  sizeB: number;
  identical: boolean;
  textCompared: boolean;
  wordsA: number;
  wordsB: number;
}): string {
  const lines: string[] = [];
  lines.push('PageForge — PDF comparison');
  lines.push(`Created: ${new Date().toISOString()}`);
  lines.push('');
  lines.push(`Document A: ${input.pagesA} pages, ${input.sizeA} bytes`);
  lines.push(`Document B: ${input.pagesB} pages, ${input.sizeB} bytes`);
  lines.push(input.identical ? 'Files are byte-identical.' : 'Files are not byte-identical.');
  lines.push(input.textCompared ? `Words: A ${input.wordsA}, B ${input.wordsB}` : 'Text layer not compared.');
  lines.push('');
  lines.push('page\tstatus\tsizeA\tsizeB');
  for (const row of input.rows) {
    lines.push(`${row.page}\t${row.status}\t${row.sizeA ?? '-'}\t${row.sizeB ?? '-'}`);
  }
  lines.push('');
  const counts = {
    same: input.rows.filter((row) => row.status === 'same').length,
    changed: input.rows.filter((row) => row.status === 'changed').length,
    added: input.rows.filter((row) => row.status === 'added').length,
    removed: input.rows.filter((row) => row.status === 'removed').length,
  };
  lines.push(`Same: ${counts.same} · Changed: ${counts.changed} · Added: ${counts.added} · Removed: ${counts.removed}`);
  return `${lines.join('\n')}\n`;
}
