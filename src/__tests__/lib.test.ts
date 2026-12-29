// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { clamp, formatBytes, formatDate, formatPercent, pluralize, shortName } from '@/lib/format';
import { clearDocuments, getDocumentBytes, listDocuments, saveDocument, storageUsage, deleteDocument } from '@/lib/fileStore';

describe('format helpers', () => {
  it('formats byte sizes with tabular precision', () => {
    expect(formatBytes(0)).toBe('0 B'); // was '0 KB' before the bug hunt
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1.00 KB');
    expect(formatBytes(1536)).toBe('1.50 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.00 MB');
    expect(formatBytes(120 * 1024 * 1024)).toBe('120 MB');
    expect(formatBytes(Number.NaN)).toBe('0 B'); // non-finite guard
  });

  it('formats percentages, plurals and relative dates', () => {
    expect(formatPercent(0.4567, 1)).toBe('0.5%');
    expect(pluralize(1, 'page')).toBe('1 page');
    expect(pluralize(3, 'page')).toBe('3 pages');
    expect(formatDate(Date.now())).toContain('Today');
    expect(clamp(9, 0, 4)).toBe(4);
    expect(shortName('short.pdf')).toBe('short.pdf');
    expect(shortName('a'.repeat(50) + '.pdf', 20)).toContain('…');
  });
});

describe('on-device document library', () => {
  beforeEach(async () => {
    await clearDocuments();
  });

  it('stores bytes in IndexedDB and lists metadata', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const meta = await saveDocument({ name: 'test.pdf', bytes, pageCount: 2, kind: 'input' });
    expect(meta.size).toBe(5);
    expect(meta.pageCount).toBe(2);

    const list = await listDocuments();
    expect(list).toHaveLength(1);
    expect(list[0]?.name).toBe('test.pdf');

    const read = await getDocumentBytes(meta.id);
    expect(read).not.toBeNull();
    expect(Array.from(read ?? [])).toEqual([1, 2, 3, 4, 5]);
  });

  it('de-duplicates identical imports instead of growing forever', async () => {
    const bytes = new Uint8Array([9, 9, 9]);
    const first = await saveDocument({ name: 'same.pdf', bytes, pageCount: 1, kind: 'input' });
    const second = await saveDocument({ name: 'same.pdf', bytes, pageCount: 1, kind: 'input' });
    expect(second.id).toBe(first.id);
    expect(await listDocuments()).toHaveLength(1);
  });

  it('deletes documents and reports usage', async () => {
    const meta = await saveDocument({ name: 'a.pdf', bytes: new Uint8Array(10), pageCount: 1, kind: 'output' });
    expect((await storageUsage()).bytes).toBe(10);
    await deleteDocument(meta.id);
    expect(await listDocuments()).toHaveLength(0);
    expect(await getDocumentBytes(meta.id)).toBeNull();
    expect((await storageUsage()).count).toBe(0);
  });
});
