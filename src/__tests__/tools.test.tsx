// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '@/App';
import { TOOLS } from '@/tools/registry';

const renderApp = async (hash = '/tools') => {
  window.location.hash = hash;
  const view = render(<App />);
  await waitFor(() => expect(screen.getByTestId('app-shell')).toBeTruthy());
  return view;
};

beforeEach(() => {
  localStorage.clear();
  document.documentElement.dataset.theme = 'dark';
  window.location.hash = '/';
});

describe('tools catalogue (approved option G)', () => {
  it('shows a live count and a section per category', async () => {
    await renderApp('/tools');
    expect(screen.getByTestId('tools-count').textContent).toContain(String(TOOLS.length));

    const categories = new Set(TOOLS.map((tool) => tool.category));
    for (const category of categories) {
      expect(screen.getByTestId(`tools-section-${category.toLowerCase()}`)).toBeTruthy();
    }
  });

  it('renders every registered tool as a tile', async () => {
    await renderApp('/tools');
    for (const tool of TOOLS) {
      expect(screen.getByTestId(`tool-card-${tool.id}`)).toBeTruthy();
    }
    expect(screen.getByTestId('tools-footnote').textContent).toContain('Every tool runs on this phone');
  });

  it('filters by category chip and keeps only that section', async () => {
    await renderApp('/tools');
    fireEvent.click(screen.getByTestId('tools-filter-secure'));
    await waitFor(() => expect(screen.getByTestId('tools-section-secure')).toBeTruthy());
    expect(screen.queryByTestId('tools-section-arrange')).toBeNull();
    expect(screen.getByTestId('tools-filter-secure').getAttribute('aria-selected')).toBe('true');
  });

  it('searches across categories and resets to the full list', async () => {
    await renderApp('/tools');
    fireEvent.change(screen.getByTestId('tools-search'), { target: { value: 'compress' } });
    await waitFor(() => expect(screen.getByTestId('tool-card-compress')).toBeTruthy());
    expect(screen.queryByTestId('tool-card-merge')).toBeNull();

    fireEvent.click(screen.getByTestId('tools-search-clear'));
    await waitFor(() => expect(screen.getByTestId('tool-card-merge')).toBeTruthy());
  });

  it('explains an empty result and resets both filters', async () => {
    await renderApp('/tools');
    fireEvent.change(screen.getByTestId('tools-search'), { target: { value: 'zzzz' } });
    await waitFor(() => expect(screen.getByTestId('tools-empty')).toBeTruthy());
    expect(screen.getByTestId('tools-empty').textContent).toContain('zzzz');

    fireEvent.click(screen.getByTestId('tools-reset'));
    await waitFor(() => expect(screen.getByTestId('tool-card-merge')).toBeTruthy());
    expect((screen.getByTestId('tools-search') as HTMLInputElement).value).toBe('');
  });

  it('keeps the chip row keyboard reachable with an accessible name', async () => {
    await renderApp('/tools');
    const row = screen.getByRole('tablist', { name: 'Tool categories' });
    expect(row).toBeTruthy();
    expect(screen.getByTestId('tools-filter-all').textContent).toContain(String(TOOLS.length));
  });
});
