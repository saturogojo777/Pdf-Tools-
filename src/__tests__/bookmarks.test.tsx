// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

/**
 * B2 — personal bookmarks.
 *
 * Two halves again: the on-device store (page order, dedupe, cap, per-document cleanup, tolerance of
 * corrupt storage) and the reader screen, driven the way a thumb drives it: mark the page you are on,
 * find it again in the sheet, jump with one tap, delete it, and still be there after the app restarts.
 */

const {
  addBookmark,
  listBookmarks,
  removeBookmark,
  clearBookmarks,
  countBookmarks,
  bookmarkFor,
  listAllBookmarks,
  bookmarkCounts,
} = await import('@/lib/bookmarks');
const { App } = await import('@/App');
const { inspectPdf } = await import('@/engine/inspect');
const { createSamplePdf } = await import('@/engine/sample');
const { clearDocuments, saveDocument } = await import('@/lib/fileStore');
const { clearThumbs } = await import('@/lib/thumbStore');

const STORAGE_KEY = 'pageforge.bookmarks.v1';

let docId = '';
let pageCount = 0;

beforeEach(async () => {
  localStorage.clear();
  window.location.hash = '/';
  await clearDocuments();
  await clearThumbs();
  const sample = await createSamplePdf('field-notes');
  const inspected = await inspectPdf(sample.bytes);
  pageCount = inspected.pageCount;
  const meta = await saveDocument({
    name: 'Bookmarks.pdf',
    bytes: sample.bytes,
    pageCount: inspected.pageCount,
    kind: 'input',
  });
  docId = meta.id;
  localStorage.setItem('pageforge.reader.v2', JSON.stringify({ scroll: false, night: false }));
});

/** Header actions stay disabled until the bytes are in memory, so wait for the badge first. */
async function openReader() {
  window.location.hash = `/reader?id=${docId}`;
  render(<App />);
  await waitFor(() => expect(screen.getByTestId('reader-screen')).toBeTruthy(), { timeout: 8000 });
  await waitFor(
    () => expect(screen.getByTestId('reader-page-badge').textContent).toMatch(/^1 \/ [1-9]\d*$/),
    { timeout: 8000 },
  );
}

async function openBookmarks() {
  await waitFor(
    () => expect((screen.getByTestId('reader-bookmarks') as HTMLButtonElement).disabled).toBe(false),
    { timeout: 8000 },
  );
  fireEvent.click(screen.getByTestId('reader-bookmarks'));
  await waitFor(() => expect(screen.getByTestId('reader-bookmarks-sheet')).toBeTruthy());
}

describe('bookmark store', () => {
  it('orders by page, renames instead of duplicating, and labels unnamed spots', () => {
    addBookmark('doc-a', 12);
    addBookmark('doc-a', 3, '  Chapter   two  ');
    const list = listBookmarks('doc-a');
    expect(list.map((entry) => entry.page)).toEqual([3, 12]);
    expect(list[0]?.label).toBe('Chapter two');
    expect(list[1]?.label).toBe('Page 12');

    addBookmark('doc-a', 12, 'The appendix');
    const renamed = listBookmarks('doc-a');
    expect(renamed).toHaveLength(2);
    expect(bookmarkFor('doc-a', 12)?.label).toBe('The appendix');
    expect(countBookmarks('doc-a')).toBe(2);
    // Documents never share bookmarks.
    expect(listBookmarks('doc-b')).toEqual([]);
  });

  it('refuses nonsense and clamps a label to something readable', () => {
    expect(addBookmark('', 4)).toBeNull();
    expect(addBookmark('doc-a', 0)).toBeNull();
    const long = addBookmark('doc-a', 2, 'x'.repeat(200));
    expect(long?.label.length).toBe(80);
    expect(bookmarkFor('doc-a', 2)?.label).not.toMatch(/\n/);
  });

  it('keeps at most sixty bookmarks per document', () => {
    for (let page = 1; page <= 65; page += 1) addBookmark('doc-kept', page);
    const list = listBookmarks('doc-kept');
    expect(list).toHaveLength(60);
    expect(list.some((entry) => entry.page === 65)).toBe(true);
    expect(list.some((entry) => entry.page === 1)).toBe(false);
  });

  it('lists every document\'s marks newest first and counts them in one read', () => {
    addBookmark('doc-a', 2, 'A two');
    addBookmark('doc-b', 7, 'B seven');
    addBookmark('doc-a', 5, 'A five');

    const all = listAllBookmarks();
    expect(all).toHaveLength(3);
    expect(all.every((entry) => typeof entry.docId === 'string' && entry.docId.length > 0)).toBe(true);
    expect(all[0]?.label).toBe('A five');

    expect(bookmarkCounts(['doc-a', 'doc-b', 'doc-empty'])).toEqual({ 'doc-a': 2, 'doc-b': 1 });
  });

  it('removes one bookmark, clears one document, and survives corrupt storage', () => {
    const first = addBookmark('doc-a', 2);
    addBookmark('doc-a', 9);
    addBookmark('doc-b', 4);
    expect(first).not.toBeNull();

    removeBookmark('doc-a', first!.id);
    expect(listBookmarks('doc-a').map((entry) => entry.page)).toEqual([9]);

    clearBookmarks('doc-a');
    expect(listBookmarks('doc-a')).toEqual([]);
    expect(listBookmarks('doc-b')).toHaveLength(1);

    localStorage.setItem(STORAGE_KEY, '{ not json');
    expect(listBookmarks('doc-b')).toEqual([]);
    expect(addBookmark('doc-c', 1)?.page).toBe(1);
  });
});

describe('reader bookmarks', () => {
  it('marks the current page, jumps back to it, and deletes it', async () => {
    await openReader();
    await openBookmarks();

    // Empty state first, so the sheet never looks broken on a fresh document.
    expect(screen.getByTestId('reader-bookmarks-empty')).toBeTruthy();
    expect(screen.getByTestId('reader-bookmarks-summary').textContent).toContain('Nothing saved');

    fireEvent.change(screen.getByTestId('reader-bookmark-label'), {
      target: { value: 'Where the argument starts' },
    });
    fireEvent.click(screen.getByTestId('reader-bookmark-add'));

    await waitFor(() => expect(screen.getByTestId('reader-bookmark-0')).toBeTruthy());
    expect(screen.getByTestId('reader-bookmark-0').textContent).toContain('Where the argument starts');
    expect(screen.getByTestId('reader-bookmarks-summary').textContent).toContain('1 bookmark');
    expect(screen.queryByTestId('reader-bookmarks-empty')).toBeNull();

    // Bookmark page 3 as well, then walk back to page 1 and use the sheet to return.
    fireEvent.click(screen.getByTestId('reader-bookmarks-close'));
    fireEvent.click(screen.getByTestId('reader-next'));
    fireEvent.click(screen.getByTestId('reader-next'));
    await waitFor(() =>
      expect(screen.getByTestId('reader-page-badge').textContent).toMatch(/^3 \/ \d+$/),
    );
    await openBookmarks();
    fireEvent.change(screen.getByTestId('reader-bookmark-label'), {
      target: { value: 'Chapter two' },
    });
    fireEvent.click(screen.getByTestId('reader-bookmark-add'));
    await waitFor(() => expect(screen.getByTestId('reader-bookmark-1')).toBeTruthy());

    fireEvent.click(screen.getByTestId('reader-prev'));
    fireEvent.click(screen.getByTestId('reader-prev'));
    await waitFor(() =>
      expect(screen.getByTestId('reader-page-badge').textContent).toMatch(/^1 \/ \d+$/),
    );
    await openBookmarks();
    fireEvent.click(screen.getByTestId('reader-bookmark-1'));
    await waitFor(() =>
      expect(screen.getByTestId('reader-page-badge').textContent).toMatch(/^3 \/ \d+$/),
    );
    expect(screen.queryByTestId('reader-bookmarks-sheet')).toBeNull();

    // Delete the first one and the list shrinks to the chapter mark.
    await openBookmarks();
    fireEvent.click(screen.getByTestId('reader-bookmark-delete-0'));
    await waitFor(() => expect(screen.queryByTestId('reader-bookmark-1')).toBeNull());
    expect(screen.getByTestId('reader-bookmark-0').textContent).toContain('Chapter two');
    expect(listBookmarks(docId).map((entry) => entry.page)).toEqual([3]);
  });

  it('keeps bookmarks after the reader is closed and reopened', async () => {
    await openReader();
    await openBookmarks();
    fireEvent.change(screen.getByTestId('reader-bookmark-label'), {
      target: { value: 'Come back here' },
    });
    fireEvent.click(screen.getByTestId('reader-bookmark-add'));
    await waitFor(() => expect(screen.getByTestId('reader-bookmark-0')).toBeTruthy());

    // Back to the library, then open the same document again: the mark is still listed.
    window.location.hash = '/files';
    await waitFor(() => expect(screen.getByTestId('files-screen')).toBeTruthy(), { timeout: 8000 });
    window.location.hash = `/reader?id=${docId}`;
    await waitFor(() => expect(screen.getByTestId('reader-screen')).toBeTruthy(), { timeout: 8000 });
    await openBookmarks();
    expect(screen.getByTestId('reader-bookmark-0').textContent).toContain('Come back here');
    expect(screen.getByTestId('reader-bookmarks').getAttribute('aria-label')).toBe('Bookmarks (1)');
  });

  it('is not confused by a bookmark on a page past the end of the document', async () => {
    addBookmark(docId, 999, 'Past the end');
    await openReader();
    await openBookmarks();
    expect(screen.getByTestId('reader-bookmark-0').textContent).toContain('Past the end');
    fireEvent.click(screen.getByTestId('reader-bookmark-0'));
    await waitFor(() =>
      expect(screen.getByTestId('reader-page-badge').textContent).toMatch(
        new RegExp(`^${pageCount} / ${pageCount}$`),
      ),
    );
  });
});

describe('document cleanup', () => {
  it('drops the bookmarks when the document is deleted', async () => {
    addBookmark(docId, 4, 'Will go away');
    window.location.hash = '/files';
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('files-screen')).toBeTruthy(), { timeout: 8000 });
    await waitFor(() => expect(screen.getByLabelText(/Delete Bookmarks\.pdf/)).toBeTruthy(), {
      timeout: 8000,
    });
    fireEvent.click(screen.getByLabelText(/Delete Bookmarks\.pdf/));
    await waitFor(() => expect(screen.getByTestId('file-delete-sheet')).toBeTruthy());
    fireEvent.click(screen.getByTestId('file-delete-confirm'));
    await waitFor(() => expect(screen.queryByLabelText(/Delete Bookmarks\.pdf/)).toBeNull(), {
      timeout: 8000,
    });
    expect(listBookmarks(docId)).toEqual([]);
  });
});
