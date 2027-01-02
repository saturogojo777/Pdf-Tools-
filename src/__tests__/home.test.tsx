// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '@/App';
import { TOOLS } from '@/tools/registry';
import { addBookmark } from '@/lib/bookmarks';
import { inspectPdf } from '@/engine/inspect';
import { createSamplePdf } from '@/engine/sample';
import { clearDocuments, saveDocument } from '@/lib/fileStore';

const renderApp = async (hash = '/') => {
  window.location.hash = hash;
  const view = render(<App />);
  await waitFor(() => expect(screen.getByTestId('app-shell')).toBeTruthy());
  return view;
};

beforeEach(async () => {
  localStorage.clear();
  document.documentElement.dataset.theme = 'dark';
  window.location.hash = '/';
  await clearDocuments();
});

describe('home (approved option C)', () => {
  it('shows search, chips, tools and the pinned import action', async () => {
    await renderApp('/');

    expect(screen.getByTestId('home-search')).toBeTruthy();
    expect(screen.getByTestId('home-chip-all').textContent).toContain(String(TOOLS.length));
    expect(screen.getByTestId('home-chip-compress')).toBeTruthy();
    expect(screen.getByTestId('home-quick-tools')).toBeTruthy();
    expect(screen.getByTestId('home-import')).toBeTruthy();
    // The old stale "Ten tools" copy is gone: the count follows the registry.
    expect(screen.getByTestId('home-search').getAttribute('placeholder')).toContain(String(TOOLS.length));
  });

  it('filters tools by the search field and reports an honest empty result', async () => {
    await renderApp('/');
    const search = screen.getByTestId('home-search') as HTMLInputElement;

    fireEvent.change(search, { target: { value: 'compress' } });
    await waitFor(() => expect(screen.getByTestId('tool-card-compress')).toBeTruthy());
    expect(screen.queryByTestId('tool-card-merge')).toBeNull();
    expect(screen.getByTestId('home-search-no-files')).toBeTruthy();

    fireEvent.change(search, { target: { value: 'zzzz' } });
    await waitFor(() => expect(screen.getByTestId('home-search-no-tools')).toBeTruthy());
    expect(screen.getByTestId('home-search-no-files')).toBeTruthy();

    fireEvent.click(screen.getByTestId('home-search-clear'));
    await waitFor(() => expect(screen.getByTestId('home-chip-all')).toBeTruthy());
  });

  it('opens a tool from a shortcut chip', async () => {
    await renderApp('/');
    fireEvent.click(screen.getByTestId('home-chip-compress'));
    await waitFor(() => expect(screen.getByTestId('compress-tool')).toBeTruthy());
  });

  it('offers the sample when the library is empty, never a blank screen', async () => {
    await renderApp('/');
    await waitFor(() => expect(screen.getByTestId('home-empty')).toBeTruthy());
    expect(screen.getByTestId('home-load-sample')).toBeTruthy();
    expect(screen.getByTestId('home-import')).toBeTruthy();
  });

  it('resumes at the stored page once a document has been read', async () => {
    await renderApp('/');
    await waitFor(() => expect(screen.getByTestId('home-load-sample')).toBeTruthy());
    fireEvent.click(screen.getByTestId('home-load-sample'));
    await waitFor(() => expect(screen.getByTestId('reader-screen')).toBeTruthy(), { timeout: 5000 });

    // Move to page 3, which stores the position for the home card.
    fireEvent.click(screen.getByTestId('reader-next'));
    fireEvent.click(screen.getByTestId('reader-next'));
    await waitFor(() => expect(screen.getByTestId('reader-page-indicator').textContent).toContain('3'));

    fireEvent.click(screen.getByTestId('header-back'));
    await waitFor(() => expect(screen.getByTestId('home-screen')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('home-resume-card')).toBeTruthy());
    expect(screen.getByTestId('home-resume-open').textContent).toMatch(/Resume|Open/);
  });

  it('lists saved bookmarks and opens the document at that page', async () => {
    const sample = await createSamplePdf('field-notes');
    const inspected = await inspectPdf(sample.bytes);
    const meta = await saveDocument({
      name: 'Thesis draft.pdf',
      bytes: sample.bytes,
      pageCount: inspected.pageCount,
      kind: 'input',
    });
    addBookmark(meta.id, 3, 'Method chapter');

    await renderApp('/');
    await waitFor(() => expect(screen.getByTestId('home-bookmarks')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByTestId('home-bookmark-0').textContent).toContain('Method chapter');
    expect(screen.getByTestId('home-bookmark-0').textContent).toContain('page 3');

    fireEvent.click(screen.getByTestId('home-bookmark-0'));
    await waitFor(() => expect(screen.getByTestId('reader-screen')).toBeTruthy(), { timeout: 8000 });
    await waitFor(() =>
      expect(screen.getByTestId('reader-page-badge').textContent).toMatch(/^3 \/ \d+$/),
    );
  });
});
