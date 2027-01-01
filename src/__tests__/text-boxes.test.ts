// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFNumber, PDFString, PDFArray } from '@cantoo/pdf-lib';
import { boxAt, selectBetween, toTextBoxes, unionRect } from '@/engine/textBoxes';
import { applyAnnotations } from '@/engine/annotate';
import { makePdf } from '@/engine/__tests__/fixtures';
import { loadPdf } from '@/engine/pdfdoc';

/** A4 at zoom 1, exactly like pdf.js reports it: y is flipped by the viewport matrix. */
const A4 = { width: 595, height: 842, transform: [1, 0, 0, -1, 0, 842] };

function item(str: string, x: number, baseline: number, width: number, size = 10) {
  return { str, transform: [size, 0, 0, size, x, baseline], width };
}

describe('text boxes', () => {
  it('maps a pdf.js text item into normalised page space', () => {
    const [box] = toTextBoxes([item('Hello', 100, 700, 50)], A4);
    expect(box).toBeTruthy();
    expect(box?.text).toBe('Hello');
    expect(box?.x).toBeCloseTo(100 / 595, 4);
    // baseline sits at 842 - 700 in viewport space, the top is one ascent above it
    expect(box?.y).toBeCloseTo((142 - 10 * 0.82) / 842, 4);
    expect(box?.width).toBeCloseTo(50 / 595, 4);
    expect(box?.height).toBeCloseTo(10 / 842, 4);
  });

  it('honours the viewport scale so a zoomed page keeps the same normalised geometry', () => {
    const zoomed = { width: 1190, height: 1684, transform: [2, 0, 0, -2, 0, 1684] };
    const [plain] = toTextBoxes([item('Zoom', 100, 700, 50)], A4);
    const [scaled] = toTextBoxes([item('Zoom', 100, 700, 50)], zoomed);
    expect(scaled?.x).toBeCloseTo(plain?.x ?? -1, 4);
    expect(scaled?.y).toBeCloseTo(plain?.y ?? -1, 4);
    expect(scaled?.width).toBeCloseTo(plain?.width ?? -1, 4);
  });

  it('drops empty runs and items without a matrix', () => {
    const boxes = toTextBoxes(
      [{ str: '   ', transform: [10, 0, 0, 10, 0, 0], width: 10 }, { str: 'no matrix', width: 10 }, item('real', 10, 700, 20)],
      A4,
    );
    expect(boxes.map((box) => box.text)).toEqual(['real']);
  });

  it('selects in reading order whichever way the drag goes', () => {
    const boxes = toTextBoxes(
      [item('one', 10, 700, 30), item('two', 10, 680, 30), item('three', 10, 660, 30)],
      A4,
    );
    const forward = selectBetween(boxes, 0, 2);
    const backward = selectBetween(boxes, 2, 0);
    expect(forward?.quote).toBe('one two three');
    expect(backward?.quote).toBe('one two three');
    expect(forward?.indexes).toEqual([0, 1, 2]);
  });

  it('clamps out-of-range anchors instead of throwing', () => {
    const boxes = toTextBoxes([item('only', 10, 700, 30)], A4);
    expect(selectBetween(boxes, -4, 99)?.quote).toBe('only');
    expect(selectBetween([], 0, 0)).toBeNull();
  });

  it('unions the selection into one rect', () => {
    const boxes = toTextBoxes([item('a', 100, 700, 50), item('b', 300, 600, 50)], A4);
    const rect = unionRect(boxes);
    expect(rect.x).toBeCloseTo(100 / 595, 4);
    expect(rect.x + rect.width).toBeCloseTo(350 / 595, 4);
    expect(rect.height).toBeGreaterThan(0);
  });

  it('snaps a tap to the nearest run', () => {
    const boxes = toTextBoxes([item('top', 100, 700, 50), item('bottom', 100, 400, 50)], A4);
    const topIndex = boxAt(boxes, { x: 120 / 595, y: (142 - 8) / 842 });
    const bottomIndex = boxAt(boxes, { x: 120 / 595, y: (442 - 8) / 842 });
    expect(topIndex).toBe(0);
    expect(bottomIndex).toBe(1);
  });
});

describe('text notes in the PDF', () => {
  function noteAnnots(doc: Awaited<ReturnType<typeof loadPdf>>): { subtype: string; contents: string }[] {
    const page = doc.getPage(0);
    const annots = page.node.lookup(PDFName.of('Annots'));
    if (!(annots instanceof PDFArray)) return [];
    return annots.asArray().map((entry) => {
      const dict = doc.context.lookup(entry) as { lookup: (name: unknown) => unknown } | undefined;
      return {
        subtype: String(dict?.lookup(PDFName.of('Subtype')) ?? ''),
        contents: String(dict?.lookup(PDFName.of('Contents')) ?? ''),
      };
    });
  }

  const note = {
    kind: 'note' as const,
    pageIndex: 0,
    x: 0.1,
    y: 0.2,
    width: 0.4,
    height: 0.02,
    quote: 'the quick brown fox',
    text: 'check this number against the annex',
  };

  it('writes a /Text comment plus a /Highlight for the quoted words', async () => {
    const bytes = await makePdf([{}]);
    const out = await applyAnnotations(bytes, [note], { mode: 'annotations' });
    expect(out.notes[0]).toContain('1 text note');
    const reopened = await loadPdf(out.bytes);
    const annots = noteAnnots(reopened);
    const subtypes = annots.map((entry) => entry.subtype);
    expect(subtypes).toContain('/Text');
    expect(subtypes).toContain('/Highlight');
    const text = annots.find((entry) => entry.subtype === '/Text');
    expect(text?.contents).toContain('check this number against the annex');
    expect(text?.contents).toContain('the quick brown fox');
  });

  it('keeps the comment editable when flattening, and says so', async () => {
    const bytes = await makePdf([{}]);
    const out = await applyAnnotations(bytes, [note], { mode: 'flatten' });
    expect(out.fileName).toContain('-flattened');
    expect(out.notes[1]).toContain('notes stay editable comments');
    const reopened = await loadPdf(out.bytes);
    expect(noteAnnots(reopened).map((entry) => entry.subtype)).toContain('/Text');
  });

  it('refuses an empty note body', async () => {
    const bytes = await makePdf([{}]);
    await expect(applyAnnotations(bytes, [{ ...note, text: '   ' }], { mode: 'annotations' })).rejects.toMatchObject({
      code: 'EMPTY_SELECTION',
    });
  });

  it('numbers the metric so the result sheet can report notes', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 400]);
    const bytes = await doc.save();
    const out = await applyAnnotations(bytes, [note], { mode: 'annotations' });
    expect(out.metrics?.notes).toBe(1);
    void PDFNumber;
    void PDFString;
  });
});
