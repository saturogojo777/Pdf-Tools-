import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from '@cantoo/pdf-lib';
import { savePdf } from './pdfdoc';
import type { ByteArray } from './types';

export type SampleVariant = 'field-notes' | 'invoice' | 'portfolio';

export interface SampleDocument {
  name: string;
  bytes: ByteArray;
  title: string;
  description: string;
  variant: SampleVariant;
}

const INK = { r: 0.09, g: 0.12, b: 0.18 };
const MUTED = { r: 0.42, g: 0.47, b: 0.55 };
const ACCENT = { r: 0.388, g: 0.4, b: 0.945 };
const RULE = { r: 0.87, g: 0.89, b: 0.92 };

interface PageSpec {
  heading: string;
  kicker: string;
  body: string[];
}

interface DocSpec {
  name: string;
  title: string;
  description: string;
  subtitle: string;
  pageSize: [number, number];
  pages: PageSpec[];
}

const LOREM = [
  'Offline processing keeps every page on this device. No account, no upload, no analytics.',
  'Pages are converted with a local engine. Compression measurements come from the bytes produced, not an estimate.',
  'Drag to reorder, rotate a quarter turn, or drop a page entirely. Undo is always one tap away.',
  'This sample document exists so every tool can be tried in seconds, even on a new phone.',
  'Page geometry, rotation and metadata are read from the real file structure while you work.',
  'Exports are written to local storage and shared through the system sheet when you choose to.',
];

function drawWrapped(
  page: PDFPage,
  text: string,
  options: { x: number; y: number; maxWidth: number; font: PDFFont; size: number; color: { r: number; g: number; b: number }; lineHeight?: number },
): number {
  const lineHeight = options.lineHeight ?? options.size * 1.55;
  const words = text.split(/\s+/);
  let line = '';
  let cursorY = options.y;

  for (const word of words) {
    const candidate = line.length === 0 ? word : `${line} ${word}`;
    if (options.font.widthOfTextAtSize(candidate, options.size) > options.maxWidth && line.length > 0) {
      page.drawText(line, { x: options.x, y: cursorY, size: options.size, font: options.font, color: rgb(options.color.r, options.color.g, options.color.b) });
      cursorY -= lineHeight;
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line.length > 0) {
    page.drawText(line, { x: options.x, y: cursorY, size: options.size, font: options.font, color: rgb(options.color.r, options.color.g, options.color.b) });
    cursorY -= lineHeight;
  }
  return cursorY;
}

const SPECS: Record<SampleVariant, DocSpec> = {
  'field-notes': {
    name: 'Field-Notes.pdf',
    title: 'Field Notes',
    description: '6 A4 pages · headings, rules, page numbers',
    subtitle: 'Product research · Autumn review',
    pageSize: [595.28, 841.89],
    pages: [
      { kicker: 'Section 01', heading: 'Why offline matters', body: [LOREM[0]!, LOREM[1]!, LOREM[4]!] },
      { kicker: 'Section 02', heading: 'Working in the field', body: [LOREM[2]!, LOREM[5]!, LOREM[3]!] },
      { kicker: 'Section 03', heading: 'Signals we watch', body: [LOREM[1]!, LOREM[3]!, LOREM[0]!] },
      { kicker: 'Section 04', heading: 'Storage discipline', body: [LOREM[4]!, LOREM[2]!, LOREM[5]!] },
      { kicker: 'Section 05', heading: 'Notes from the studio', body: [LOREM[3]!, LOREM[0]!, LOREM[1]!] },
      { kicker: 'Section 06', heading: 'Next steps', body: [LOREM[5]!, LOREM[4]!, LOREM[2]!] },
    ],
  },
  invoice: {
    name: 'Invoices-Q4.pdf',
    title: 'Invoices Q4',
    description: '3 Letter pages · tables and totals',
    subtitle: 'Statement · Q4',
    pageSize: [612, 792],
    pages: [
      { kicker: 'Invoice 1042', heading: 'Design retainer', body: [LOREM[0]!, LOREM[3]!] },
      { kicker: 'Invoice 1043', heading: 'Field research', body: [LOREM[2]!, LOREM[4]!] },
      { kicker: 'Invoice 1044', heading: 'Document systems', body: [LOREM[1]!, LOREM[5]!] },
    ],
  },
  portfolio: {
    name: 'Portfolio.pdf',
    title: 'Studio Portfolio',
    description: '3 landscape pages · wide layouts',
    subtitle: 'Selected work · 2026',
    pageSize: [841.89, 595.28],
    pages: [
      { kicker: 'Case 01', heading: 'PageForge', body: [LOREM[0]!, LOREM[4]!] },
      { kicker: 'Case 02', heading: 'Signal desk', body: [LOREM[3]!, LOREM[1]!] },
      { kicker: 'Case 03', heading: 'Paper atelier', body: [LOREM[5]!, LOREM[2]!] },
    ],
  },
};

export async function createSamplePdf(variant: SampleVariant = 'field-notes'): Promise<SampleDocument> {
  const spec = SPECS[variant];
  const doc = await PDFDocument.create();
  doc.setTitle(spec.title);
  doc.setAuthor('PageForge sample');
  doc.setSubject('Generated on device for testing');
  doc.setCreator('PageForge');
  doc.setProducer('PageForge (offline)');

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const [width, height] = spec.pageSize;

  for (let index = 0; index < spec.pages.length; index += 1) {
    const pageSpec = spec.pages[index];
    if (!pageSpec) continue;
    const page = doc.addPage([width, height]);

    page.drawRectangle({ x: 0, y: height - 150, width, height: 150, color: rgb(0.043, 0.051, 0.071) });
    page.drawRectangle({ x: 0, y: height - 156, width, height: 6, color: rgb(ACCENT.r, ACCENT.g, ACCENT.b) });
    page.drawText('PAGEFORGE', { x: 48, y: height - 62, size: 11, font: bold, color: rgb(0.6, 0.64, 0.72) });
    page.drawText(spec.title, { x: 48, y: height - 106, size: 27, font: bold, color: rgb(0.96, 0.97, 0.99) });
    page.drawText(spec.subtitle, { x: 48, y: height - 128, size: 10, font: regular, color: rgb(0.7, 0.74, 0.8) });

    page.drawText(pageSpec.kicker.toUpperCase(), { x: 48, y: height - 208, size: 9, font: bold, color: rgb(ACCENT.r, ACCENT.g, ACCENT.b) });
    page.drawText(pageSpec.heading, { x: 48, y: height - 244, size: 21, font: bold, color: rgb(INK.r, INK.g, INK.b) });
    page.drawRectangle({ x: 48, y: height - 264, width: 64, height: 3, color: rgb(ACCENT.r, ACCENT.g, ACCENT.b) });

    let cursor = height - 300;
    for (const paragraph of pageSpec.body) {
      cursor = drawWrapped(page, paragraph, {
        x: 48,
        y: cursor,
        maxWidth: width - 96,
        font: regular,
        size: 11,
        color: { r: 0.22, g: 0.26, b: 0.33 },
        lineHeight: 18,
      });
      cursor -= 18;
    }

    // A small table gives PDF→image and compress previews real structure to look at.
    const tableTop = cursor - 8;
    const rows = 4;
    const rowHeight = 26;
    for (let row = 0; row < rows; row += 1) {
      const y = tableTop - row * rowHeight;
      if (row === 0) {
        page.drawRectangle({ x: 48, y: y - 8, width: width - 96, height: rowHeight, color: rgb(0.95, 0.96, 0.98) });
      }
      page.drawLine({
        start: { x: 48, y: y - 8 },
        end: { x: width - 48, y: y - 8 },
        thickness: 0.6,
        color: rgb(RULE.r, RULE.g, RULE.b),
      });
      page.drawText(row === 0 ? 'ITEM' : `Line item ${row}`, { x: 60, y: y + 2, size: 9, font: bold, color: rgb(MUTED.r, MUTED.g, MUTED.b) });
      page.drawText(row === 0 ? 'DETAIL' : `${row * 7 + 3} pages processed locally`, { x: 200, y: y + 2, size: 9, font: regular, color: rgb(MUTED.r, MUTED.g, MUTED.b) });
      page.drawText(row === 0 ? 'VALUE' : `${(row * 12.5).toFixed(2)}`, { x: width - 120, y: y + 2, size: 9, font: regular, color: rgb(MUTED.r, MUTED.g, MUTED.b) });
    }

    page.drawLine({ start: { x: 48, y: 64 }, end: { x: width - 48, y: 64 }, thickness: 0.8, color: rgb(RULE.r, RULE.g, RULE.b) });
    page.drawText('PageForge · offline PDF toolkit', { x: 48, y: 46, size: 8.5, font: regular, color: rgb(MUTED.r, MUTED.g, MUTED.b) });
    page.drawText(`${index + 1} / ${spec.pages.length}`, { x: width - 82, y: 46, size: 8.5, font: regular, color: rgb(MUTED.r, MUTED.g, MUTED.b) });
  }

  const bytes = await savePdf(doc);
  return { name: spec.name, bytes, title: spec.title, description: spec.description, variant };
}

export async function createSampleSet(): Promise<SampleDocument[]> {
  return Promise.all([createSamplePdf('field-notes'), createSamplePdf('invoice'), createSamplePdf('portfolio')]);
}
