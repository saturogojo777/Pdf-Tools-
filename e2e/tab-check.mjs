#!/usr/bin/env node
// Tab-level smoke checks that Maestro cannot express.
//
// Why this exists: inside the Android WebView, the bottom navigation publishes each tab as
// a content-desc (from aria-label) with no text node, so Maestro's text selector cannot find
// "Files" or "Settings". UiAutomator exposes content-desc, so we dump the hierarchy, tap the
// node by its bounds, and assert the redesigned screen actually rendered.
//
// Chatty on purpose: every failure is printed as a GitHub annotation, because this sandbox
// cannot download the emulator job logs.
//
// Usage: node e2e/tab-check.mjs   (device already booted, app in the foreground)

import { execFileSync } from 'node:child_process';

const adb = (...args) => {
  try {
    return execFileSync('adb', args, { encoding: 'utf8' });
  } catch (error) {
    return `${error?.stdout ?? ''}${error?.stderr ?? ''}`;
  }
};

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const dump = () => {
  adb('shell', 'uiautomator', 'dump', '/sdcard/pageforge-tab.xml');
  return adb('shell', 'cat', '/sdcard/pageforge-tab.xml');
};

const NODE = /<node\b[^>]*>/g;
const attr = (node, name) => {
  const match = node.match(new RegExp(`${name}="([^"]*)"`));
  return match ? match[1] : '';
};

const nodes = (xml) => xml.match(NODE) ?? [];

/** Find a node whose text or content-desc matches, and return its tap point. */
const findTapPoint = (xml, matcher) => {
  for (const node of nodes(xml)) {
    const label = `${attr(node, 'text')} ${attr(node, 'content-desc')}`;
    if (!matcher.test(label)) continue;
    const bounds = attr(node, 'bounds').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    if (!bounds) continue;
    const [, x1, y1, x2, y2] = bounds.map(Number);
    if (x2 - x1 < 2 || y2 - y1 < 2) continue;
    return { x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2), label: label.trim() };
  }
  return null;
};

const describeLabels = (xml, needle) =>
  nodes(xml)
    .map((node) => `${attr(node, 'text') || attr(node, 'content-desc')}`)
    .filter((label) => label && label.toLowerCase().includes(needle))
    .slice(0, 8)
    .join(' | ') || '(nothing similar in the hierarchy)';

/**
 * --probe prints what the WebView is actually exposing (used as a CI annotation, since this
 * sandbox cannot open the emulator job logs or its artifacts).
 */
if (process.argv.includes('--probe')) {
  const xml = dump();
  const labels = nodes(xml)
    .map((node) => attr(node, 'text') || attr(node, 'content-desc'))
    .filter(Boolean);
  const unique = [...new Set(labels)];
  console.log(`probe labels (${unique.length}): ${unique.slice(0, 40).join(' | ').slice(0, 900)}`);
  console.log(`probe package: ${attr(nodes(xml)[0] ?? '', 'package')}`);
  process.exit(0);
}

const CHECKS = [
  {
    tab: /(^|\s)Files(\s|$)/i,
    name: 'Files',
    expect: [
      { label: 'the storage line', test: /[Oo]n-device storage/ },
      { label: 'the pinned import button', test: /Import PDFs/ },
    ],
  },
  {
    tab: /(^|\s)Settings(\s|$)/i,
    name: 'Settings',
    expect: [
      { label: 'the appearance card', test: /[Aa]ppearance/ },
      { label: 'the verification card', test: /[Rr]eady to verify/ },
    ],
  },
];

/** Start from the shell (Home) so the bottom nav is guaranteed to be on screen. */
const relaunch = () => {
  adb('shell', 'am', 'force-stop', 'com.pageforge.app');
  adb('shell', 'am', 'start', '-n', 'com.pageforge.app/.MainActivity');
  sleep(9000);
};

const failures = [];
relaunch();

const home = dump();
if (!/PageForge/.test(home) || !/Primary navigation/.test(home)) {
  failures.push(`shell never rendered — labels: ${describeLabels(home, 'page')}`);
}

for (const check of CHECKS) {
  const before = dump();
  const point = findTapPoint(before, check.tab);

  if (!point) {
    failures.push(
      `${check.name}: tab not found in the hierarchy — candidates: ${describeLabels(before, check.name.slice(0, 4))}`,
    );
    continue;
  }

  adb('shell', 'input', 'tap', String(point.x), String(point.y));
  sleep(2600);

  const after = dump();
  for (const expectation of check.expect) {
    if (!expectation.test.test(after)) {
      failures.push(`${check.name}: ${expectation.label} missing — visible: ${describeLabels(after, expectation.label.split(' ').pop())}`);
    }
  }

  if (!failures.some((entry) => entry.startsWith(`${check.name}:`))) {
    console.log(`ok ${check.name} tab (tapped ${point.label} at ${point.x},${point.y})`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`tab-check: ${failure}`);
  console.log(`::error title=Tab check failed::${failures.join(' || ').slice(0, 900)}`);
  process.exit(1);
}

console.log('tab-check: Files and Settings render as designed');
