// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import { App } from '@/App';
import { TOOLS } from '@/tools/registry';

/**
 * Guards the standing UI rule: every control is reachable for a screen reader.
 * A control passes when it has an aria-label, an aria-labelledby target, or
 * readable text of its own. Coordinates/tap size are covered by the visual pass;
 * this suite protects the accessible name so E2E never has to guess.
 */
const ROUTES = [
  '/',
  '/tools',
  '/files',
  '/settings',
  '/reader',
  ...TOOLS.map((tool) => tool.route),
];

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

/* ---------------------------------------------------------------- touch targets */

/** Tailwind's spacing scale, in pixels. 12 = 48 px is the Android minimum we hold ourselves to. */
const SPACING_PX: Record<number, number> = { 4: 16, 5: 20, 6: 24, 7: 28, 8: 32, 9: 36, 10: 40, 11: 44, 12: 48, 14: 56 };

function tsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) tsxFiles(path, out);
    else if (path.endsWith('.tsx')) out.push(path);
  }
  return out;
}

/** The `<button ...>` opening tag only — children must not be blamed for their parent's size. */
function openingTag(source: string, start: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let index = start + '<button'.length; index < source.length; index += 1) {
    const char = source[index];
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if (char === '{') depth += 1;
    else if (char === '}') depth -= 1;
    else if (char === '>' && depth === 0) return source.slice(start, index + 1);
  }
  return '';
}

describe('touch targets', () => {
  it('sizes every button at 48 px or more, in both directions', () => {
    const undersized: string[] = [];
    for (const file of tsxFiles('src')) {
      const source = readFileSync(file, 'utf8');
      let index = source.indexOf('<button');
      while (index >= 0) {
        const tag = openingTag(source, index);
        const line = source.slice(0, index).split('\n').length;
        for (const dimension of ['h', 'w', 'min-h', 'min-w']) {
          for (const match of tag.matchAll(new RegExp(`(^|[\\s"'\`])${dimension}-(\\d+)(?![\\d/])`, 'g'))) {
            const pixels = SPACING_PX[Number(match[2])];
            if (pixels !== undefined && pixels < 48) undersized.push(`${file}:${line} ${dimension}-${match[2]} (${pixels} px)`);
          }
          for (const match of tag.matchAll(new RegExp(`${dimension}-\\[(\\d+)px\\]`, 'g'))) {
            if (Number(match[1]) < 48) undersized.push(`${file}:${line} ${dimension}-[${match[1]}px]`);
          }
        }
        index = source.indexOf('<button', index + 7);
      }
    }
    expect(undersized, `tap targets under 48 px: ${undersized.join(', ')}`).toEqual([]);
  });

  it('keeps the shared button components at 48 px', () => {
    const button = readFileSync('src/components/ui/Button.tsx', 'utf8');
    expect(button).toMatch(/sm: 'h-12/);
    expect(button).toMatch(/md: 'h-12/);
    expect(button).toContain("lg: 'h-[52px] px-5");
    const iconButton = readFileSync('src/components/ui/IconButton.tsx', 'utf8');
    expect(iconButton).toContain("'h-12 w-12'");
  });
});
