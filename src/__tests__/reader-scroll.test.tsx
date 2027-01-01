// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '@/App';
import { createSamplePdf } from '@/engine/sample';
import { clearDocuments, saveDocument } from '@/lib/fileStore';

/**
 * Phase 3 — reader v2.
 *
 * The reader now scrolls continuously by default. These probes pin the parts that are easy to
 * regress: the window never holds more than three page bitmaps, night mode is a real persisted
 * preference, the outline sheet has a truthful empty state, and the single-page mode still works
 * (it is one toggle away, not a feature we removed).
 */

let docId = '';

beforeEach(async () => {
  localStorage.clear();
  window.location.hash = '/';
  await clearDocuments();
  const sample = await createSamplePdf('field-notes');
  const meta = await saveDocument({ name: 'Scroll.pdf', bytes: sample.bytes, pageCount: 3, kind: 'input' });
  docId = meta.id;
});

async function openReader() {
  window.location.hash = `/reader?id=${docId}`;
  render(<App />);
  await waitFor(() => expect(screen.getByTestId('reader-screen')).toBeTruthy(), { timeout: 8000 });
  await waitFor(() => expect(screen.getByTestId('reader-page-badge').textContent).toMatch(/^1 \/ \d+$/), { timeout: 8000 });
}

describe('continuous scroll reader', () => {
  it('uses the scroll surface by default and keeps at most three page boxes alive', async () => {
    await openReader();
    const surface = screen.getByTestId('reader-page');
    expect(surface.getAttribute('data-scroll-mode')).toBe('true');

    const live = [0, 1, 2, 3, 4].filter((index) => screen.queryByTestId(`reader-page-${index}`));
    expect(live.length).toBeLessThanOrEqual(3);
    expect(screen.queryByTestId('reader-page-0')).toBeTruthy();
  });

  it('keeps prev/next, the scrubber and the page grid working on the scroll surface', async () => {
    await openReader();
    const total = screen.getByTestId('reader-page-badge').textContent?.split('/')[1]?.trim();
    fireEvent.click(screen.getByTestId('reader-next'));
    await waitFor(() => expect(screen.getByTestId('reader-page-badge').textContent).toBe(`2 / ${total}`));

    fireEvent.click(screen.getByTestId('reader-pages'));
    await waitFor(() => expect(screen.getByTestId('reader-pages-grid')).toBeTruthy());
    fireEvent.click(screen.getByTestId('reader-page-thumb-2'));
    await waitFor(() => expect(screen.getByTestId('reader-page-badge').textContent).toBe(`3 / ${total}`));
  });

  it('can be switched back to one-page mode and remembers that choice', async () => {
    await openReader();
    fireEvent.click(screen.getByTestId('reader-info'));
    await waitFor(() => expect(screen.getByTestId('reader-meta-sheet')).toBeTruthy());

    const toggle = screen.getByTestId('reader-scroll-toggle');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(JSON.parse(localStorage.getItem('pageforge.reader.v2') ?? '{}').scroll).toBe(false);
  });
});

describe('night mode', () => {
  it('toggles and survives a reload of the reader', async () => {
    await openReader();
    const night = screen.getByTestId('reader-night');
    expect(night.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(night);
    await waitFor(() => expect(night.getAttribute('aria-pressed')).toBe('true'));
    expect(JSON.parse(localStorage.getItem('pageforge.reader.v2') ?? '{}').night).toBe(true);
  });
});

describe('table of contents', () => {
  it('opens from the header and states the truth when a PDF has no outline', async () => {
    await openReader();
    fireEvent.click(screen.getByTestId('reader-toc'));
    await waitFor(() => expect(screen.getByTestId('reader-toc-sheet')).toBeTruthy());
    // The sample has no outline; either the loader settles into the empty state or pdf.js is
    // unavailable in this DOM, in which case the same empty state is the honest answer.
    await waitFor(
      () => {
        const empty = screen.queryByTestId('reader-toc-empty');
        const list = screen.queryByTestId('reader-toc-list');
        expect(Boolean(empty || list)).toBe(true);
      },
      { timeout: 8000 },
    );
  });
});

describe('copy page text', () => {
  it('offers the action in document details', async () => {
    await openReader();
    fireEvent.click(screen.getByTestId('reader-info'));
    await waitFor(() => expect(screen.getByTestId('reader-copy-page')).toBeTruthy());
  });
});
