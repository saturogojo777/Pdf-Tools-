// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '@/App';

const renderSettings = async () => {
  window.location.hash = '/settings';
  render(<App />);
  await waitFor(() => expect(screen.getByTestId('settings-screen')).toBeTruthy());
};

beforeEach(() => {
  localStorage.clear();
  document.documentElement.dataset.theme = 'dark';
  window.location.hash = '/';
});

describe('settings dashboard (approved option L)', () => {
  it('leads with two theme previews and marks the active one', async () => {
    await renderSettings();
    const dark = screen.getByTestId('settings-theme-dark');
    const light = screen.getByTestId('settings-theme-light');
    expect(dark.getAttribute('aria-pressed')).toBe('true');
    expect(light.getAttribute('aria-pressed')).toBe('false');
    expect(dark.getAttribute('aria-label')).toContain('Obsidian');
  });

  it('switches theme from the preview and keeps the motion control working', async () => {
    await renderSettings();
    fireEvent.click(screen.getByTestId('settings-theme-light'));
    await waitFor(() =>
      expect(screen.getByTestId('settings-theme-light').getAttribute('aria-pressed')).toBe('true'),
    );
    expect(screen.getByTestId('settings-theme-dark').getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByTestId('settings-motion-reduced'));
    await waitFor(() =>
      expect(screen.getByTestId('settings-motion-note').textContent).toContain('minimised'),
    );
  });

  it('shows the storage meter, split chips and the destructive clear row', async () => {
    await renderSettings();
    expect(screen.getByTestId('settings-storage-bar')).toBeTruthy();
    expect(screen.getByTestId('settings-screen').textContent).toContain('imported');
    expect(screen.getByTestId('settings-screen').textContent).toContain('created here');
    expect(screen.getByTestId('settings-clear')).toBeTruthy();
    expect(screen.getByTestId('settings-clear').hasAttribute('disabled')).toBe(true);
  });

  it('states verification readiness without pretending a run happened', async () => {
    await renderSettings();
    expect(screen.getByTestId('settings-selftest-status').textContent).toContain('Ready to verify');
    expect(screen.getByTestId('settings-screen').textContent).toContain('Last run: never');
    expect(screen.getByTestId('settings-self-test')).toBeTruthy();
  });

  it('keeps the version visible while About expands on demand', async () => {
    await renderSettings();
    expect(screen.getByTestId('settings-version').textContent).toContain('v');
    expect(screen.queryByTestId('settings-about-panel')).toBeNull();

    fireEvent.click(screen.getByTestId('settings-about'));
    await waitFor(() => expect(screen.getByTestId('settings-about-panel')).toBeTruthy());
    expect(screen.getByTestId('settings-about-panel').textContent).toContain('pdf-lib');
    expect(screen.getByTestId('settings-about').getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(screen.getByTestId('settings-about'));
    await waitFor(() => expect(screen.queryByTestId('settings-about-panel')).toBeNull());
  });
});
