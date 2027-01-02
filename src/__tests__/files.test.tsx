// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '@/App';
import { createSamplePdf } from '@/engine/sample';
import { clearDocuments, saveDocument } from '@/lib/fileStore';
import { addBookmark } from '@/lib/bookmarks';

const seed = async () => {
  const sample = await createSamplePdf('field-notes');
  await saveDocument({ name: 'Alpha Notes.pdf', bytes: sample.bytes, pageCount: 2, kind: 'input' });
  await saveDocument({ name: 'Zebra Export.pdf', bytes: sample.bytes, pageCount: 1, kind: 'output' });
};

const row = (name: string) => new RegExp(`^${name.replace(/\./g, '\\.')}\\. `);

const renderFiles = async () => {
  window.location.hash = '/files';
  render(<App />);
  await waitFor(() => expect(screen.getByTestId('files-screen')).toBeTruthy(), { timeout: 5000 });
};

beforeEach(async () => {
  localStorage.clear();
  document.documentElement.dataset.theme = 'dark';
  window.location.hash = '/';
  await clearDocuments();
});

describe('files library (approved option I)', () => {
  it('keeps the lean header: live count, search field, one storage line', async () => {
    await renderFiles();
    await waitFor(() => expect(screen.getByTestId('files-count').textContent).toContain('0 files'));
    expect(screen.getByTestId('files-search')).toBeTruthy();
    expect(screen.getByTestId('files-storage').textContent).toContain('On-device storage');
    expect(screen.getByTestId('files-add')).toBeTruthy();
    expect(screen.getByTestId('files-add-input')).toBeTruthy();
  });

  it('lists stored documents with a real row and delete affordance', async () => {
    await seed();
    await renderFiles();
    await waitFor(() => expect(screen.getByTestId('files-count').textContent).toContain('2 files'), {
      timeout: 5000,
    });
    await waitFor(() => expect(screen.getByLabelText(row('Alpha Notes.pdf'))).toBeTruthy());
    expect(screen.getByLabelText(/Delete Alpha Notes\.pdf/)).toBeTruthy();
  });

  it('searches by file name and explains an empty match', async () => {
    await seed();
    await renderFiles();
    await waitFor(() => expect(screen.getByLabelText(row('Alpha Notes.pdf'))).toBeTruthy(), { timeout: 5000 });

    fireEvent.change(screen.getByTestId('files-search'), { target: { value: 'zebra' } });
    await waitFor(() => expect(screen.queryByLabelText(row('Alpha Notes.pdf'))).toBeNull());
    expect(screen.getByLabelText(row('Zebra Export.pdf'))).toBeTruthy();

    fireEvent.change(screen.getByTestId('files-search'), { target: { value: 'nothing-here' } });
    await waitFor(() => expect(screen.getByTestId('files-empty')).toBeTruthy());
    expect(screen.getByTestId('files-empty').textContent).toContain('nothing-here');

    fireEvent.click(screen.getByTestId('files-clear-search'));
    await waitFor(() => expect(screen.getByLabelText(row('Alpha Notes.pdf'))).toBeTruthy());
  });

  it('filters to files created here and cycles the sort label', async () => {
    await seed();
    await renderFiles();
    await waitFor(() => expect(screen.getByTestId('files-count').textContent).toContain('2 files'), {
      timeout: 5000,
    });

    fireEvent.click(screen.getByTestId('files-filter-outputs'));
    await waitFor(() => expect(screen.queryByLabelText(row('Alpha Notes.pdf'))).toBeNull());
    expect(screen.getByLabelText(row('Zebra Export.pdf'))).toBeTruthy();

    expect(screen.getByTestId('files-sort').textContent).toContain('Newest');
    fireEvent.click(screen.getByTestId('files-sort'));
    await waitFor(() => expect(screen.getByTestId('files-sort').textContent).toContain('Name'));
    fireEvent.click(screen.getByTestId('files-sort'));
    await waitFor(() => expect(screen.getByTestId('files-sort').textContent).toContain('Size'));
    fireEvent.click(screen.getByTestId('files-sort'));
    await waitFor(() => expect(screen.getByTestId('files-sort').textContent).toContain('Newest'));
  });

  it('deletes through the confirmation sheet', async () => {
    await seed();
    await renderFiles();
    await waitFor(() => expect(screen.getByLabelText('Delete Zebra Export.pdf')).toBeTruthy(), { timeout: 5000 });

    fireEvent.click(screen.getByLabelText(/Delete Zebra Export\.pdf/));
    await waitFor(() => expect(screen.getByTestId('file-delete-sheet')).toBeTruthy());
    fireEvent.click(screen.getByTestId('file-delete-confirm'));
    await waitFor(() => expect(screen.queryByLabelText(row('Zebra Export.pdf'))).toBeNull(), { timeout: 5000 });
  });

  it('shows how many bookmarks a document carries', async () => {
    const sample = await createSamplePdf('field-notes');
    const meta = await saveDocument({
      name: 'Marked Notes.pdf',
      bytes: sample.bytes,
      pageCount: 2,
      kind: 'input',
    });
    await saveDocument({ name: 'Plain Export.pdf', bytes: sample.bytes, pageCount: 1, kind: 'output' });
    addBookmark(meta.id, 1, 'Intro');
    addBookmark(meta.id, 2, 'Summary');

    await renderFiles();
    await waitFor(() => expect(screen.getByLabelText(row('Marked Notes.pdf'))).toBeTruthy(), {
      timeout: 5000,
    });
    expect(screen.getByLabelText(row('Marked Notes.pdf')).textContent).toContain('2 bookmarks');
    // A document with no marks says nothing about them.
    expect(screen.getByLabelText(row('Plain Export.pdf')).textContent).not.toContain('bookmark');
  });
});
