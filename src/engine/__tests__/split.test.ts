import { describe, expect, it } from 'vitest';
import {
  extractPages,
  formatPageRanges,
  parsePageRanges,
  splitIntoChunks,
  splitToSinglePages,
} from '../split';
import { loadPdf } from '../pdfdoc';
import { makePdf } from './fixtures';

const widths = async (bytes: Uint8Array) => {
  const doc = await loadPdf(bytes);
  return doc.getPages().map((page) => Math.round(page.getSize().width));
};

const sixPages = () =>
  makePdf([
    { width: 100, height: 100 },
    { width: 200, height: 100 },
    { width: 300, height: 100 },
    { width: 400, height: 100 },
    { width: 500, height: 100 },
    { width: 600, height: 100 },
  ]);

describe('page range parsing', () => {
  it('parses singles, ranges and whitespace', () => {
    expect(parsePageRanges('1, 3, 5-7', 10)).toEqual([0, 2, 4, 5, 6]);
    expect(parsePageRanges('4', 10)).toEqual([3]);
    expect(parsePageRanges('2-2', 10)).toEqual([1]);
    expect(parsePageRanges('5, 1, 5', 10)).toEqual([0, 4]);
  });

  it('rejects empty, out-of-bounds and malformed ranges', () => {
    expect(() => parsePageRanges('', 5)).toThrowError(/Select at least one page/);
    expect(() => parsePageRanges('0', 5)).toThrowError(/Check the page range/);
    expect(() => parsePageRanges('9', 5)).toThrowError(/Check the page range/);
    expect(() => parsePageRanges('3-1', 5)).toThrowError(/Check the page range/);
    expect(() => parsePageRanges('abc', 5)).toThrowError(/Check the page range/);
  });

  it('formats ranges compactly', () => {
    expect(formatPageRanges([0, 1, 2, 4, 6, 7])).toBe('1-3, 5, 7-8');
    expect(formatPageRanges([3])).toBe('4');
  });
});

describe('extractPages', () => {
  it('keeps selected pages in document order', async () => {
    const source = await sixPages();
    const output = await extractPages(source, [4, 0, 2]);
    expect(output.pageCount).toBe(3);
    expect(await widths(output.bytes)).toEqual([100, 300, 500]);
    expect(output.notes[0]).toContain('1, 3, 5');
  });

  it('errors on an out-of-range page', async () => {
    const source = await sixPages();
    await expect(extractPages(source, [9])).rejects.toMatchObject({ code: 'INVALID_RANGE' });
  });

  it('errors when no pages are selected', async () => {
    const source = await sixPages();
    await expect(extractPages(source, [])).rejects.toMatchObject({ code: 'EMPTY_SELECTION' });
  });

  it('supports extracting from password-protected input', async () => {
    const { makeEncryptedPdf } = await import('./fixtures');
    const locked = await makeEncryptedPdf('pw', 3);
    await expect(extractPages(locked, [0])).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' });
    const output = await extractPages(locked, [0, 2], { password: 'pw' });
    expect(output.pageCount).toBe(2);
  });
});

describe('splitting', () => {
  it('creates one single-page PDF per selected page', async () => {
    const source = await sixPages();
    const parts = await splitToSinglePages(source, [0, 1, 2]);
    expect(parts).toHaveLength(3);
    expect(parts.map((part) => part.fileName)).toEqual(['page-01.pdf', 'page-02.pdf', 'page-03.pdf']);
    expect(await widths(parts[1]!.bytes)).toEqual([200]);
  });

  it('splits into chunks of N pages with a remainder', async () => {
    const source = await sixPages();
    const chunks = await splitIntoChunks(source, 4);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.pageCount).toBe(4);
    expect(chunks[1]?.pageCount).toBe(2);
    expect(chunks[0]?.fileName).toBe('part-01.pdf');
    expect(await widths(chunks[1]!.bytes)).toEqual([500, 600]);
  });

  it('validates the chunk size', async () => {
    const source = await sixPages();
    await expect(splitIntoChunks(source, 0)).rejects.toMatchObject({ code: 'INVALID_RANGE' });
  });
});
