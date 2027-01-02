#!/usr/bin/env node
/**
 * Turns a vitest junit report into GitHub check-run annotations.
 *
 * Why this exists: on this repo, `gh run view --log` and `gh run download` have both failed with a
 * results-receiver / blob-storage EOF, which left a red test step with no failing test name. A
 * workflow command becomes a check-run annotation, and annotations are readable through the API, so
 * the failure survives even when the log archive cannot be fetched.
 *
 * Usage: node scripts/junit-failures.mjs artifacts/junit-web.xml
 */
import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? 'artifacts/junit-web.xml';
const MAX = 12;

let xml = '';
try {
  xml = readFileSync(file, 'utf8');
} catch (error) {
  console.log(`::error title=Vitest report missing::${file} could not be read: ${error.message}`);
  process.exit(1);
}

/** Minimal junit reader: testcase elements and whether the next tag inside them is <failure>. */
const failures = [];
const testcasePattern = /<testcase\b([^>]*)>([\s\S]*?)<\/testcase>/g;
let match;
while ((match = testcasePattern.exec(xml)) !== null) {
  const attrs = match[1] ?? '';
  const body = match[2] ?? '';
  if (!body.includes('<failure')) continue;
  const name = /name="([^"]*)"/.exec(attrs)?.[1] ?? 'unknown test';
  const classname = /classname="([^"]*)"/.exec(attrs)?.[1] ?? 'unknown file';
  const message =
    /<failure[^>]*message="([^"]*)"/.exec(body)?.[1]?.replace(/&#10;/g, ' ').replace(/&quot;/g, '"') ?? 'failed';
  failures.push({ classname, name, message: message.replace(/\s+/g, ' ').slice(0, 220) });
}

const summary = xml.match(/<testsuites[^>]*tests="(\d+)"[^>]*failures="(\d+)"/);
const counts = summary ? `${summary[2]} of ${summary[1]} tests failed` : `${failures.length} failures`;

if (failures.length === 0) {
  console.log(`::error title=Vitest exited non-zero::${counts}, but the junit report has no <failure> element`);
  process.exit(0);
}

console.log(`::error title=Vitest failures (${failures.length})::${counts}`);
for (const failure of failures.slice(0, MAX)) {
  const label = `${failure.classname.replace('src/__tests__/', '')} › ${failure.name}`;
  console.log(`::error title=${label.replace(/[%:]/g, ' ').slice(0, 180)}::${failure.message}`);
}
if (failures.length > MAX) {
  console.log(`::warning title=More failures::${failures.length - MAX} more test failures are in the junit artifact`);
}
