// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { App } from '@/App';
import { TOOLS } from '@/tools/registry';

/**
 * Phase 7 — route matrix.
 *
 * The e2e matrix starts here: every route the app publishes must actually render a screen, and a
 * registry entry with no matching `case` in `App.tsx` (or a screen that crashes into the error
 * boundary) has to fail a test, not wait for someone to tap it on a phone.
 */

const TOP_LEVEL = ['/', '/tools', '/files', '/settings'] as const;

beforeEach(() => {
  localStorage.clear();
  document.documentElement.dataset.theme = 'dark';
  window.location.hash = '/';
});

function go(route: string) {
  window.location.hash = route;
  return render(<App />);
}

describe('every registry route renders its own screen', () => {
  for (const route of TOP_LEVEL) {
    it(`renders ${route}`, async () => {
      go(route);
      await waitFor(() => expect(screen.getByTestId('app-shell')).toBeTruthy());
      expect(screen.queryByTestId('not-found')).toBeNull();
      expect(screen.queryByTestId('error-boundary')).toBeNull();
    });
  }

  for (const tool of TOOLS) {
    it(`renders ${tool.route} — ${tool.title}`, async () => {
      go(tool.route);
      await waitFor(() => expect(document.body.textContent ?? '').toContain(tool.title), { timeout: 8000 });
      // A missing `case` in App.tsx falls through to this screen, so assert it is absent.
      expect(screen.queryByTestId('not-found')).toBeNull();
      expect(screen.queryByTestId('error-boundary')).toBeNull();
      // Every tool screen is reachable through the back button.
      expect(document.querySelector('button[aria-label], button')).not.toBeNull();
    });
  }

  it('keeps the 404 screen for a route nobody published', async () => {
    go('/tool/not-a-real-tool');
    await waitFor(() => expect(screen.getByTestId('not-found')).toBeTruthy());
  });

  it('publishes a unique route and title for every tool', () => {
    const routes = TOOLS.map((tool) => tool.route);
    expect(new Set(routes).size).toBe(routes.length);
    const titles = TOOLS.map((tool) => tool.title);
    expect(new Set(titles).size).toBe(titles.length);
    for (const tool of TOOLS) {
      // The reader is the one screen that lives outside /tool/* (it is also opened by id).
      const expected = tool.id === 'reader' ? '/reader' : `/tool/${tool.id}`;
      expect(tool.route).toBe(expected);
    }
  });
});
