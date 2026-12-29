// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen, waitFor } from '@testing-library/react';
import { App } from '@/App';

/**
 * Guards the standing UI rule: every control is reachable for a screen reader.
 * A control passes when it has an aria-label, an aria-labelledby target, or
 * readable text of its own. Coordinates/tap size are covered by the visual pass;
 * this suite protects the accessible name so E2E never has to guess.
 */
const ROUTES = ['/', '/tools', '/files', '/settings', '/tool/merge', '/reader'] as const;

const accessibleName = (element: Element): string => {
  const aria = element.getAttribute('aria-label');
  if (aria && aria.trim().length > 0) return aria.trim();
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy) {
    const target = document.getElementById(labelledBy);
    if (target && (target.textContent ?? '').trim().length > 0) return (target.textContent ?? '').trim();
  }
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
};

beforeEach(() => {
  localStorage.clear();
  document.documentElement.dataset.theme = 'dark';
  window.location.hash = '/';
});

describe('accessible names on every control', () => {
  for (const route of ROUTES) {
    it(`labels every control on ${route}`, async () => {
      window.location.hash = route;
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('app-shell')).toBeTruthy());
      // Tool and reader routes render full-screen without the bottom nav.
      await waitFor(() => expect(document.querySelectorAll('button').length).toBeGreaterThan(1));

      const controls = Array.from(
        document.querySelectorAll('button, [role="switch"], [role="tab"], [role="radio"], input, textarea, select, a[href]'),
      ).filter((element) => !element.hasAttribute('aria-hidden'));

      const unnamed = controls.filter((element) => accessibleName(element).length === 0);
      const report = unnamed
        .map((element) => `<${element.tagName.toLowerCase()} data-testid="${element.getAttribute('data-testid') ?? ''}">`)
        .join(', ');

      expect(controls.length, `no controls found on ${route}`).toBeGreaterThan(0);
      expect(unnamed.length, `controls without an accessible name: ${report}`).toBe(0);
    });
  }
});

describe('layout guards', () => {
  it('lets grid cards shrink so long copy cannot widen the page', () => {
    const card = readFileSync('src/components/ui/ToolCard.tsx', 'utf8');
    expect(card).toContain('min-w-0');
  });
});

describe('test ids stay unique per screen', () => {
  for (const route of ['/', '/tools', '/settings'] as const) {
    it(`has no duplicate data-testid values on ${route}`, async () => {
      window.location.hash = route;
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('app-shell')).toBeTruthy());
      const ids = Array.from(document.querySelectorAll('[data-testid]')).map(
        (element) => element.getAttribute('data-testid') ?? '',
      );
      const duplicates = ids.filter((id, index) => id.length > 0 && ids.indexOf(id) !== index);
      expect(duplicates, `duplicate test ids: ${[...new Set(duplicates)].join(', ')}`).toEqual([]);
    });
  }
});
