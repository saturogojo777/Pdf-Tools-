import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Phase 7 — licence gate.
 *
 * `docs/notices.md` is the file a user (or a lawyer) reads before trusting an offline app, so it is
 * checked against the real dependency tree instead of being trusted: every declared dependency must
 * have a row, and the licence in that row must match what the installed package declares.
 */

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const notices = readFileSync('docs/notices.md', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as PackageJson;

function installedLicence(name: string): string {
  const manifest = JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8')) as {
    license?: string | { type?: string };
  };
  if (typeof manifest.license === 'string') return manifest.license;
  return manifest.license?.type ?? 'UNKNOWN';
}

function rowFor(name: string): string {
  const line = notices.split('\n').find((entry) => entry.startsWith(`| \`${name}\` |`));
  return line ?? '';
}

describe('docs/notices.md', () => {
  const runtime = Object.keys(pkg.dependencies ?? {});
  const dev = Object.keys(pkg.devDependencies ?? {});

  it('lists every runtime dependency with the licence it really declares', () => {
    const missing: string[] = [];
    const mismatched: string[] = [];
    for (const name of runtime) {
      const row = rowFor(name);
      if (!row) {
        missing.push(name);
        continue;
      }
      const declared = installedLicence(name);
      // Dual licences ("(MIT OR GPL-3.0-or-later)") are documented with the option we use, so the
      // check only requires that the licence we rely on appears in the row.
      const effective = declared.replace(/[()]/g, '').split(' OR ')[0]?.trim() ?? declared;
      if (!row.includes(effective)) mismatched.push(`${name}: row says "${row}" but package says ${declared}`);
    }
    expect(missing, `not listed in docs/notices.md: ${missing.join(', ')}`).toEqual([]);
    expect(mismatched, mismatched.join(' | ')).toEqual([]);
  });

  it('lists every development dependency too', () => {
    const missing = dev.filter((name) => rowFor(name).length === 0);
    expect(missing, `dev dependencies missing from notices: ${missing.join(', ')}`).toEqual([]);
  });

  it('states the licence position that matters for the APK', () => {
    expect(notices).toMatch(/Apache-2\.0/);
    expect(notices).toMatch(/OFL-1\.1/);
    expect(notices).toMatch(/No copyleft code ships/i);
    // jszip is the one dual-licensed dependency; the MIT option has to be recorded explicitly.
    expect(rowFor('jszip')).toMatch(/MIT/);
  });

  it('documents the vendored OCR assets and where they come from', () => {
    for (const asset of ['worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'eng.traineddata.gz', 'urd.traineddata.gz', 'ara.traineddata.gz']) {
      expect(notices).toContain(asset);
    }
    expect(notices).toContain('scripts/sync-ocr-assets.mjs');
  });

  it('separates sources that were read from code that is shipped', () => {
    expect(notices).toMatch(/Sources read, not copied/);
    for (const project of ['Stirling-PDF', 'QPDF', 'MuPDF']) {
      expect(notices).toContain(project);
    }
  });
});
