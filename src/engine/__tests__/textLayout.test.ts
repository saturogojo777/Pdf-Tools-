import { describe, expect, it } from 'vitest';
import { joinPagesText, layoutTextItems } from '../textLayout';

const item = (str: string, x: number, y: number, height = 12, hasEOL = false) => ({
  str,
  transform: [1, 0, 0, height, x, y],
  height,
  hasEOL,
});

describe('layoutTextItems', () => {
  it('joins fragments on one baseline and separates real lines', () => {
    const text = layoutTextItems([
      item('Hello', 10, 700),
      item('world', 60, 700),
      item('Second line', 10, 680),
    ]);
    expect(text).toBe('Hello world\nSecond line');
  });

  it('does not insert spaces inside an already-spaced fragment', () => {
    expect(layoutTextItems([item('Total:', 10, 700), item(' 129.00', 60, 700)])).toBe('Total: 129.00');
  });

  it('keeps a blank line for a paragraph gap', () => {
    const text = layoutTextItems([item('Heading', 10, 700), item('Body', 10, 640)]);
    expect(text).toBe('Heading\n\nBody');
  });

  it('honours explicit end-of-line markers', () => {
    const text = layoutTextItems([item('Alpha', 10, 700, 12, true), item('Beta', 10, 700)]);
    expect(text).toBe('Alpha\nBeta');
  });

  it('ignores empty fragments and trims trailing spaces', () => {
    expect(layoutTextItems([item('', 10, 700), item('Only   ', 12, 700)])).toBe('Only');
  });

  it('handles items without a transform instead of crashing', () => {
    expect(layoutTextItems([{ str: 'bare' }, { str: 'text' }])).toBe('bare text');
  });
});

describe('joinPagesText', () => {
  it('joins pages with a gap and reports statistics', () => {
    const result = joinPagesText(['one two', 'three']);
    expect(result.text).toBe('one two\n\nthree\n');
    expect(result.words).toBe(3);
    expect(result.pages).toBe(2);
    expect(result.hasEmptyPages).toBe(false);
  });

  it('flags pages that had no text layer', () => {
    const result = joinPagesText(['first', '   ']);
    expect(result.emptyPages).toEqual([2]);
    expect(result.hasEmptyPages).toBe(true);
  });

  it('can add page markers', () => {
    const result = joinPagesText(['alpha', 'beta'], { pageMarkers: true });
    expect(result.text).toContain('--- Page 1 ---');
    expect(result.text).toContain('--- Page 2 ---');
  });

  it('returns an empty export for a fully scanned document', () => {
    const result = joinPagesText(['', '']);
    expect(result.text).toBe('');
    expect(result.words).toBe(0);
    expect(result.emptyPages).toEqual([1, 2]);
  });
});
