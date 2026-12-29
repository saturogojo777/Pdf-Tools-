import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Regression guard for the unstyled-APK bug: without the Tailwind entry
 * directives the bundle keeps the design tokens but ships zero utilities, so
 * every screen falls back to browser defaults.
 */
describe('stylesheet entry', () => {
  const css = readFileSync('src/index.css', 'utf8');

  it('declares the Tailwind layers', () => {
    expect(css).toContain('@tailwind base;');
    expect(css).toContain('@tailwind components;');
    expect(css).toContain('@tailwind utilities;');
  });

  it('paints the hero grid on its own layer so content is never masked', () => {
    expect(css).toMatch(/\.studio-grid::before/);
    // The old rule masked the container itself, which faded the headline,
    // the paragraph and the stat strip into near-invisible black.
    const studioBlocks = css.split('.studio-grid');
    expect(studioBlocks[1] ?? '').not.toContain('mask-image');
  });

  it('clips sideways overflow on the app root', () => {
    expect(css).toContain('overflow-x: clip');
  });

  it('keeps the design tokens alongside Tailwind', () => {
    expect(css).toContain('--pf-canvas');
    expect(css).toContain('--pf-viewport');
    expect(css).toContain(":root[data-theme='light']");
  });
});
