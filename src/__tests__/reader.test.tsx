// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '@/App';
import { inspectPdf } from '@/engine/inspect';
import { createSamplePdf } from '@/engine/sample';
import { clearDocuments, saveDocument } from '@/lib/fileStore';
import { saveProgress } from '@/lib/progress';

let docId = '';
let pageCount = 0;

const openReader = async (id: string, page?: number) => {
  window.location.hash = `/reader?id=${id}${page ? `&page=${page}` : ''}`;
  render(<App />);
  await waitFor(() => expect(screen.getByTestId('reader-screen')).toBeTruthy(), { timeout: 8000 });
};

beforeEach(async () => {
  localStorage.clear();
  document.documentElement.dataset.theme = 'dark';
  window.location.hash = '/';
  await clearDocuments();
  const sample = await createSamplePdf('field-notes');
  const inspected = await inspectPdf(sample.bytes);
  pageCount = inspected.pageCount;
  const meta = await saveDocument({
    name: 'Reader Fixture.pdf',
    bytes: sample.bytes,
    pageCount: inspected.pageCount,
    kind: 'input',
  });
  docId = meta.id;
});

describe('reader (approved option N)', () => {
  it('heads the document with pages, size and locality', async () => {
    await openReader(docId);
    await waitFor(() => expect(screen.getByTestId('reader-header').textContent).toContain(`${pageCount} pages`), {
      timeout: 8000,
    });
    expect(screen.getByTestId('reader-header').textContent).toContain('local');
  });

  it('shows a page badge, page rail and the persistent toolbar', async () => {
    await openReader(docId);
    await waitFor(() => expect(screen.getByTestId('reader-page-badge').textContent).toBe(`1 / ${pageCount}`));
    expect(screen.getByTestId('reader-thumbs')).toBeTruthy();
    expect(screen.getByTestId('reader-thumb-0')).toBeTruthy();
    expect(screen.getByTestId('reader-thumb-2')).toBeTruthy();
    for (const id of ['reader-prev', 'reader-next', 'reader-scrubber', 'reader-zoom-out', 'reader-zoom-in', 'reader-fit', 'reader-pages']) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
  });

  it('jumps through the page grid sheet and updates the badge', async () => {
    await openReader(docId);
    await waitFor(() => expect(screen.getByTestId('reader-pages').hasAttribute('disabled')).toBe(false), { timeout: 8000 });
    fireEvent.click(screen.getByTestId('reader-pages'));
    await waitFor(() => expect(screen.getByTestId('reader-pages-grid')).toBeTruthy());
    fireEvent.click(screen.getByTestId('reader-page-thumb-2'));
    await waitFor(() => expect(screen.getByTestId('reader-page-badge').textContent).toBe(`3 / ${pageCount}`));
    expect(screen.getByTestId('reader-page-indicator').textContent).toContain(`3 / ${pageCount}`);
  });

  it('jumps from the thumbnail rail', async () => {
    await openReader(docId);
    await waitFor(() => expect(screen.getByTestId('reader-thumb-1')).toBeTruthy());
    fireEvent.click(screen.getByTestId('reader-thumb-1'));
    await waitFor(() => expect(screen.getByTestId('reader-page-badge').textContent).toBe(`2 / ${pageCount}`));
  });

  it('reopens at the stored page and says so, then hides the note after moving', async () => {
    saveProgress(docId, 2, pageCount);
    await openReader(docId);
    await waitFor(() => expect(screen.getByTestId('reader-resumed')).toBeTruthy(), { timeout: 8000 });
    expect(screen.getByTestId('reader-page-badge').textContent).toBe(`2 / ${pageCount}`);

    fireEvent.click(screen.getByTestId('reader-next'));
    await waitFor(() => expect(screen.queryByTestId('reader-resumed')).toBeNull());
    expect(screen.getByTestId('reader-page-badge').textContent).toBe(`3 / ${pageCount}`);
  });

  it('honours an explicit ?page= link over the stored position', async () => {
    saveProgress(docId, pageCount, pageCount);
    await openReader(docId, 1);
    await waitFor(() => expect(screen.getByTestId('reader-page-badge').textContent).toBe(`1 / ${pageCount}`), { timeout: 8000 });
    expect(screen.queryByTestId('reader-resumed')).toBeNull();
  });
});
