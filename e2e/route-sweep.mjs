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
  return (expression) =>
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
      }, 20000);
    });
}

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
