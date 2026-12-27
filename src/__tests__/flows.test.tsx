// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '@/App';

/**
 * End-to-end UI flows against the real engine. These run the actual pdf-lib
 * pipeline on generated sample PDFs inside jsdom (canvas-dependent rendering is
 * excluded here and covered by the browser preview + Android CI).
 */
const open = async (route: string) => {
  window.location.hash = route;
  const view = render(<App />);
  await waitFor(() => expect(screen.getByTestId('app-shell')).toBeTruthy());
  return view;
};

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '/';
});

describe('merge flow', () => {
  it('loads three real sample PDFs and merges them into twelve pages', async () => {
    await open('/tool/merge');
    fireEvent.click(screen.getByTestId('merge-sample'));

    await waitFor(() => expect(screen.getByTestId('merge-run')).toBeTruthy(), { timeout: 20000 });
    expect(screen.getByTestId('merge-run').textContent).toContain('Merge 3 PDFs');
    expect(screen.getByTestId('merge-summary').textContent).toContain('12 pages');

    fireEvent.click(screen.getByTestId('merge-run'));
    await waitFor(() => expect(screen.getByTestId('result-sheet')).toBeTruthy(), { timeout: 30000 });
    expect(screen.getByTestId('result-title').textContent).toBe('Merge complete');
    expect(screen.getByTestId('result-pages').textContent).toBe('12');
    expect(screen.getByTestId('result-size').textContent).toMatch(/KB|MB/);
  }, 40000);
});

describe('split flow', () => {
  it('extracts all six sample pages into a new PDF', async () => {
    await open('/tool/split');
    fireEvent.click(screen.getByTestId('split-sample'));
    await waitFor(() => expect(screen.getByTestId('split-grid')).toBeTruthy(), { timeout: 20000 });

    fireEvent.click(screen.getByTestId('split-select-all'));
    await waitFor(() => expect(screen.getByTestId('split-run').textContent).toContain('Extract 6 pages'));

    fireEvent.click(screen.getByTestId('split-run'));
    await waitFor(() => expect(screen.getByTestId('result-sheet')).toBeTruthy(), { timeout: 30000 });
    expect(screen.getByTestId('result-title').textContent).toBe('Pages extracted');
    expect(screen.getByTestId('result-pages').textContent).toBe('6');
  }, 40000);

  it('rejects an invalid custom page range with a friendly error', async () => {
    await open('/tool/split');
    fireEvent.click(screen.getByTestId('split-sample'));
    await waitFor(() => expect(screen.getByTestId('split-mode-custom')).toBeTruthy(), { timeout: 20000 });

    fireEvent.click(screen.getByTestId('split-mode-custom'));
    const input = screen.getByTestId('split-custom-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2-99' } });
    await waitFor(() => expect(screen.getByTestId('split-custom-input-error')).toBeTruthy());
    expect(screen.getByTestId('split-run').hasAttribute('disabled')).toBe(true);
  }, 40000);
});

describe('protect flow', () => {
  it('encrypts a sample PDF with a password and reports success', async () => {
    await open('/tool/protect');
    fireEvent.click(screen.getByTestId('protect-sample'));
    await waitFor(() => expect(screen.getByTestId('protect-password')).toBeTruthy(), { timeout: 20000 });

    fireEvent.change(screen.getByTestId('protect-password'), { target: { value: 'forge-2026' } });
    fireEvent.change(screen.getByTestId('protect-confirm'), { target: { value: 'forge-2026' } });
    fireEvent.click(screen.getByTestId('protect-run'));

    await waitFor(() => expect(screen.getByTestId('result-sheet')).toBeTruthy(), { timeout: 30000 });
    expect(screen.getByTestId('result-title').textContent).toBe('PDF protected');
    expect(screen.getByTestId('result-pages').textContent).toBe('3');
  }, 45000);

  it('blocks mismatched passwords without running the engine', async () => {
    await open('/tool/protect');
    fireEvent.click(screen.getByTestId('protect-sample'));
    await waitFor(() => expect(screen.getByTestId('protect-password')).toBeTruthy(), { timeout: 20000 });

    fireEvent.change(screen.getByTestId('protect-password'), { target: { value: 'forge-2026' } });
    fireEvent.change(screen.getByTestId('protect-confirm'), { target: { value: 'different' } });
    fireEvent.click(screen.getByTestId('protect-run'));
    await waitFor(() => expect(screen.getByTestId('protect-confirm-error')).toBeTruthy());
    expect(screen.queryByTestId('result-sheet')).toBeNull();
  }, 40000);
});

describe('markup flow', () => {
  it('stamps a watermark onto every sample page', async () => {
    await open('/tool/markup');
    fireEvent.click(screen.getByTestId('markup-sample'));
    await waitFor(() => expect(screen.getByTestId('markup-preview')).toBeTruthy(), { timeout: 20000 });

    fireEvent.change(screen.getByTestId('markup-text'), { target: { value: 'DRAFT COPY' } });
    fireEvent.click(screen.getByTestId('markup-run'));

    await waitFor(() => expect(screen.getByTestId('result-sheet')).toBeTruthy(), { timeout: 30000 });
    expect(screen.getByTestId('result-title').textContent).toBe('Watermark applied');
    expect(screen.getByTestId('result-pages').textContent).toBe('6');
  }, 45000);
});
