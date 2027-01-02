// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

/**
 * B3 — drag selection and text notes, driven the way a phone drives it: arm the note tool, drag
 * across two text runs, type a comment, save it, then reach it again from its pin.
 */

vi.mock('@/engine/render', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/render')>();
  return {
    ...actual,
    // The pdf.js worker cannot run in jsdom, so the text boxes are handed over directly.
    getPageTextBoxes: vi.fn(async () => [
      { text: 'The quick brown fox', x: 0.1, y: 0.1, width: 0.3, height: 0.025 },
      { text: 'jumps over the lazy dog', x: 0.1, y: 0.14, width: 0.4, height: 0.025 },
    ]),
  };
});

const { App } = await import('@/App');
const { inspectPdf } = await import('@/engine/inspect');
const { createSamplePdf } = await import('@/engine/sample');
const { clearDocuments, saveDocument } = await import('@/lib/fileStore');

let docId = '';
const RECT = {
  left: 0,
  top: 0,
  width: 400,
  height: 560,
  right: 400,
  bottom: 560,
  x: 0,
  y: 0,
  toJSON: () => ({}),
} as DOMRect;

beforeEach(async () => {
  localStorage.clear();
  window.location.hash = '/';
  await clearDocuments();
  HTMLElement.prototype.getBoundingClientRect = () => RECT;
  const sample = await createSamplePdf('field-notes');
  const inspected = await inspectPdf(sample.bytes);
  const meta = await saveDocument({ name: 'Notes.pdf', bytes: sample.bytes, pageCount: inspected.pageCount, kind: 'input' });
  docId = meta.id;
  localStorage.setItem('pageforge.reader.v2', JSON.stringify({ scroll: false, night: false }));
});

/**
 * The header's actions are disabled until the document bytes are in memory, so a click that lands
 * too early is silently swallowed by the disabled button. That made this file flaky only when the
 * machine was busy: wait for the badge to carry a real page count first, the way the other reader
 * suites do.
 */
async function waitForDocument() {
  await waitFor(() => expect(screen.getByTestId('reader-screen')).toBeTruthy(), { timeout: 8000 });
  await waitFor(
    () => expect(screen.getByTestId('reader-page-badge').textContent).toMatch(/^1 \/ [1-9]\d*$/),
    { timeout: 8000 },
  );
  await waitFor(
    () => expect((screen.getByTestId('reader-annotate') as HTMLButtonElement).disabled).toBe(false),
    { timeout: 8000 },
  );
}

async function openMarkupNote() {
  window.location.hash = `/reader?id=${docId}`;
  render(<App />);
  await waitForDocument();
  fireEvent.click(screen.getByTestId('reader-annotate'));
  await waitFor(() => expect(screen.getByTestId('reader-annotate-bar')).toBeTruthy());
  fireEvent.click(screen.getByTestId('reader-tool-note'));
  await waitFor(() => expect(screen.getByTestId('reader-text-layer-0')).toBeTruthy(), { timeout: 8000 });
}

describe('text notes in the reader', () => {
  it('selects a drag across two runs and saves a note', async () => {
    await openMarkupNote();
    const layer = screen.getByTestId('reader-text-layer-0');

    fireEvent.pointerDown(layer, { clientX: 60, clientY: 60, pointerId: 1 });
    fireEvent.pointerMove(layer, { clientX: 60, clientY: 90, pointerId: 1 });
    expect(screen.getByTestId('reader-selection-box-0')).toBeTruthy();
    fireEvent.pointerUp(layer, { clientX: 60, clientY: 90, pointerId: 1 });

    await waitFor(() => expect(screen.getByTestId('reader-note-sheet')).toBeTruthy());
    expect(screen.getByTestId('reader-note-quote').textContent).toBe('The quick brown fox jumps over the lazy dog');

    const input = screen.getByTestId('reader-note-input') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'Ask about this sentence' } });
    fireEvent.click(screen.getByTestId('reader-note-save'));

    await waitFor(() => expect(screen.queryByTestId('reader-note-sheet')).toBeNull());
    expect(screen.getByTestId('reader-annotate-save').textContent).toContain('1');
    expect(screen.getByTestId('reader-note-pin-0')).toBeTruthy();
  });

  it('opens the saved note from its pin and deletes it', async () => {
    await openMarkupNote();
    const layer = screen.getByTestId('reader-text-layer-0');
    fireEvent.pointerDown(layer, { clientX: 60, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(layer, { clientX: 60, clientY: 60, pointerId: 1 });
    await waitFor(() => expect(screen.getByTestId('reader-note-sheet')).toBeTruthy());
    fireEvent.change(screen.getByTestId('reader-note-input'), { target: { value: 'Remember this' } });
    fireEvent.click(screen.getByTestId('reader-note-save'));
    await waitFor(() => expect(screen.getByTestId('reader-note-pin-0')).toBeTruthy());

    fireEvent.click(screen.getByTestId('reader-note-pin-0'));
    await waitFor(() => expect(screen.getByTestId('reader-note-body').textContent).toContain('Remember this'));
    fireEvent.click(screen.getByTestId('reader-note-delete'));
    await waitFor(() => expect(screen.queryByTestId('reader-note-pin-0')).toBeNull());
  });

  it('cannot save an empty note', async () => {
    await openMarkupNote();
    const layer = screen.getByTestId('reader-text-layer-0');
    fireEvent.pointerDown(layer, { clientX: 60, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(layer, { clientX: 60, clientY: 60, pointerId: 1 });
    await waitFor(() => expect(screen.getByTestId('reader-note-sheet')).toBeTruthy());
    expect(screen.getByTestId('reader-note-save').hasAttribute('disabled')).toBe(true);
  });

  it('leaves continuous scroll when the note tool is armed', async () => {
    localStorage.setItem('pageforge.reader.v2', JSON.stringify({ scroll: true, night: false }));
    window.location.hash = `/reader?id=${docId}`;
    render(<App />);
    await waitForDocument();
    fireEvent.click(screen.getByTestId('reader-annotate'));
    fireEvent.click(screen.getByTestId('reader-tool-note'));
    await waitFor(() => expect(screen.getByText(/One page at a time/i)).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('reader-text-layer-0')).toBeTruthy(), { timeout: 8000 });
  });
});
