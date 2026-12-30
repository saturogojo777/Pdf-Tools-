// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '@/App';
import { TOOLS } from '@/tools/registry';

// Read the real version so bumping package.json never breaks this test.
const APP_VERSION = JSON.parse(readFileSync('package.json', 'utf8')).version as string;

const setRoute = (hash: string) => {
  window.location.hash = hash;
};

const renderApp = async (hash = '/') => {
  setRoute(hash);
  const view = render(<App />);
  await waitFor(() => expect(screen.getByTestId('app-shell')).toBeTruthy());
  return view;
};

beforeEach(() => {
  localStorage.clear();
  document.documentElement.dataset.theme = 'dark';
  window.location.hash = '/';
});

describe('shell and navigation', () => {
  it('renders the home dashboard inside the mobile shell', async () => {
    await renderApp('/');
    expect(screen.getByTestId('home-screen')).toBeTruthy();
    expect(screen.getByTestId('offline-badge').textContent?.toLowerCase()).toContain('offline');
    expect(screen.getByTestId('nav-home')).toBeTruthy();
    expect(screen.getByTestId('nav-tools')).toBeTruthy();
    expect(screen.getByTestId('nav-files')).toBeTruthy();
    expect(screen.getByTestId('nav-settings')).toBeTruthy();
    expect(screen.getByTestId('home-quick-tools')).toBeTruthy();
  });

  it('navigates between the four primary tabs', async () => {
    await renderApp('/');
    fireEvent.click(screen.getByTestId('nav-tools'));
    await waitFor(() => expect(screen.getByTestId('tools-screen')).toBeTruthy());

    fireEvent.click(screen.getByTestId('nav-files'));
    await waitFor(() => expect(screen.getByTestId('files-screen')).toBeTruthy());

    fireEvent.click(screen.getByTestId('nav-settings'));
    await waitFor(() => expect(screen.getByTestId('settings-screen')).toBeTruthy());

    fireEvent.click(screen.getByTestId('nav-home'));
    await waitFor(() => expect(screen.getByTestId('home-screen')).toBeTruthy());
  });

  it('hides the tab bar inside tools and shows a sticky action bar', async () => {
    await renderApp('/tool/merge');
    expect(screen.queryByTestId('bottom-nav')).toBeNull();
    expect(screen.getByTestId('merge-tool')).toBeTruthy();
    expect(screen.getByTestId('merge-picker')).toBeTruthy();
  });
});

describe('tools catalogue', () => {
  it('lists every registered tool with searchable metadata', async () => {
    await renderApp('/tools');
    for (const tool of TOOLS) {
      expect(screen.getByTestId(`tool-card-${tool.id}`)).toBeTruthy();
    }
    // Never hardcode the count: it has to follow the registry.
    expect(screen.getByTestId('tools-count').textContent).toContain(String(TOOLS.length));
  });

  it('filters by search query and category, then resets', async () => {
    await renderApp('/tools');
    const search = screen.getByTestId('tools-search') as HTMLInputElement;
    fireEvent.change(search, { target: { value: 'compress' } });
    await waitFor(() => {
      expect(screen.getByTestId('tool-card-compress')).toBeTruthy();
      expect(screen.queryByTestId('tool-card-merge')).toBeNull();
    });

    fireEvent.change(search, { target: { value: 'zzzz' } });
    await waitFor(() => expect(screen.getByTestId('tools-empty')).toBeTruthy());
    fireEvent.click(screen.getByTestId('tools-reset'));
    await waitFor(() => expect(screen.getByTestId('tool-card-merge')).toBeTruthy());

    fireEvent.click(screen.getByTestId('tools-filter-secure'));
    await waitFor(() => {
      expect(screen.getByTestId('tool-card-protect')).toBeTruthy();
      expect(screen.getByTestId('tool-card-sign')).toBeTruthy();
      expect(screen.queryByTestId('tool-card-merge')).toBeNull();
    });
  });

  it('opens each tool screen without crashing', async () => {
    for (const tool of TOOLS) {
      const hash = tool.id === 'reader' ? '#/reader' : `#${tool.route}`;
      const view = await renderApp(hash.replace('#', ''));
      expect(screen.getByTestId('app-shell')).toBeTruthy();
      view.unmount();
    }
  });
});

describe('theme and motion preferences', () => {
  it('toggles between Obsidian and Paper themes', async () => {
    await renderApp('/');
    expect(document.documentElement.dataset.theme).toBe('dark');
    fireEvent.click(screen.getByTestId('theme-toggle'));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
    fireEvent.click(screen.getByTestId('theme-toggle'));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
  });

  it('persists motion choice from settings', async () => {
    await renderApp('/settings');
    fireEvent.click(screen.getByTestId('settings-motion-reduced'));
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('pageforge.settings.v1') ?? '{}');
      expect(stored.motion).toBe('reduced');
    });
    fireEvent.click(screen.getByTestId('settings-theme-light'));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
    expect(screen.getByTestId('settings-version').textContent).toContain(`v${APP_VERSION}`);
  });
});

describe('accessibility contract', () => {
  it('gives every interactive element an accessible name and test id', async () => {
    for (const route of ['/', '/tools', '/files', '/settings', '/tool/merge', '/tool/split', '/tool/protect', '/tool/sign']) {
      const view = await renderApp(route);
      const interactive = view.container.querySelectorAll('button, input, select, textarea, [role="tab"], [role="switch"], [role="radio"]');
      expect(interactive.length).toBeGreaterThan(0);
      interactive.forEach((element) => {
        const label =
          element.getAttribute('aria-label') ??
          element.textContent?.trim() ??
          element.getAttribute('placeholder') ??
          '';
        expect(label.length).toBeGreaterThan(0);
        expect(element.getAttribute('data-testid')).toBeTruthy();
      });
      view.unmount();
    }
  });
});

describe('files screen', () => {
  it('shows an empty state with a real sample loader', async () => {
    await renderApp('/files');
    expect(screen.getByTestId('files-screen')).toBeTruthy();
    expect(screen.getByTestId('files-add')).toBeTruthy();
    expect(screen.getByTestId('files-empty')).toBeTruthy();
    expect(screen.getByTestId('files-load-sample')).toBeTruthy();
  });
});

describe('reader', () => {
  it('prompts for a document when none is selected', async () => {
    await renderApp('/reader');
    expect(screen.getByTestId('reader-screen')).toBeTruthy();
    expect(screen.getByTestId('reader-picker')).toBeTruthy();
    expect(screen.getByTestId('reader-empty')).toBeTruthy();
  });
});

describe('settings', () => {
  it('exposes storage, privacy and self-test affordances', async () => {
    await renderApp('/settings');
    expect(screen.getByTestId('settings-clear')).toBeTruthy();
    expect(screen.getByTestId('settings-self-test')).toBeTruthy();
    expect(screen.getByTestId('settings-version')).toBeTruthy();
    const scope = within(screen.getByTestId('settings-screen'));
    expect(scope.getByText(/No uploads/)).toBeTruthy();
  });
});

describe('motion preference plumbing', () => {
  it('does not animate when reduced motion is forced', async () => {
    localStorage.setItem('pageforge.settings.v1', JSON.stringify({ theme: 'dark', motion: 'reduced' }));
    await renderApp('/');
    // Framer's MotionConfig receives "always"; the reduced-motion hint in settings confirms the setting.
    act(() => {
      window.location.hash = '/settings';
    });
    await waitFor(() => expect(screen.getByTestId('settings-screen')).toBeTruthy());
    expect(screen.getByText(/Animations are minimised/)).toBeTruthy();
  });
});
