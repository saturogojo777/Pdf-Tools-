// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '@/App';
import { createSamplePdf } from '@/engine/sample';
import { clearDocuments, saveDocument } from '@/lib/fileStore';

/**
 * Phase 4 — markup in the reader (draw-toggle model).
 *
 * Annotate mode must: pause scrolling, expose highlight vs ink, commit a mark from real pointer
 * events, undo it, and only offer saving once something is drawn.
 */

let docId = '';

beforeEach(async () => {
  localStorage.clear();
  window.location.hash = '/';
  await clearDocuments();
  const sample = await createSamplePdf('field-notes');
  const meta = await saveDocument({ name: 'Markup.pdf', bytes: sample.bytes, pageCount: 3, kind: 'input' });
  docId = meta.id;
});

async function openReader() {
  window.location.hash = `/reader?id=${docId}`;
  render(<App />);
  await waitFor(() => expect(screen.getByTestId('reader-screen')).toBeTruthy(), { timeout: 8000 });
  await waitFor(() => expect(screen.getByTestId('reader-page-badge').textContent).toMatch(/^1 \/ \d+$/), { timeout: 8000 });
}

function drawOnPage(pageIndex: number) {
  const layer = screen.getByTestId(`annotate-layer-${pageIndex}`);
  // jsdom has no layout engine, so give the overlay a real box (otherwise every ratio is 0/1).
  layer.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 300, height: 400, right: 300, bottom: 400, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  fireEvent.pointerDown(layer, { pointerId: 1, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(layer, { pointerId: 1, clientX: 40, clientY: 30 });
  fireEvent.pointerUp(layer, { pointerId: 1, clientX: 40, clientY: 30 });
}

describe('markup mode', () => {
  it('opens a toolbar, pauses scrolling and starts on highlight', async () => {
    await openReader();
    expect(screen.queryByTestId('reader-annotate-bar')).toBeNull();

    fireEvent.click(screen.getByTestId('reader-annotate'));
    await waitFor(() => expect(screen.getByTestId('reader-annotate-bar')).toBeTruthy());

    expect(screen.getByTestId('reader-page').getAttribute('data-annotating')).toBe('true');
    expect(screen.getByTestId('reader-tool-highlight').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('reader-tool-ink').getAttribute('aria-pressed')).toBe('false');
  });

  it('switches to freehand ink', async () => {
    await openReader();
    fireEvent.click(screen.getByTestId('reader-annotate'));
    fireEvent.click(screen.getByTestId('reader-tool-ink'));
    await waitFor(() => expect(screen.getByTestId('reader-tool-ink').getAttribute('aria-pressed')).toBe('true'));
    expect(screen.getByTestId('reader-tool-highlight').getAttribute('aria-pressed')).toBe('false');
  });

  it('commits a highlight from pointer events and can undo it', async () => {
    await openReader();
    fireEvent.click(screen.getByTestId('reader-annotate'));
    await waitFor(() => expect(screen.getByTestId('reader-annotate-bar')).toBeTruthy());

    expect(screen.getByTestId('reader-annotate-save').hasAttribute('disabled')).toBe(true);
    drawOnPage(0);
    await waitFor(() => expect(screen.getByTestId('annotate-mark-0-0')).toBeTruthy());
    expect(screen.getByTestId('reader-annotate-save').hasAttribute('disabled')).toBe(false);

    fireEvent.click(screen.getByTestId('reader-annotate-undo'));
    await waitFor(() => expect(screen.queryByTestId('annotate-mark-0-0')).toBeNull());
    expect(screen.getByTestId('reader-annotate-save').hasAttribute('disabled')).toBe(true);
  });

  it('offers both delivery modes once there is markup', async () => {
    await openReader();
    fireEvent.click(screen.getByTestId('reader-annotate'));
    await waitFor(() => expect(screen.getByTestId('reader-annotate-bar')).toBeTruthy());
    drawOnPage(0);
    await waitFor(() => expect(screen.getByTestId('annotate-mark-0-0')).toBeTruthy());

    fireEvent.click(screen.getByTestId('reader-annotate-save'));
    await waitFor(() => expect(screen.getByTestId('reader-save-markup-sheet')).toBeTruthy());
    expect(screen.getByTestId('reader-save-annotations')).toBeTruthy();
    expect(screen.getByTestId('reader-save-flatten')).toBeTruthy();
  });

  it('turning markup off restores scrolling', async () => {
    await openReader();
    fireEvent.click(screen.getByTestId('reader-annotate'));
    await waitFor(() => expect(screen.getByTestId('reader-annotate-bar')).toBeTruthy());
    fireEvent.click(screen.getByTestId('reader-annotate'));
    await waitFor(() => expect(screen.queryByTestId('reader-annotate-bar')).toBeNull());
    expect(screen.getByTestId('reader-page').getAttribute('data-annotating')).toBe('false');
  });
});
