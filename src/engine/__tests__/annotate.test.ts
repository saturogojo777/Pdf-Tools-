import { describe, expect, it } from 'vitest';
import { applyAnnotations, countAnnotations, type Annotation } from '@/engine/annotate';
import { createSamplePdf } from '@/engine/sample';
import { loadPdf } from '@/engine/pdfdoc';
import { PdfToolError } from '@/engine/errors';

/**
 * Markup has to survive two very different promises:
 *  - `annotations` mode must produce real /Highlight and /Ink dictionaries other readers show;
 *  - `flatten` mode must leave no interactive layer at all while still changing the page.
 */

const highlight: Annotation = { kind: 'highlight', pageIndex: 0, x: 0.1, y: 0.2, width: 0.4, height: 0.03 };
const ink: Annotation = {
  kind: 'ink',
  pageIndex: 1,
  points: [
    { x: 0.1, y: 0.1 },
    { x: 0.2, y: 0.15 },
    { x: 0.3, y: 0.1 },
  ],
  width: 3,
};

describe('standard annotations', () => {
  it('writes highlight and ink dictionaries onto the right pages', async () => {
    const sample = await createSamplePdf('field-notes');
    const output = await applyAnnotations(sample.bytes, [highlight, ink], { mode: 'annotations' });

    expect(output.mimeType).toBe('application/pdf');
    expect(output.fileName.endsWith('-marked.pdf')).toBe(true);
    expect(output.metrics.marks).toBe(2);

    const counts = await countAnnotations(output.bytes);
    expect(counts[0]).toBe(1);
    expect(counts[1]).toBe(1);
    expect(counts[2] ?? 0).toBe(0);
  });

  it('keeps the page count and stays a readable PDF', async () => {
    const sample = await createSamplePdf('field-notes');
    const output = await applyAnnotations(sample.bytes, [highlight], { mode: 'annotations' });
    const original = await loadPdf(sample.bytes);
    const doc = await loadPdf(output.bytes);
    expect(doc.getPageCount()).toBe(original.getPageCount());
    expect(output.pageCount).toBe(original.getPageCount());
    expect(output.size).toBe(output.bytes.byteLength);
  });

  it('carries the author and the markup copy', async () => {
    const sample = await createSamplePdf('field-notes');
    const output = await applyAnnotations(sample.bytes, [highlight], { mode: 'annotations', author: 'PageForge user' });
    const text = new TextDecoder('latin1').decode(output.bytes);
    expect(text).toContain('/Highlight');
    expect(text).toContain('PageForge user');
  });
});

describe('flatten mode', () => {
  it('paints the marks and leaves no annotation layer behind', async () => {
    const sample = await createSamplePdf('field-notes');
    const output = await applyAnnotations(sample.bytes, [highlight, ink], { mode: 'flatten' });

    expect(output.fileName.endsWith('-flattened.pdf')).toBe(true);
    const counts = await countAnnotations(output.bytes);
    expect(counts.every((count) => count === 0)).toBe(true);
    // The page really changed, it is not a copy of the original bytes.
    expect(output.size).not.toBe(sample.bytes.byteLength);
  });
});

describe('guards', () => {
  it('refuses an empty markup session instead of writing a pointless file', async () => {
    const sample = await createSamplePdf('field-notes');
    await expect(applyAnnotations(sample.bytes, [], { mode: 'annotations' })).rejects.toBeInstanceOf(PdfToolError);
  });

  it('skips annotations on pages that do not exist', async () => {
    const sample = await createSamplePdf('field-notes');
    await expect(
      applyAnnotations(sample.bytes, [{ ...highlight, pageIndex: 99 }], { mode: 'annotations' }),
    ).rejects.toBeInstanceOf(PdfToolError);
  });

  it('ignores a degenerate highlight (a stray tap) but keeps the real ones', async () => {
    const sample = await createSamplePdf('field-notes');
    const tiny: Annotation = { kind: 'highlight', pageIndex: 0, x: 0.5, y: 0.5, width: 0.0001, height: 0.0001 };
    const output = await applyAnnotations(sample.bytes, [tiny, highlight], { mode: 'annotations' });
    expect(output.metrics.marks).toBe(1);
  });

  it('reports progress as it works', async () => {
    const sample = await createSamplePdf('field-notes');
    const seen: number[] = [];
    await applyAnnotations(sample.bytes, [highlight, ink], {
      mode: 'annotations',
      onProgress: (fraction) => seen.push(fraction),
    });
    expect(seen.length).toBeGreaterThan(0);
    expect(Math.max(...seen)).toBeGreaterThan(0.9);
  });
});
