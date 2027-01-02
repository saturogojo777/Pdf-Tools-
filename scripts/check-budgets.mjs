#!/usr/bin/env node
/**
 * Phase 7 — CI budget gate.
 *
 * Runs after `npm run build` (and optionally after the APKs exist) and fails the job when the app
 * has grown past what this repo promises to ship. Every ceiling was set with real headroom over the
 * measured size on the commit that introduced this file, so it catches accidents (a whole library
 * imported into the main chunk, the OCR runtime accidentally committed/duplicated) rather than
 * normal day-to-day growth.
 *
 * Usage:
 *   node scripts/check-budgets.mjs
 *   node scripts/check-budgets.mjs --release path/to/release.apk --debug path/to/debug.apk
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const MB = 1024 * 1024;

const BUDGETS = {
  mainChunkRaw: 1_600_000,
  mainChunkGzip: 600_000,
  allJsGzip: 1_300_000,
  totalDist: 24 * MB,
  // 16.2 MB of uncompressed language models + cores + worker; the APK deflates the models, so the
  // installed size barely moves even though the raw assets are bigger.
  ocrAssets: 18 * MB,
  releaseApk: 20 * MB,
  debugApk: 26 * MB,
};

const problems = [];
const rows = [];

function check(label, value, ceiling, unit = 'bytes') {
  const format = unit === 'bytes' ? (n) => `${(n / 1024 / 1024).toFixed(2)} MB` : String;
  const ok = value <= ceiling;
  rows.push(`${ok ? 'ok  ' : 'OVER'} ${label.padEnd(26)} ${format(value).padStart(10)} / ${format(ceiling)}`);
  if (!ok) problems.push(`${label} is ${format(value)} — budget ${format(ceiling)}`);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

function checkBundle() {
  const files = walk('dist');
  // Only Vite's own bundles: the vendored OCR core files are also named `*.wasm.js` but they are
  // measured separately below (and are already-compressed WASM, not JavaScript we wrote).
  const normalise = (file) => file.replaceAll('\\', '/');
  const js = files.filter((file) => file.endsWith('.js') && normalise(file).includes('/assets/'));
  const main = js.find((file) => /assets\/index-[^/]+\.js$/.test(file));
  if (!main) {
    problems.push('no main chunk found in dist/assets/index-*.js — did the build run?');
    return;
  }
  const mainRaw = statSync(main).size;
  const mainGzip = gzipSync(readFileSync(main)).length;
  const totalJsGzip = js.reduce((total, file) => total + gzipSync(readFileSync(file)).length, 0);
  const distSize = files.reduce((total, file) => total + statSync(file).size, 0);

  check('main chunk (raw)', mainRaw, BUDGETS.mainChunkRaw);
  check('main chunk (gzip)', mainGzip, BUDGETS.mainChunkGzip);
  check('all JS (gzip)', totalJsGzip, BUDGETS.allJsGzip);
  check('dist total', distSize, BUDGETS.totalDist);

  // The OCR runtime must exist (the window between "assets not generated" and "OCR fails on the
  // phone" is exactly what this catches) and stay inside its budget.
  const ocrFiles = files.filter((file) => normalise(file).includes('/tesseract/'));
  const ocrSize = ocrFiles.reduce((total, file) => total + statSync(file).size, 0);
  const required = ['worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-lstm.wasm.js', 'eng.traineddata', 'urd.traineddata', 'ara.traineddata'];
  const names = ocrFiles.map((file) => file.split(/[/\\]/).pop() ?? '');
  const missing = required.filter((name) => !names.includes(name));
  if (missing.length > 0) problems.push(`OCR runtime incomplete in dist: missing ${missing.join(', ')}`);
  check('OCR runtime', ocrSize, BUDGETS.ocrAssets);

  rows.push(`info  ${'js chunks'.padEnd(26)} ${String(js.length).padStart(10)} chunks`);
}

function checkApk(path, ceiling, label) {
  if (!path) return;
  const size = statSync(path).size;
  check(label, size, ceiling);
}

function main() {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : undefined;
  };

  checkBundle();
  checkApk(flag('release'), BUDGETS.releaseApk, 'release APK');
  checkApk(flag('debug'), BUDGETS.debugApk, 'debug APK');

  console.log('\nBUDGET REPORT');
  for (const row of rows) console.log(row);
  console.log();

  if (problems.length > 0) {
    for (const problem of problems) console.log(`::error title=Budget exceeded::${problem}`);
    console.log(`budgets failed (${problems.length}):\n- ${problems.join('\n- ')}`);
    process.exitCode = 1;
    return;
  }
  console.log('all budgets within limits');
}

main();
