import { describe, expect, it } from 'vitest';
import { comparePdfs } from '../compare';
import { describeSearch, findMatches } from '../textSearch';
import { makePdf } from './fixtures';

describe('comparePdfs', () => {
  it('detects byte-identical files', async () => {
    const bytes = await makePdf([{}], 'Same');
    const result = await comparePdfs(bytes, bytes);
    expect(result.identical).toBe(true);
    expect(result.changed).toBe(0);
    expect(result.report).toContain('byte-identical');
  });

  it('reports added and removed pages by index', async () => {
    const a = await makePdf([{}, {}]);
    const b = await makePdf([{}, {}, {}]);
    const result = await comparePdfs(a, b);

    expect(result.pagesA).toBe(2);
    expect(result.pagesB).toBe(3);
    expect(result.added).toBe(1);
    expect(result.removed).toBe(0);
    expect(result.rows.map((row) => row.status)).toEqual(['same', 'same', 'added']);
    expect(result.identical).toBe(false);
  });

  it('flags pages whose size changed', async () => {
    const a = await makePdf([{ width: 300, height: 400 }]);
    const b = await makePdf([{ width: 400, height: 400 }]);
    const result = await comparePdfs(a, b);
    expect(result.changed).toBe(1);
    expect(result.rows[0]?.sizeA).toBe('300×400');
    expect(result.rows[0]?.sizeB).toBe('400×400');
  });

  it('compares text when a reader is provided', async () => {
    const a = await makePdf([{}, {}]);
    const b = await makePdf([{}, {}]);
    const texts: Record<string, string[]> = {
      a: ['first page words', 'second page words'],
      b: ['first page words', 'second page changed'],
    };
    const result = await comparePdfs(a, b, {
      readText: async (bytes, index) => (bytes === a ? texts.a?.[index] ?? '' : texts.b?.[index] ?? ''),
    });

    expect(result.textCompared).toBe(true);
    expect(result.changed).toBe(1);
    expect(result.rows[1]?.status).toBe('changed');
    expect(result.rows[0]?.status).toBe('same');
    expect(result.rows[0]?.wordsA).toBe(3);
  });

  it('writes a tab-separated report for every page', async () => {
    const a = await makePdf([{}, {}]);
    const b = await makePdf([{ width: 320, height: 480 }, {}]);
    const result = await comparePdfs(a, b);
    const lines = result.report.split('\n');
    expect(lines[0]).toContain('PageForge');
    expect(result.report).toMatch(/page\tstatus\tsizeA\tsizeB/);
    expect(lines.filter((line) => /^\d+\t/.test(line))).toHaveLength(2);
  });

  it('refuses a broken document', async () => {
    const ok = await makePdf([{}]);
    await expect(comparePdfs(ok, new TextEncoder().encode('%PDF-1.7 broken'))).rejects.toMatchObject({
      code: 'CORRUPTED',
    });
  });
});

describe('findMatches', () => {
  const pages = [
    { page: 1, text: 'The invoice total is due today. Invoice number 42.' },
    { page: 2, text: 'No mention here.' },
    { page: 3, text: 'Last page mentions the invoice once.' },
  ];

  it('finds matches case-insensitively across pages', () => {
    const outcome = findMatches(pages, 'invoice');
    expect(outcome.total).toBe(3);
    expect(outcome.perPage).toEqual([
      { page: 1, count: 2 },
      { page: 3, count: 1 },
    ]);
    expect(outcome.matches[0]?.page).toBe(1);
    expect(describeSearch(outcome)).toBe('3 matches on 2 pages');
  });

  it('is case-sensitive when asked', () => {
    expect(findMatches(pages, 'INVOICE', { caseSensitive: true }).total).toBe(0);
    // Only "Invoice number 42" is capitalised; the other two hits are lowercase.
    expect(findMatches(pages, 'Invoice', { caseSensitive: true }).total).toBe(1);
  });

  it('supports whole-word search', () => {
    const outcome = findMatches([{ page: 1, text: 'invoices invoice invoiced' }], 'invoice', { wholeWord: true });
    expect(outcome.total).toBe(1);
    expect(outcome.matches[0]?.match).toBe('invoice');
  });

  it('builds a snippet with context around the hit', () => {
    const outcome = findMatches([{ page: 1, text: `${'a'.repeat(80)} needle ${'b'.repeat(80)}` }], 'needle');
    const match = outcome.matches[0]!;
    expect(match.before.startsWith('…')).toBe(true);
    expect(match.after.endsWith('…')).toBe(true);
    expect(match.snippet).toContain('needle');
  });

  it('treats regex characters as plain text', () => {
    expect(findMatches([{ page: 1, text: 'Total (net) = 10€' }], '(net)').total).toBe(1);
    expect(findMatches([{ page: 1, text: 'a.b' }], '.').total).toBe(1);
  });

  it('respects the result cap and says so', () => {
    const outcome = findMatches([{ page: 1, text: 'x '.repeat(50) }], 'x', { limit: 10 });
    expect(outcome.matches).toHaveLength(10);
    expect(outcome.total).toBe(50);
    expect(outcome.truncated).toBe(true);
  });

  it('returns nothing for an empty query', () => {
    expect(findMatches(pages, '   ').total).toBe(0);
    expect(describeSearch(findMatches(pages, ''))).toBe('No matches');
  });
});
