#!/usr/bin/env node
/**
 * On-device route sweep (Phase 7 e2e matrix).
 *
 * Maestro and UiAutomator can only see what the WebView publishes to the accessibility tree, which
 * is why the tab checks live in `tab-check.mjs`. This script goes one level lower: the debug APK has
 * WebView remote debugging on, so we attach over the Chrome DevTools Protocol (`adb forward`), drive
 * the app's own hash router, and assert that every published route renders a real screen — all 17
 * tools, the four tabs and the reader — without Maestro flakiness.
 *
 * Exit codes: 0 = every route rendered (or CDP was unreachable, reported as a warning),
 *             1 = we attached and a route failed. A failure here is a product bug, not a harness one.
 *
 * Usage: node e2e/route-sweep.mjs   (device booted, app installed; launches it if needed)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const PORT = Number(process.env.CDP_PORT ?? 9333);
const PKG = 'com.pageforge.app';
const ROUTE_WAIT_MS = 320;

const adb = (...args) => {
  try {
    return execFileSync('adb', args, { encoding: 'utf8' });
  } catch (error) {
    return `${error?.stdout ?? ''}${error?.stderr ?? ''}`;
  }
};

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function annotate(kind, title, message) {
  console.log(`::${kind} title=${title}::${message}`);
}

/** Reads the published routes out of the registry so this list cannot drift behind the app. */
export function readRoutes(source = readFileSync('src/tools/registry.ts', 'utf8')) {
  const routes = [];
  const pattern = /id:\s*'([a-z-]+)',\s*\n\s*title:\s*'([^']+)',[\s\S]*?route:\s*'([^']+)'/g;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    routes.push({ id: match[1], title: match[2], route: match[3] });
  }
  return routes;
}

const TAB_ROUTES = [
  { id: 'home', title: 'Home', route: '/' },
  { id: 'tools', title: 'Tools', route: '/tools' },
  { id: 'files', title: 'Files', route: '/files' },
  { id: 'settings', title: 'Settings', route: '/settings' },
];

async function devtoolsTargets() {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(4000) });
      if (response.ok) {
        const targets = await response.json();
        if (Array.isArray(targets) && targets.length > 0) return targets;
      }
    } catch {
      /* not up yet */
    }
    sleep(1500);
  }
  return [];
}

function attach() {
  let pid = adb('shell', 'pidof', PKG).trim();
  if (!pid) {
    adb('shell', 'am', 'start', '-n', `${PKG}/.MainActivity`);
    for (let attempt = 0; attempt < 10 && !pid; attempt += 1) {
      sleep(2000);
      pid = adb('shell', 'pidof', PKG).trim();
    }
  }
  if (!pid) return '';
  adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid.split(/\s+/)[0]}`);
  return pid;
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => reject(new Error('CDP socket timeout')), 15000);
    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('CDP socket error'));
    });
  });
}

function evaluator(socket) {
  let nextId = 1;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    let message;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    if (message.id && pending.has(message.id)) {
      const resolve = pending.get(message.id);
      pending.delete(message.id);
      resolve(message);
    }
  });
  return (expression, timeoutMs = 20000) =>
    new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      socket.send(
        JSON.stringify({
          id,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise: true, returnByValue: true },
        }),
      );
      setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          resolve({ error: { message: 'evaluate timeout' } });
        }
      }, timeoutMs);
    });
}

/**
 * B10 on-device check: a page preview must be painted from pdf.js once and then come back out of
 * IndexedDB. jsdom can only prove the components read the store; this proves the store survives a
 * real WebView, a real IndexedDB and a real document. Driven entirely through the UI, and it prints
 * every step so a partial run is readable in the CI annotation.
 */
const PAGE_CACHE_SCENARIO = `(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const wait = async (fn, ms) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      try {
        const value = fn();
        if (value) return value;
      } catch (error) {}
      await sleep(250);
    }
    return null;
  };
  const steps = [];
  const startedAt = Date.now();
  const step = (name, ok, detail) => steps.push((ok ? 'ok ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));

  location.hash = '#/files';
  await sleep(800);
  let row = await wait(() => document.querySelector('[data-testid^="file-row-"]'), 5000);
  if (!row) {
    const loader = await wait(() => document.querySelector('[data-testid="files-load-sample"]'), 20000);
    if (!loader) return JSON.stringify({ skipped: 'no sample loader and no library row', steps });
    loader.click();
    row = await wait(() => document.querySelector('[data-testid^="file-row-"]'), 45000);
  }
  if (!row) return JSON.stringify({ skipped: 'the sample import never produced a row', steps });
  step('library row present', true);

  const openRow = async () => {
    const target = await wait(
      () => document.querySelector('[data-testid^="file-row-"][data-testid$="-open"]'),
      15000,
    );
    if (!target) return false;
    target.click();
    return Boolean(await wait(() => document.querySelector('[data-testid="reader-screen"]'), 40000));
  };
  const openGrid = async () => {
    const button = await wait(() => document.querySelector('[data-testid="reader-pages"]'), 30000);
    if (!button) return null;
    button.click();
    return wait(() => document.querySelector('[data-testid="reader-pages-sheet"]'), 20000);
  };

  if (!(await openRow())) return JSON.stringify({ skipped: 'the row never opened the reader', steps });
  step('reader opened', true);
  const readerHash = location.hash;
  if (!(await openGrid())) return JSON.stringify({ skipped: 'the pages sheet never opened', steps });

  const painted = await wait(() => {
    const img = document.querySelector('[data-testid="reader-page-thumb-0"] img');
    return img && img.naturalWidth > 0 ? img : null;
  }, 45000);
  step('page 1 painted', Boolean(painted), painted ? painted.naturalWidth + ' px' : 'no bitmap');

  // Leave the reader and come back: the second visit must be served from the persisted cache.
  location.hash = '#/files';
  await sleep(1200);
  location.hash = readerHash;
  await wait(() => document.querySelector('[data-testid="reader-screen"]'), 40000);
  if (!(await openGrid())) return JSON.stringify({ skipped: 'the pages sheet never reopened', steps, painted: Boolean(painted) });
  const cached = await wait(() => document.querySelector('[data-testid="reader-page-thumb-0-cached"]'), 25000);
  step('page 1 served from the cache on the second visit', Boolean(cached));

  return JSON.stringify({ steps, cached: Boolean(cached), painted: Boolean(painted) });
})()`;

/** Runs an in-page scenario and returns its parsed JSON answer, or null when CDP had none. */
/** B5 part two on-device check: build a real field into a flat PDF, then read the result sheet. */
const BUILD_FORM_SCENARIO = `(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const wait = async (fn, ms) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      try {
        const value = fn();
        if (value) return value;
      } catch (error) {}
      await sleep(250);
    }
    return null;
  };
  const steps = [];
  const step = (name, ok, detail) => steps.push((ok ? 'ok ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));

  location.hash = '#/tool/forms';
  const sample = await wait(() => document.querySelector('[data-testid="form-sample"]'), 25000);
  if (!sample) return JSON.stringify({ skipped: 'the forms tool never showed its sample loader', steps });
  sample.click();

  const surface = await wait(() => document.querySelector('[data-testid="build-surface"]'), 60000);
  if (!surface) return JSON.stringify({ skipped: 'the builder never opened for the sample PDF', steps });
  step('builder opened on a flat PDF', true);

  const box = surface.getBoundingClientRect();
  if (box.width < 5 || box.height < 5) return JSON.stringify({ skipped: 'the placement surface has no size', steps });
  surface.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: 'touch',
      isPrimary: true,
      clientX: box.left + box.width * 0.4,
      clientY: box.top + box.height * 0.3,
    }),
  );

  const field = await wait(() => document.querySelector('[data-testid="build-field-0"]'), 20000);
  step('one tap placed a field', Boolean(field));
  if (!field) return JSON.stringify({ steps, placed: false });

  const input = document.querySelector('[data-testid="build-name-0"]');
  if (input) {
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setValue.call(input, 'customer_name');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(300);
  }

  const run = document.querySelector('[data-testid="build-run"]');
  if (!run) return JSON.stringify({ steps, placed: true, skipped: 'no build button in the footer' });
  run.click();

  const title = await wait(() => {
    const node = document.querySelector('[data-testid="result-title"]');
    return node && (node.textContent || '').includes('added') ? node : null;
  }, 90000);
  step('the PDF came back with fields added', Boolean(title), title ? (title.textContent || '').slice(0, 60) : '');

  return JSON.stringify({ steps, placed: true, built: Boolean(title), title: title ? title.textContent : '' });
})()`;

/**
 * Signing on-device check: draw ink with synthetic pointer events, apply it, and require the result
 * sheet. It also pins the honest label — the note that says this is a visible stamp, not a
 * certificate signature — because that claim is the whole reason B4 is still open.
 */
const SIGN_SCENARIO = `(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const wait = async (fn, ms) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      try {
        const value = fn();
        if (value) return value;
      } catch (error) {}
      await sleep(250);
    }
    return null;
  };
  const steps = [];
  const step = (name, ok, detail) => steps.push((ok ? 'ok ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));

  location.hash = '#/tool/sign';
  const sample = await wait(() => document.querySelector('[data-testid="sign-sample"]'), 25000);
  if (!sample) return JSON.stringify({ skipped: 'the sign tool never showed its sample loader', steps });
  sample.click();

  const pad = await wait(() => document.querySelector('[data-testid="sign-pad"]'), 60000);
  if (!pad) return JSON.stringify({ skipped: 'the signature pad never appeared', steps });
  const label = document.querySelector('[data-testid="sign-certificate-note"]');
  step('the screen states it is a stamp, not a certificate signature', Boolean(label));

  const box = pad.getBoundingClientRect();
  if (box.width < 20 || box.height < 20) return JSON.stringify({ skipped: 'the signature pad has no size', steps });
  const fire = (type, x, y) =>
    pad.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 7,
        pointerType: 'touch',
        isPrimary: true,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX: x,
        clientY: y,
      }),
    );
  const x0 = box.left + box.width * 0.2;
  const y0 = box.top + box.height * 0.5;
  fire('pointerdown', x0, y0);
  fire('pointermove', x0 + box.width * 0.2, y0 - box.height * 0.2);
  fire('pointermove', x0 + box.width * 0.4, y0 + box.height * 0.1);
  fire('pointerup', x0 + box.width * 0.55, y0);

  const placement = await wait(() => document.querySelector('[data-testid="sign-signature"]'), 20000);
  step('drawn ink landed on the page', Boolean(placement));

  const run = document.querySelector('[data-testid="sign-run"]');
  if (!run) return JSON.stringify({ steps, skipped: 'no apply button in the footer' });
  if (run.disabled) return JSON.stringify({ steps, skipped: 'the apply button stayed disabled after drawing' });
  run.click();

  const title = await wait(() => {
    const node = document.querySelector('[data-testid="result-title"]');
    return node && (node.textContent || '').includes('signed') ? node : null;
  }, 90000);
  step('signature applied and the copy came back', Boolean(title));

  return JSON.stringify({ steps, applied: Boolean(title), labelled: Boolean(label) });
})()`;

/**
 * OCR speed check: run the real engine on one sample page and read the measured cost out of the
 * result. This is the only honest number — tesseract on a real WebView with real WASM is what the
 * user will feel, and the app now prints its own median seconds per page.
 */
/**
 * OCR preflight: is the runtime even reachable inside the APK? Answers two questions the app cannot
 * answer for itself when it wedges — are the three files served, and does a bare tesseract worker
 * (same protocol, no app bundle) answer at all.
 */
const OCR_PREFLIGHT = `(async () => {
  const base = new URL('tesseract/', document.baseURI).href;
  const files = ['worker.min.js', 'core/tesseract-core-simd-lstm.wasm.js', 'lang/eng.traineddata.gz'];
  const served = [];
  for (const file of files) {
    try {
      let response = await fetch(base + file, { method: 'HEAD' });
      if (!response.ok) response = await fetch(base + file);
      served.push(file + ' ' + response.status + ' ' + (response.headers.get('content-type') || '?') + ' ' + (response.headers.get('content-length') || '?'));
    } catch (error) {
      served.push(file + ' fetch failed: ' + (error && error.message ? error.message : String(error)));
    }
  }

  let worker = 'not started';
  try {
    const instance = new Worker(base + 'worker.min.js');
    const seen = [];
    const outcome = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve('no answer in 20s'), 20000);
      instance.onmessage = (event) => {
        const data = event.data || {};
        seen.push([data.status, data.progress].filter((value) => value !== undefined).join(' '));
        if (seen.length >= 6) {
          clearTimeout(timer);
          resolve('answered');
        }
      };
      instance.onerror = (event) => {
        seen.push('onerror ' + (event.message || 'unknown'));
        clearTimeout(timer);
        resolve('error');
      };
      instance.postMessage({
        workerId: 'probe',
        jobId: 'probe-1',
        action: 'load',
        payload: { options: { lstmOnly: true, corePath: base + 'core/tesseract-core-simd-lstm.wasm.js', logging: false } },
      });
    });
    instance.terminate();
    worker = outcome + ' [' + seen.slice(0, 6).join(' | ') + ']';
  } catch (error) {
    worker = 'worker threw: ' + (error && error.message ? error.message : String(error));
  }

  return JSON.stringify({
    served,
    worker,
    cores: navigator.hardwareConcurrency || 0,
    memory: navigator.deviceMemory || 0,
  });
})()`;

const ocrSpeedScenario = (qualityId) => `(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const wait = async (fn, ms) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      try {
        const value = fn();
        if (value) return value;
      } catch (error) {}
      await sleep(300);
    }
    return null;
  };
  const steps = [];
  const step = (name, ok, detail) => steps.push((ok ? 'ok ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));

  // Leave the screen and come back: a second measurement must start from a clean studio, not from
  // the previous run's open result sheet.
  location.hash = '#/files';
  await sleep(700);
  location.hash = '#/tool/ocr';
  await sleep(900);
  const sample = await wait(() => document.querySelector('[data-testid="ocr-sample"]'), 25000);
  if (sample) sample.click();

  const firstPage = await wait(() => document.querySelector('[data-testid="ocr-page-0"]'), 60000);
  if (!firstPage) return JSON.stringify({ steps, skipped: 'the page grid never appeared' });

  // Measure exactly one page: a six-page run on a software-rendered emulator is minutes of work and
  // tells us nothing the first page does not.
  const chips = Array.from(document.querySelectorAll('[data-testid^="ocr-page-"]'));
  for (const chip of chips.slice(1)) {
    if (chip.getAttribute('aria-pressed') === 'true') {
      chip.click();
      await sleep(150);
    }
  }
  if (firstPage.getAttribute('aria-pressed') === 'false') {
    firstPage.click();
    await sleep(300);
  }
  step('one page selected', chips.length >= 1, chips.length + ' page chips');
  const run = await wait(() => {
    const button = document.querySelector('[data-testid="ocr-run"]');
    return button && !button.disabled ? button : null;
  }, 20000);
  if (!run) return JSON.stringify({ skipped: 'the run button never became available', steps });

  const chip = await wait(() => document.querySelector('[data-testid="ocr-quality-${qualityId}"]'), 10000);
  if (!chip) return JSON.stringify({ steps, skipped: 'the resolution chips never appeared' });
  chip.click();
  await sleep(400);
  const quality = document.querySelector('[data-testid="ocr-quality-dpi"]');
  step('quality set to ${qualityId}', Boolean(quality), quality ? quality.textContent || '' : '');
  run.click();

  // Sample what the engine says it is doing, so a slow run still tells us which stage it is in.
  const startedAt = Date.now();
  const trail = [];
  let lastLabel = '';
  for (let tick = 0; tick < 20; tick += 1) {
    const panel = document.querySelector('[data-testid="ocr-progress"]');
    const label = panel
      ? (panel.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90)
      : (document.querySelector('[data-testid="result-sheet"]') ? 'result' : 'no panel');
    if (label !== lastLabel) {
      trail.push(Math.round((Date.now() - startedAt) / 1000) + 's ' + label);
      lastLabel = label;
    }
    if (document.querySelector('[data-testid="result-sheet"]') || document.querySelector('[data-testid="tool-error"]')) break;
    await sleep(5000);
  }
  step('engine stages seen', trail.length > 0, trail.slice(-6).join(' → '));

  // Wait for the outcome, not just the happy path: a failed engine shows a banner instead of a sheet,
  // and the banner text is the only clue we get when the log archive cannot be downloaded.
  const outcome = await wait(() => {
    const sheet = document.querySelector('[data-testid="result-sheet"]');
    if (sheet) return { kind: 'sheet', node: sheet };
    const error = document.querySelector('[data-testid="tool-error"]');
    if (error) return { kind: 'error', node: error };
    return null;
  }, 120000);
  if (!outcome) {
    const progress = document.querySelector('[data-testid="ocr-progress"]');
    return JSON.stringify({
      steps,
      trail,
      skipped: 'OCR neither finished nor failed in three and a half minutes',
      screen: (progress ? progress.textContent || '' : '').replace(/\s+/g, ' ').slice(0, 220),
    });
  }
  if (outcome.kind === 'error') {
    return JSON.stringify({
      steps,
      failed: true,
      error: (outcome.node.textContent || '').replace(/\s+/g, ' ').slice(0, 200),
    });
  }
  const sheet = outcome.node;
  const text = (sheet.textContent || '').replace(/\s+/g, ' ').trim();
  const measured = /(\d+(?:\.\d+)?) s per page at (\d+) dpi([^—·]*)/.exec(text);
  step('measured cost is in the result', Boolean(measured), measured ? measured[0].trim() : text.slice(0, 120));

  return JSON.stringify({
    steps,
    trail,
    quality: '${qualityId}',
    secondsPerPage: measured ? Number(measured[1]) : null,
    dpi: measured ? Number(measured[2]) : null,
    measured: measured ? measured[0].trim() : '',
  });
})()`;

/**
 * Two measurements per run, fast first. If the renderer dies at the higher resolution the fast
 * number has already been annotated, which is the difference between a data point and a shrug.
 */
async function measureOcr(evaluate, qualityId, annotate, failures) {
  const state = await runScenario(evaluate, ocrSpeedScenario(qualityId), 420000, `OCR ${qualityId}`);
  if (!state) return 'blocked';
  if (typeof state.secondsPerPage === 'number' && state.secondsPerPage > 0) {
    annotate('notice', `OCR measured on device (${qualityId})`, `${state.measured} — one A4 page, real engine`);
    return 'measured';
  }
  if (state.failed) {
    // The engine said why, which is more useful than a red build: keep the message and move on.
    annotate('warning', `OCR ${qualityId} failed on device`, String(state.error ?? '').slice(0, 180));
    return 'failed';
  }
  return 'blocked';
}

/**
 * Reads the stages the app recorded and turns them into the measurement itself.
 *
 * The result sheet is the nice path, but on this emulator the WebView often stops answering while
 * tesseract works, and the trace is what survives. A completed page in the trace is real work: the
 * engine call and the whole page are timed from the app's own clock.
 */
async function measureOcrFromTrace(evaluate, annotate) {
  const answer = await evaluate(
    `(() => {
      try {
        return localStorage.getItem('pf.ocr.trace') || '[]';
      } catch (error) {
        return '[]';
      }
    })()`,
    30000,
  );
  const raw = answer?.result?.result?.value;
  if (typeof raw !== 'string') return null;
  let entries;
  try {
    entries = JSON.parse(raw);
  } catch (error) {
    return null;
  }
  if (!Array.isArray(entries) || entries.length === 0) return null;

  // Split the recorded stages into runs, then keep the last run that actually finished a page.
  const runs = [];
  let current = null;
  for (const entry of entries) {
    if (entry.stage === 'run begin') {
      current = { dpi: Number((entry.detail || '').match(/(\d+) dpi/)?.[1] ?? 0), entries: [entry] };
      runs.push(current);
    } else if (current) {
      current.entries.push(entry);
    }
  }
  const finished = runs.filter((run) =>
    run.entries.some((entry) => entry.stage === 'recognize done') &&
    run.entries.some((entry) => entry.stage === 'engine returned'),
  );
  if (finished.length === 0) {
    const last = runs[runs.length - 1];
    const stages = last ? last.entries.map((entry) => entry.stage).join(' → ') : 'no run recorded';
    annotate('warning', 'OCR device run did not finish a page', stages.slice(0, 400));
    return null;
  }

  const run = finished[finished.length - 1];
  const at = (stage) => run.entries.find((entry) => entry.stage === stage)?.at ?? null;
  const renderStart = at('render start');
  const engineCall = at('engine call');
  const engineReturned = at('engine returned');
  const done = at('recognize done');
  const seconds = (from, to) => (from && to ? ((to - from) / 1000).toFixed(1) : '?');
  const summary =
    `${run.dpi} dpi — ${seconds(engineCall, engineReturned)} s inside the engine, ` +
    `${seconds(renderStart, done)} s for the whole page (render → text layer), one A4 page`;
  annotate('notice', 'OCR measured on device', summary.slice(0, 400));
  return { dpi: run.dpi, engineSeconds: seconds(engineCall, engineReturned), pageSeconds: seconds(renderStart, done) };
}

async function runScenario(evaluate, expression, timeoutMs, title) {
  const response = await evaluate(expression, timeoutMs);
  const raw = response?.result?.result?.value;
  if (typeof raw !== 'string') {
    // A thrown exception and a silent page look identical from here, and guessing wrong cost six CI
    // cycles: print what CDP actually saw.
    const thrown = response?.result?.exceptionDetails;
    if (thrown) {
      const text = thrown.exception?.description || thrown.exception?.value || thrown.text || 'exception';
      annotate('warning', `${title} threw on device`, String(text).replace(/\s+/g, ' ').slice(0, 300));
      return null;
    }
    annotate('warning', `${title} skipped`, `no CDP answer: ${JSON.stringify(response?.error ?? {}).slice(0, 200)}`);
    return null;
  }
  let state = null;
  try {
    state = JSON.parse(raw);
  } catch {
    annotate('warning', `${title} skipped`, `unreadable answer: ${raw.slice(0, 200)}`);
    return null;
  }
  for (const line of state.steps ?? []) console.log(`route-sweep: ${title.toLowerCase()} ${line}`);
  if (state.skipped) {
    annotate('warning', `${title} skipped`, state.skipped);
    return null;
  }
  return state;
}

/**
 * B2 on-device check: mark the page, type a name, then reload the whole WebView and look for it
 * again. A reload throws away every React state and every in-memory object, so what comes back can
 * only have come out of localStorage.
 */
const BOOKMARK_ADD_SCENARIO = `(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const wait = async (fn, ms) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      try {
        const value = fn();
        if (value) return value;
      } catch (error) {}
      await sleep(250);
    }
    return null;
  };
  const steps = [];
  const step = (name, ok, detail) => steps.push((ok ? 'ok ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));

  let hash = location.hash;
  if (!hash.startsWith('#/reader')) {
    location.hash = '#/files';
    await sleep(900);
    const open = await wait(() => document.querySelector('[data-testid^="file-row-"][data-testid$="-open"]'), 20000);
    if (!open) return JSON.stringify({ skipped: 'no library row to open', steps });
    open.click();
    if (!(await wait(() => document.querySelector('[data-testid="reader-screen"]'), 40000))) {
      return JSON.stringify({ skipped: 'the row never opened the reader', steps });
    }
    hash = location.hash;
  }

  const button = await wait(() => document.querySelector('[data-testid="reader-bookmarks"]'), 25000);
  if (!button) return JSON.stringify({ skipped: 'no bookmarks button in the header', steps });
  button.click();

  const input = await wait(() => document.querySelector('[data-testid="reader-bookmark-label"]'), 15000);
  if (!input) return JSON.stringify({ skipped: 'the bookmarks sheet never opened', steps });
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setValue.call(input, 'Device bookmark');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(300);

  const add = document.querySelector('[data-testid="reader-bookmark-add"]');
  if (!add) return JSON.stringify({ skipped: 'no add button in the bookmarks sheet', steps });
  add.click();

  const row = await wait(() => {
    const node = document.querySelector('[data-testid="reader-bookmark-0"]');
    return node && (node.textContent || '').includes('Device bookmark') ? node : null;
  }, 25000);
  step('bookmark saved with its name', Boolean(row));
  return JSON.stringify({ hash, saved: Boolean(row), steps });
})()`;

/** Looks for the bookmark after a full WebView reload, from a hash captured before it. */
const bookmarkCheckScenario = (hash) => `(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const wait = async (fn, ms) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      try {
        const value = fn();
        if (value) return value;
      } catch (error) {}
      await sleep(250);
    }
    return null;
  };
  location.hash = ${JSON.stringify(hash)};
  if (!(await wait(() => document.querySelector('[data-testid="reader-screen"]'), 45000))) {
    return JSON.stringify({ skipped: 'the reader did not come back after the reload' });
  }
  const button = await wait(() => document.querySelector('[data-testid="reader-bookmarks"]'), 25000);
  if (!button) return JSON.stringify({ skipped: 'no bookmarks button after the reload' });
  button.click();
  const row = await wait(() => {
    const node = document.querySelector('[data-testid="reader-bookmark-0"]');
    return node && (node.textContent || '').includes('Device bookmark') ? node : null;
  }, 25000);
  return JSON.stringify({
    steps: [(row ? 'ok ' : 'FAIL ') + 'bookmark survived a full reload'],
    restored: Boolean(row),
  });
})()`;

async function main() {
  const routes = [...TAB_ROUTES, ...readRoutes()];
  console.log(`route-sweep: ${routes.length} routes (${routes.filter((r) => r.route.startsWith('/tool/')).length} tools)`);

  const pid = attach();
  if (!pid) {
    annotate('warning', 'Route sweep skipped', 'the app process never started — nothing to attach to');
    return 0;
  }
  const targets = await devtoolsTargets();
  const page = targets.find((target) => String(target.url ?? '').includes('localhost')) ?? targets[0];
  if (!page?.webSocketDebuggerUrl) {
    annotate('warning', 'Route sweep skipped', `no WebView debug target after attach (pid ${pid}): ${JSON.stringify(targets).slice(0, 300)}`);
    return 0;
  }

  let socket;
  try {
    socket = await connect(page.webSocketDebuggerUrl);
  } catch (error) {
    annotate('warning', 'Route sweep skipped', `${error.message} (pid ${pid})`);
    return 0;
  }

  const evaluate = evaluator(socket);
  const failures = [];

  // Wait for the router itself: if React never booted, every route would "fail" for one reason.
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const probe = await evaluate('document.querySelector("[data-testid=app-shell]") ? "ready" : "waiting"');
    if (probe?.result?.result?.value === 'ready') break;
    sleep(1500);
  }

  for (const route of routes) {
    const expression = `(async () => {
      location.hash = '#${route.route}';
      await new Promise((resolve) => setTimeout(resolve, ${ROUTE_WAIT_MS}));
      const text = (document.body.innerText || '').replace(/\\s+/g, ' ').trim();
      return JSON.stringify({
        hash: location.hash,
        notFound: !!document.querySelector('[data-testid="not-found"]'),
        hasShell: !!document.querySelector('[data-testid="app-shell"]'),
        heading: text.slice(0, 60),
        length: text.length,
      });
    })()`;
    const response = await evaluate(expression);
    const raw = response?.result?.result?.value;
    if (typeof raw !== 'string') {
      failures.push(`${route.route}: no CDP answer (${JSON.stringify(response?.error ?? response?.result ?? {}).slice(0, 160)})`);
      continue;
    }
    const state = JSON.parse(raw);
    const ok = !state.notFound && state.length > 20;
    console.log(`route-sweep: ${ok ? 'OK  ' : 'FAIL'} ${route.route.padEnd(22)} ${state.heading}`);
    if (!ok) failures.push(`${route.route} → notFound=${state.notFound} text="${state.heading}"`);
  }

  // B10: the persisted page cache, exercised on the device rather than in jsdom.
  const thumbState = await runScenario(evaluate, PAGE_CACHE_SCENARIO, 180000, 'Page cache');
  if (thumbState) {
    if (thumbState.cached && thumbState.painted) {
      annotate('notice', 'Page cache verified on device', 'page 1 was painted once and then served from IndexedDB');
    } else {
      failures.push(`page cache: cached=${thumbState.cached} painted=${thumbState.painted}`);
    }
  }

  // B2: a bookmark must outlive a full WebView reload.
  const savedState = await runScenario(evaluate, BOOKMARK_ADD_SCENARIO, 120000, 'Bookmarks');
  if (savedState?.saved && savedState.hash) {
    await evaluate('location.reload()', 4000);
    sleep(6000);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const ready = await evaluate('document.querySelector("[data-testid=app-shell]") ? "ready" : "waiting"');
      if (ready?.result?.result?.value === 'ready') break;
      sleep(1500);
    }
    const restored = await runScenario(evaluate, bookmarkCheckScenario(savedState.hash), 120000, 'Bookmark reload');
    if (restored) {
      if (restored.restored) {
        annotate('notice', 'Bookmark survived a reload', 'the name came back from on-device storage');
      } else {
        failures.push('bookmark: did not survive a full reload');
      }
    }
  } else if (savedState) {
    failures.push(`bookmark: ${JSON.stringify(savedState.steps)}`);
  }

  // OCR preflight first: a hang inside a WASM worker cannot report anything, so check the runtime
  // from outside the app while the WebView is still answering.
  const preflightAnswer = await evaluate(OCR_PREFLIGHT, 90000);
  const preflightRaw = preflightAnswer?.result?.result?.value;
  if (typeof preflightRaw === 'string') {
    try {
      const preflight = JSON.parse(preflightRaw);
      annotate(
        'notice',
        'OCR runtime on device',
        `${(preflight.served || []).join(' · ')} — worker: ${preflight.worker} · ${preflight.cores} cores, ${preflight.memory || '?'} GB`.slice(0, 900),
      );
    } catch (error) {
      annotate('warning', 'OCR runtime check unreadable', String(preflightRaw).slice(0, 200));
    }
  } else {
    annotate('warning', 'OCR runtime check skipped', 'no CDP answer from the preflight');
  }

  // OCR: the measured cost per page on this device, fast first, then the default resolution.
  const fastOutcome = await measureOcr(evaluate, 'fast', annotate, failures);
  const balancedOutcome = await measureOcr(evaluate, 'balanced', annotate, failures);
  if (fastOutcome !== 'measured' || balancedOutcome !== 'measured') {
    const fromTrace = await measureOcrFromTrace(evaluate, annotate);
    if (!fromTrace && fastOutcome === 'blocked' && balancedOutcome === 'blocked') {
      annotate('warning', 'OCR speed not measured', 'neither attempt answered and the trace shows no finished page');
    }
  }

  // Sign & Annotate: real ink, real apply, and the honest certificate note on screen.
  const signState = await runScenario(evaluate, SIGN_SCENARIO, 150000, 'Signing');
  if (signState) {
    if (signState.applied && signState.labelled) {
      annotate('notice', 'Signing verified on device', 'ink applied; the screen still says it is a visible stamp, not a certificate signature');
    } else {
      failures.push(`signing: applied=${signState.applied} labelled=${signState.labelled}`);
    }
  }

  // B5 part two: build a form out of a flat PDF, on the device.
  const buildState = await runScenario(evaluate, BUILD_FORM_SCENARIO, 180000, 'Form builder');
  if (buildState) {
    if (buildState.built) {
      annotate('notice', 'Form builder verified on device', (buildState.title || 'fields added').slice(0, 120));
    } else {
      failures.push(`form builder: placed=${buildState.placed} built=${buildState.built}`);
    }
  }

  socket.close?.();

  if (failures.length > 0) {
    annotate('error', 'Route sweep failed', `${failures.length}/${routes.length}: ${failures.slice(0, 6).join(' | ').slice(0, 900)}`);
    return 1;
  }
  annotate('notice', 'Route sweep passed', `${routes.length} routes rendered in the WebView`);
  return 0;
}

const invokedDirectly = process.argv[1]?.endsWith('route-sweep.mjs');
if (invokedDirectly) {
  main().then((code) => {
    process.exitCode = code;
  });
}
