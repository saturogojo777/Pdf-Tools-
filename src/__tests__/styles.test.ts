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

  it('keeps the design tokens alongside Tailwind', () => {
    expect(css).toContain('--pf-canvas');
    expect(css).toContain('--pf-viewport');
    expect(css).toContain(":root[data-theme='light']");
  });
});
