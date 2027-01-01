// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

/**
 * B10 — persisted page thumbnails.
 *
 * The page grid used to re-render every visible page through pdf.js on every visit. These tests
 * pin the two halves of the fix: the store (page keys, stale sizes, LRU eviction, per-document
 * cleanup) and the components that read it (reader rail, pages grid, file rows).
 */

const renderer = vi.fn();

vi.mock('@/engine/render', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/render')>();
  return {
    ...actual,
    renderPageThumbnailUrl: (...args: unknown[]) => {
      renderer(...args);
      return Promise.reject(new Error('no canvas in jsdom'));
    },
  };
});

const { putThumb, getPageThumb, putPageThumb, deletePageThumbs, clearThumbs, PAGE_THUMB_LIMIT } = await import(
  '@/lib/thumbStore'
);
const { App } = await import('@/App');
const { FileRow } = await import('@/components/ui/FileRow');
const { inspectPdf } = await import('@/engine/inspect');
const { createSamplePdf } = await import('@/engine/sample');
const { clearDocuments, saveDocument } = await import('@/lib/fileStore');

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 0x00, 0x01]);

beforeEach(async () => {
  localStorage.clear();
  window.location.hash = '/';
  await clearDocuments();
  await clearThumbs();
  renderer.mockClear();
});

describe('page thumbnail store', () => {
  it('round-trips a page preview and keeps documents separate', async () => {
    await putPageThumb('doc-a', 3, { bytes: JPEG, width: 200, forSize: 1000 });
    await putPageThumb('doc-b', 3, { bytes: JPEG, width: 200, forSize: 1000 });
    expect((await getPageThumb('doc-a', 3))?.forSize).toBe(1000);
    expect(await getPageThumb('doc-a', 4)).toBeNull();
    await deletePageThumbs('doc-a');
    expect(await getPageThumb('doc-a', 3)).toBeNull();
    expect((await getPageThumb('doc-b', 3))?.forSize).toBe(1000);
  });

  it('evicts the oldest entries once the cap is reached', async () => {
    for (let index = 0; index < PAGE_THUMB_LIMIT + 5; index += 1) {
      await putPageThumb('doc', index, { bytes: JPEG, width: 200, forSize: 1000 });
    }
    expect(await getPageThumb('doc', 0)).toBeNull();
    expect(await getPageThumb('doc', 4)).toBeNull();
    expect(await getPageThumb('doc', PAGE_THUMB_LIMIT + 4)).toBeTruthy();
  });
});

describe('file rows use the saved preview', () => {
  it('renders the stored page-1 preview without asking pdf.js', async () => {
    await putThumb('doc-row', { bytes: JPEG, width: 200, forSize: 4096 });
    render(<FileRow name="Saved.pdf" meta="3 pages" docId="doc-row" docSize={4096} testId="row" />);
    await waitFor(() => expect(screen.getByTestId('row-thumb-cached')).toBeTruthy());
    expect(renderer).not.toHaveBeenCalled();
  });

  it('ignores a preview captured from different bytes', async () => {
    await putThumb('doc-row', { bytes: JPEG, width: 200, forSize: 999 });
    render(<FileRow name="Changed.pdf" meta="3 pages" docId="doc-row" docSize={4096} testId="row" />);
    await waitFor(() => expect(screen.queryByTestId('row-thumb-cached')).toBeNull());
  });
});

describe('reader page grid', () => {
  it('paints cached page previews and never re-renders them', async () => {
    const sample = await createSamplePdf('field-notes');
    const inspected = await inspectPdf(sample.bytes);
    const meta = await saveDocument({ name: 'Cache.pdf', bytes: sample.bytes, pageCount: inspected.pageCount, kind: 'input' });
    for (let page = 0; page < inspected.pageCount; page += 1) {
      await putPageThumb(meta.id, page, { bytes: JPEG, width: 200, forSize: sample.bytes.byteLength });
    }

    localStorage.setItem('pageforge.reader.v2', JSON.stringify({ scroll: false, night: false }));
    window.location.hash = `/reader?id=${meta.id}`;
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('reader-screen')).toBeTruthy(), { timeout: 8000 });

    // The rail shows a window of pages around the current one.
    await waitFor(() => expect(screen.getByTestId('reader-thumb-0-page-cached')).toBeTruthy(), { timeout: 8000 });
    expect(screen.getByTestId('reader-thumb-2-page-cached')).toBeTruthy();
    expect(screen.queryByTestId('reader-thumb-0-page-skeleton')).toBeNull();
    expect(renderer).not.toHaveBeenCalled();

    // The grid does not ask for a page it already has either.
    fireEvent.click(screen.getByTestId('reader-pages'));
    await waitFor(() => expect(screen.getByTestId('reader-page-thumb-3-cached')).toBeTruthy(), { timeout: 8000 });
    expect(renderer).not.toHaveBeenCalled();
  });
});
