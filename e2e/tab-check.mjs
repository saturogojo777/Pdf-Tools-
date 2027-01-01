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

/**
 * uiautomator gives up ("could not get idle state") while a WebView is animating and prints an
 * empty tree, so retry until a tree with real nodes comes back.
 */
const dumpOnce = () => {
  adb('shell', 'uiautomator', 'dump', '/sdcard/pageforge-tab.xml');
  return adb('shell', 'cat', '/sdcard/pageforge-tab.xml');
};

const dump = (attempts = 10) => {
  let xml = '';
  for (let i = 0; i < attempts; i += 1) {
    xml = dumpOnce();
    if ((xml.match(/<node\b/g) ?? []).length > 5) return xml;
    sleep(1500);
  }
  return xml;
};

const NODE = /<node\b[^>]*>/g;
const attr = (node, name) => {
  const match = node.match(new RegExp(`${name}="([^"]*)"`));
  return match ? match[1] : '';
};

const nodes = (xml) => xml.match(NODE) ?? [];

/**
 * Find the tap point of a node whose text or content-desc equals the expected label exactly.
 * Exact matching matters: a loose /files/i would happily tap the Home footer ("0 files …").
 */
const findTapPoint = (xml, expected) => {
  for (const node of nodes(xml)) {
    const text = attr(node, 'text').trim();
    const desc = attr(node, 'content-desc').trim();
    if (text !== expected && desc !== expected) continue;
    const bounds = attr(node, 'bounds').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    if (!bounds) continue;
    const [, x1, y1, x2, y2] = bounds.map(Number);
    if (x2 - x1 < 2 || y2 - y1 < 2) continue;
    return { x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2), label: text || desc };
  }
  return null;
};

const describeLabels = (xml, needle) =>
  nodes(xml)
    .map((node) => attr(node, 'text') || attr(node, 'content-desc'))
    .filter((label) => label && label.toLowerCase().includes(needle.toLowerCase()))
    .slice(0, 8)
    .join(' | ') || '(nothing similar in the hierarchy)';

/** First few labels on screen — what a failed assertion actually saw. */
const screenLabels = (xml) =>
  [...new Set(nodes(xml).map((node) => attr(node, 'text') || attr(node, 'content-desc')).filter(Boolean))]
    .slice(0, 12)
    .join(' | ') || '(empty hierarchy)';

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
    tab: 'Files',
    name: 'Files',
    expect: [
      { label: 'On-device storage', test: /[Oo]n-device storage/ },
      { label: 'Import PDFs', test: /Import PDFs/ },
    ],
  },
  {
    tab: 'Settings',
    name: 'Settings',
    expect: [
      { label: 'Appearance', test: /[Aa]ppearance/ },
      { label: 'Ready to verify', test: /[Rr]eady to verify/ },
    ],
  },
];

/** Start from the shell (Home) so the bottom nav is guaranteed to be on screen. */
const relaunch = () => {
  adb('shell', 'am', 'force-stop', 'com.pageforge.app');
  adb('shell', 'am', 'start', '-n', 'com.pageforge.app/.MainActivity');
  sleep(6000);
};

/**
 * Cold-starting a WebView on a software-rendered emulator takes a while, and uiautomator
 * sometimes dumps an empty tree mid-launch. Poll until the shell is really on screen.
 */
const waitForShell = (attempts = 12) => {
  let xml = '';
  for (let i = 0; i < attempts; i += 1) {
    xml = dump();
    if (/PageForge/.test(xml) && /Primary navigation/.test(xml)) return xml;
    sleep(3000);
  }
  return xml;
};

const failures = [];

/**
 * Finds a bottom-nav tab, retrying while the WebView hierarchy is still bare.
 *
 * A cold start can return a tree with system nodes only — no nav labels at all — which used to be
 * reported as "no node labelled Files" and failed the whole job on a healthy build.
 */
const findTab = (tab, attempts = 8, gap = 2500) => {
  let xml = dump();
  let point = findTapPoint(xml, tab);
  for (let i = 0; i < attempts && !point; i += 1) {
    sleep(gap);
    xml = dump();
    point = findTapPoint(xml, tab);
  }
  return { xml, point };
};

/** Poll until the hierarchy satisfies a predicate, then return it. */
const waitFor = (predicate, attempts = 10, gap = 2000) => {
  let xml = '';
  for (let i = 0; i < attempts; i += 1) {
    xml = dump();
    if (predicate(xml)) return { ok: true, xml };
    sleep(gap);
  }
  return { ok: false, xml };
};

relaunch();

const home = waitForShell();
if (!/PageForge/.test(home) || !/Primary navigation/.test(home)) {
  failures.push(`shell never rendered — labels: ${screenLabels(home)}`);
}

/**
 * Reader coverage: open the first stored document from Files, confirm the redesigned reader
 * (document meta + page controls, no bottom nav) and come back. Skipped, with a notice, on an
 * empty library that has no sample loader on screen.
 */
const checkReader = () => {
  const afterChecks = dump();
  let target = findTapPoint(afterChecks, 'Load sample PDF');
  if (!target) {
    // Any row label shaped like "<name>. N pages · size · date" is a document.
    const row = nodes(afterChecks).find((node) => {
      const label = attr(node, 'content-desc') || attr(node, 'text');
      if (!/\d+\s+pages?\s·/.test(label)) return false;
      const bounds = attr(node, 'bounds').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
      return Boolean(bounds) && Number(bounds[3]) - Number(bounds[1]) > 200;
    });
    if (row) {
      const bounds = attr(row, 'bounds').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/).map(Number);
      target = {
        x: Math.round((bounds[1] + bounds[3]) / 2),
        y: Math.round((bounds[2] + bounds[4]) / 2),
        label: attr(row, 'content-desc') || attr(row, 'text'),
      };
    }
  }

  if (!target) {
    console.log('::notice title=Reader check skipped::no document or sample loader on the Files screen');
    return;
  }
  {
    adb('shell', 'input', 'tap', String(target.x), String(target.y));
    const reader = waitFor((xml) => /local/.test(xml) && /Previous page/.test(xml), 12, 2500);
    if (reader.ok) {
      const labels = screenLabels(reader.xml);
      // The page indicator renders as separate nodes ("1", " / ", "3") and each thumbnail's
      // "Go to page N" label appears only after its render lands, so assert the rail's tablist
      // label and the document meta instead of one combined string.
      if (!/Page thumbnails/.test(reader.xml)) {
        failures.push(`Reader: page rail missing — labels: ${labels}`);
      } else if (!/\d+ pages? ·/.test(reader.xml)) {
        failures.push(`Reader: document meta missing — labels: ${labels}`);
      } else if (/Primary navigation/.test(reader.xml)) {
        failures.push('Reader: bottom navigation should be hidden while reading');
      } else {
        console.log(`ok Reader opened from Files (${target.label.slice(0, 40)})`);
      }
    } else {
      failures.push(`Reader: never showed the document chrome — labels: ${screenLabels(reader.xml)}`);
    }
    adb('shell', 'input', 'keyevent', '4');
    sleep(2500);
  }
};

for (const check of CHECKS) {
  const { xml: before, point } = findTab(check.tab);

  if (!point) {
    failures.push(`${check.name}: no node labelled exactly "${check.tab}" — labels: ${screenLabels(before)}`);
    continue;
  }

  adb('shell', 'input', 'tap', String(point.x), String(point.y));
  sleep(3500);

  let after = dump();
  // A tap can land while the web view is still settling; retry twice before failing.
  for (let attempt = 0; attempt < 2 && !check.expect.every((expectation) => expectation.test.test(after)); attempt += 1) {
    adb('shell', 'input', 'tap', String(point.x), String(point.y));
    sleep(3500);
    after = dump();
  }

  for (const expectation of check.expect) {
    if (!expectation.test.test(after)) {
      failures.push(`${check.name}: ${expectation.label} missing — labels: ${screenLabels(after)}`);
    }
  }

  if (!failures.some((entry) => entry.startsWith(`${check.name}:`))) {
    console.log(`ok ${check.name} tab (tapped ${point.label} at ${point.x},${point.y})`);
    if (check.name === 'Files') checkReader();
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`tab-check: ${failure}`);
  console.log(`::error title=Tab check failed::${failures.join(' || ').slice(0, 900)}`);
  process.exit(1);
}

console.log('tab-check: Files and Settings render as designed');
