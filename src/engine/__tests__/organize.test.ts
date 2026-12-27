import { describe, expect, it } from 'vitest';
import { identityRotation, isValidPlan, organizePdf } from '../organize';
import { loadPdf } from '../pdfdoc';
import { makePdf } from './fixtures';

const source = () =>
  makePdf([
    { width: 100, height: 200 },
    { width: 110, height: 210 },
    { width: 120, height: 220 },
    { width: 130, height: 230 },
  ]);

const geometry = async (bytes: Uint8Array) => {
  const doc = await loadPdf(bytes);
  return doc.getPages().map((page) => {
    const size = page.getSize();
    return { width: Math.round(size.width), rotation: page.getRotation().angle };
  });
};

describe('organizePdf', () => {
  it('reorders pages and keeps rotations intact', async () => {
    const bytes = await source();
    const output = await organizePdf(bytes, {
      order: [3, 0, 2, 1],
      rotations: {},
    });
    expect(await geometry(output.bytes)).toEqual([
      { width: 130, rotation: 0 },
      { width: 100, rotation: 0 },
      { width: 120, rotation: 0 },
      { width: 110, rotation: 0 },
    ]);
    expect(output.pageCount).toBe(4);
  });

  it('applies 90 degree rotation deltas', async () => {
    const bytes = await source();
    const output = await organizePdf(bytes, {
      order: [0, 1, 2, 3],
      rotations: { 0: 90, 1: 180, 2: 270 },
    });
    expect(await geometry(output.bytes)).toEqual([
      { width: 100, rotation: 90 },
      { width: 110, rotation: 180 },
      { width: 120, rotation: 270 },
      { width: 130, rotation: 0 },
    ]);
    expect(output.notes.join(' ')).toContain('3 pages rotated');
  });

  it('deletes pages by omitting them from the plan', async () => {
    const bytes = await source();
    const output = await organizePdf(bytes, { order: [0, 3], rotations: {} });
    expect(output.pageCount).toBe(2);
    expect(await geometry(output.bytes)).toEqual([
      { width: 100, rotation: 0 },
      { width: 130, rotation: 0 },
    ]);
    expect(output.notes.join(' ')).toContain('2 pages removed');
  });

  it('accumulates rotation on pages that already carry rotation', async () => {
    const bytes = await makePdf([{ width: 300, height: 400, rotation: 90 }]);
    const output = await organizePdf(bytes, { order: [0], rotations: { 0: 90 } });
    const [page] = await geometry(output.bytes);
    expect(page?.rotation).toBe(180);
  });

  it('rejects invalid plans', async () => {
    const bytes = await source();
    await expect(organizePdf(bytes, { order: [], rotations: {} })).rejects.toMatchObject({
      code: 'EMPTY_SELECTION',
    });
    await expect(organizePdf(bytes, { order: [0, 9], rotations: {} })).rejects.toMatchObject({
      code: 'EMPTY_SELECTION',
    });
    await expect(organizePdf(bytes, { order: [0, 0], rotations: {} })).rejects.toMatchObject({
      code: 'EMPTY_SELECTION',
    });
    expect(isValidPlan({ order: [0, 1], rotations: {} }, 4)).toBe(true);
    expect(isValidPlan({ order: [0, 1], rotations: {} }, 1)).toBe(false);
    expect(identityRotation()).toBe(0);
  });

  it('reports monotonic progress', async () => {
    const bytes = await source();
    const values: number[] = [];
    await organizePdf(bytes, { order: [3, 2, 1, 0], rotations: {} }, { onProgress: (value) => values.push(value) });
    expect(values.at(-1)).toBe(1);
    expect(values).toEqual([...values].sort((a, b) => a - b));
  });
});
