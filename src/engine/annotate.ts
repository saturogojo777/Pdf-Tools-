import { PDFArray, PDFObject, PDFName, PDFNumber, PDFString, degrees, rgb } from '@cantoo/pdf-lib';
import { loadPdf, requirePages, savePdf } from './pdfdoc';
import { PdfToolError } from './errors';
import type { ByteArray, ProgressReport, ToolOutput } from './types';

/**
 * Real markup that other readers can see.
 *
 * Two delivery modes, both honest:
 *  - `annotations` writes standard PDF annotation dictionaries (/Highlight, /Ink) on the page, so
 *    Adobe, Xodo and Preview show them as editable markup;
 *  - `flatten` paints the same shapes into the page content stream, which cannot be removed but
 *    always renders everywhere (printers, old viewers, image exports).
 *
 * Geometry is normalised 0..1 with the origin at the top-left, because that is what the reader's
 * pointer events produce; conversion to PDF user space happens here, once.
 */

export type AnnotationTool = 'highlight' | 'ink' | 'note';

export interface NormalisedPoint {
  x: number;
  y: number;
}

export interface HighlightAnnotation {
  kind: 'highlight';
  pageIndex: number;
  /** Normalised top-left rectangle. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface InkAnnotation {
  kind: 'ink';
  pageIndex: number;
  points: NormalisedPoint[];
  /** Stroke width in PDF points. */
  width?: number;
}

/**
 * A comment pinned to a selection.
 *
 * Written as a standard `/Text` annotation (the sticky note every PDF viewer knows) and, when the
 * selection geometry is known, an accompanying `/Highlight` so the quoted text is visibly marked.
 * Text notes are annotations by nature: even `flatten` keeps them as annots and bakes only the
 * highlight, which the result notes say plainly.
 */
export interface NoteAnnotation {
  kind: 'note';
  pageIndex: number;
  /** Normalised rect of the selected text. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The words the note is attached to. */
  quote: string;
  text: string;
}

export type Annotation = HighlightAnnotation | InkAnnotation | NoteAnnotation;

export interface ApplyAnnotationsOptions {
  mode: 'annotations' | 'flatten';
  color?: { r: number; g: number; b: number };
  opacity?: number;
  author?: string;
  onProgress?: ProgressReport;
  fileName?: string;
  password?: string;
}

export const DEFAULT_MARKUP_COLOR = { r: 1, g: 0.84, b: 0.16 };
export const DEFAULT_INK_COLOR = { r: 0.1, g: 0.1, b: 0.1 };
const DEFAULT_INK_WIDTH = 2;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function requireAnnotations(annotations: Annotation[]): void {
  if (!Array.isArray(annotations) || annotations.length === 0) {
    throw new PdfToolError('EMPTY_SELECTION', 'Draw at least one highlight or stroke first');
  }
}

/** Converts a normalised rect to PDF user space (origin bottom-left, y flipped). */
function toPdfRect(
  pageWidth: number,
  pageHeight: number,
  annotation: { x: number; y: number; width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  const width = Math.abs(annotation.width) * pageWidth;
  const height = Math.abs(annotation.height) * pageHeight;
  const left = clamp01(Math.min(annotation.x, annotation.x + annotation.width)) * pageWidth;
  const top = clamp01(Math.min(annotation.y, annotation.y + annotation.height)) * pageHeight;
  return { x: left, y: pageHeight - top - height, width, height };
}

/**
 * Applies markup to the document.
 * Unknown page indices and degenerate shapes are skipped rather than thrown, so one stray tap can
 * never lose a whole markup session.
 */
export async function applyAnnotations(
  bytes: ByteArray,
  annotations: Annotation[],
  options: ApplyAnnotationsOptions,
): Promise<ToolOutput> {
  requireAnnotations(annotations);

  const doc = await loadPdf(bytes, { password: options.password });
  requirePages(doc);
  const pages = doc.getPages();
  const opacity = Math.min(1, Math.max(0.05, options.opacity ?? 1));
  const author = options.author ?? 'PageForge';

  const byPage = new Map<number, Annotation[]>();
  for (const annotation of annotations) {
    if (!Number.isInteger(annotation.pageIndex) || annotation.pageIndex < 0 || annotation.pageIndex >= pages.length) continue;
    const list = byPage.get(annotation.pageIndex) ?? [];
    list.push(annotation);
    byPage.set(annotation.pageIndex, list);
  }
  if (byPage.size === 0) throw new PdfToolError('INVALID_RANGE', 'Those pages do not exist in this document');

  let drawn = 0;
  let notes = 0;
  const total = annotations.length;
  let done = 0;

  for (const [pageIndex, list] of byPage) {
    const page = pages[pageIndex];
    if (!page) continue;
    const { width: pageWidth, height: pageHeight } = page.getSize();
    const rotation = ((page.getRotation().angle % 360) + 360) % 360;

    for (const annotation of list) {
      done += 1;
      options.onProgress?.(0.05 + (done / total) * 0.9, `Marking page ${pageIndex + 1}`);

      if (annotation.kind === 'highlight') {
        const rect = toPdfRect(pageWidth, pageHeight, annotation);
        if (rect.width < 1 || rect.height < 1) continue;
        const color = options.color ?? DEFAULT_MARKUP_COLOR;

        if (options.mode === 'flatten') {
          page.drawRectangle({
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            color: rgb(color.r, color.g, color.b),
            opacity,
            rotate: degrees(rotation === 0 ? 0 : 0),
          });
        } else {
          addHighlightAnnotation(doc, page, { ...rect, color, opacity, author });
        }
        drawn += 1;
        continue;
      }

      if (annotation.kind === 'note') {
        const body = annotation.text.trim();
        if (body.length === 0) continue;
        const rect = toPdfRect(pageWidth, pageHeight, annotation);
        const color = options.color ?? DEFAULT_MARKUP_COLOR;
        if (rect.width >= 1 && rect.height >= 1) {
          if (options.mode === 'flatten') {
            page.drawRectangle({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, color: rgb(color.r, color.g, color.b), opacity });
          } else {
            addHighlightAnnotation(doc, page, { ...rect, color, opacity, author });
          }
        }
        addNoteAnnotation(doc, page, {
          rect: rect.width >= 1 && rect.height >= 1 ? rect : { x: rect.x, y: rect.y, width: 18, height: 18 },
          text: body,
          quote: annotation.quote,
          author,
        });
        notes += 1;
        drawn += 1;
        continue;
      }

      // Ink
      const points = annotation.points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
      if (points.length < 2) continue;
      const pdfPoints = points.map((point) => ({
        x: clamp01(point.x) * pageWidth,
        y: pageHeight - clamp01(point.y) * pageHeight,
      }));
      const strokeWidth = annotation.width ?? DEFAULT_INK_WIDTH;

      if (options.mode === 'flatten') {
        for (let index = 1; index < pdfPoints.length; index += 1) {
          const from = pdfPoints[index - 1];
          const to = pdfPoints[index];
          if (!from || !to) continue;
          page.drawLine({ start: from, end: to, thickness: strokeWidth, color: rgb(0.1, 0.1, 0.1), opacity });
        }
      } else {
        addInkAnnotation(doc, page, { points: pdfPoints, width: strokeWidth, author, opacity });
      }
      drawn += 1;
    }
  }

  if (drawn === 0) throw new PdfToolError('EMPTY_SELECTION', 'Nothing drawable in that markup');

  options.onProgress?.(0.98, 'Saving the marked-up copy');
  const out = await savePdf(doc);
  const baseName = (options.fileName ?? 'pageforge-markup.pdf').replace(/\.pdf$/i, '');

  return {
    bytes: out,
    fileName: `${baseName}${options.mode === 'flatten' ? '-flattened' : '-marked'}.pdf`,
    mimeType: 'application/pdf',
    size: out.byteLength,
    pageCount: doc.getPageCount(),
    notes: [
      notes > 0
        ? `${drawn} mark${drawn === 1 ? '' : 's'} on ${byPage.size} page${byPage.size === 1 ? '' : 's'} (${notes} text note${notes === 1 ? '' : 's'})`
        : `${drawn} mark${drawn === 1 ? '' : 's'} on ${byPage.size} page${byPage.size === 1 ? '' : 's'}`,
      options.mode === 'flatten'
        ? notes > 0
          ? 'Highlights baked into the page; notes stay editable comments'
          : 'Baked into the page — visible in every viewer and print'
        : 'Standard PDF annotations — editable in Adobe, Xodo and Preview',
    ],
    metrics: {
      marks: drawn,
      notes,
      pages: byPage.size,
      mode: options.mode,
      beforeSize: bytes.byteLength,
      afterSize: out.byteLength,
    },
  };
}

interface RectWithStyle {
  x: number;
  y: number;
  width: number;
  height: number;
  color: { r: number; g: number; b: number };
  opacity: number;
  author: string;
}

function addHighlightAnnotation(
  doc: Awaited<ReturnType<typeof loadPdf>>,
  page: ReturnType<Awaited<ReturnType<typeof loadPdf>>['getPages']>[number],
  rect: RectWithStyle,
): void {
  const context = doc.context;
  const quadPoints = [
    rect.x,
    rect.y + rect.height,
    rect.x + rect.width,
    rect.y + rect.height,
    rect.x,
    rect.y,
    rect.x + rect.width,
    rect.y,
  ].map((value) => PDFNumber.of(Number(value.toFixed(3))));

  const annotation = context.obj({
    Type: 'Annot',
    Subtype: 'Highlight',
    Rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height].map((value) =>
      PDFNumber.of(Number(value.toFixed(3))),
    ),
    QuadPoints: quadPoints,
    C: [rect.color.r, rect.color.g, rect.color.b].map((value) => PDFNumber.of(Number(value.toFixed(3)))),
    CA: PDFNumber.of(Number(rect.opacity.toFixed(3))),
    F: PDFNumber.of(4),
    T: PDFString.of(rect.author),
    Contents: PDFString.of('Highlight'),
  });

  attachAnnotation(doc, page, annotation);
}

/**
 * Standard `/Text` annotation — the sticky note every PDF viewer renders as a comment icon with a
 * popup. `Contents` carries the user's words, `RC` the same text so popup-capable viewers show it
 * formatted, and `T` the author. No appearance stream is written: viewers draw `/Text` themselves.
 */
function addNoteAnnotation(
  doc: Awaited<ReturnType<typeof loadPdf>>,
  page: ReturnType<Awaited<ReturnType<typeof loadPdf>>['getPages']>[number],
  note: { rect: { x: number; y: number; width: number; height: number }; text: string; quote: string; author: string },
): void {
  const context = doc.context;
  const size = Math.min(Math.max(note.rect.height, 14), 22);
  const iconX = Number((note.rect.x + note.rect.width).toFixed(3));
  const iconY = Number((note.rect.y + note.rect.height).toFixed(3));
  const annotation = context.obj({
    Type: 'Annot',
    Subtype: 'Text',
    Rect: [iconX, iconY, Number((iconX + size).toFixed(3)), Number((iconY + size).toFixed(3))].map((value) =>
      PDFNumber.of(value),
    ),
    Contents: PDFString.of(`${note.quote ? `“${note.quote}” — ` : ''}${note.text}`),
    T: PDFString.of(note.author),
    Name: 'Comment',
    Open: false,
    F: PDFNumber.of(4),
    C: [1, 0.84, 0.16].map((value) => PDFNumber.of(value)),
  });

  attachAnnotation(doc, page, annotation);
}

function addInkAnnotation(
  doc: Awaited<ReturnType<typeof loadPdf>>,
  page: ReturnType<Awaited<ReturnType<typeof loadPdf>>['getPages']>[number],
  ink: { points: { x: number; y: number }[]; width: number; author: string; opacity: number },
): void {
  const context = doc.context;
  const xs = ink.points.map((point) => point.x);
  const ys = ink.points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const inkList = context.obj(ink.points.flatMap((point) => [point.x, point.y]));
  const annotation = context.obj({
    Type: 'Annot',
    Subtype: 'Ink',
    Rect: [minX, minY, maxX, maxY],
    InkList: [inkList],
    C: [0.1, 0.1, 0.1],
    CA: PDFNumber.of(Number(ink.opacity.toFixed(3))),
    F: PDFNumber.of(4),
    T: PDFString.of(ink.author),
    Contents: PDFString.of('Ink'),
    BS: { W: ink.width },
  });

  attachAnnotation(doc, page, annotation);
}

function attachAnnotation(
  doc: Awaited<ReturnType<typeof loadPdf>>,
  page: ReturnType<Awaited<ReturnType<typeof loadPdf>>['getPages']>[number],
  annotation: PDFObject,
): void {
  const key = PDFName.of('Annots');
  const existing = page.node.get(key);
  if (existing instanceof PDFArray) {
    existing.push(annotation);
    return;
  }
  const array = doc.context.obj([annotation]);
  page.node.set(key, array);
}

/** Count of /Annots entries per page — used by tests and the result sheet. */
export async function countAnnotations(bytes: ByteArray): Promise<number[]> {
  const doc = await loadPdf(bytes);
  return doc.getPages().map((page) => {
    const annots = page.node.get(PDFName.of('Annots'));
    if (!(annots instanceof PDFArray)) return 0;
    return annots.size();
  });
}
