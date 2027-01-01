/**
 * Shared Vitest setup. Engine specs run in Node; DOM specs opt in with
 * `// @vitest-environment jsdom`, and only those receive browser shims.
 */
import { afterEach, vi } from 'vitest';

let cleanupDom: (() => void) | undefined;

if (typeof window !== 'undefined') {
  // Real IndexedDB semantics in DOM tests, backed by an in-memory implementation.
  await import('fake-indexeddb/auto');
  // Vitest reuses a worker process for several test files, so a database left behind by the
  // previous file would leak into the next one (a library of documents where a test expects the
  // empty state, for example). This setup runs once per file, before that file's imports, so each
  // file gets a factory that has never been opened. That is what finally explained a red CI run
  // that no local single-file run could reproduce.
  const { IDBFactory } = await import('fake-indexeddb');
  globalThis.indexedDB = new IDBFactory();
  // Vitest runs without globals, so Testing Library's implicit auto-cleanup is not
  // registered. Unmount every tree explicitly before wiping the DOM; otherwise
  // React keeps references to removed nodes (and to portalled dialogs).
  const { cleanup } = await import('@testing-library/react');
  cleanupDom = cleanup;
  // Testing Library's 1 s default is fine on a fast laptop and tight on a shared CI runner that is
  // also running a Gradle build. A slow machine should not look like a broken screen, so the poll
  // window is longer; it still fails fast when a screen genuinely never appears.
  const { configure } = await import('@testing-library/dom');
  configure({ asyncUtilTimeout: 4000 });
}

const isDom = typeof window !== 'undefined' && typeof document !== 'undefined';

if (isDom) {
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }

  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }

  if (!globalThis.IntersectionObserver) {
    // jsdom never computes layout, so a lazy list would otherwise stay on its skeleton forever.
    // Report every observed node as on-screen on the next microtask, which is how the app behaves
    // when it cannot observe at all.
    globalThis.IntersectionObserver = class {
      root = null;
      rootMargin = '';
      thresholds = [];
      private readonly handler: IntersectionObserverCallback;
      constructor(handler: IntersectionObserverCallback) {
        this.handler = handler;
      }
      observe(target: Element) {
        queueMicrotask(() => {
          this.handler(
            [{ isIntersecting: true, target, intersectionRatio: 1 } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
        });
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;
  }

  // jsdom has no blob URL registry, and the app leans on it for every page bitmap and preview.
  // A tiny registry keeps the real code path (create → display → revoke) under test.
  if (typeof URL.createObjectURL !== 'function') {
    const registry = new Map<string, Blob>();
    let counter = 0;
    URL.createObjectURL = ((blob: Blob) => {
      counter += 1;
      const url = `blob:pageforge/${counter}`;
      registry.set(url, blob);
      return url;
    }) as typeof URL.createObjectURL;
    URL.revokeObjectURL = ((url: string) => {
      registry.delete(url);
    }) as typeof URL.revokeObjectURL;
  }

  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn();
  }

  if (!Element.prototype.animate) {
    Element.prototype.animate = vi.fn(() => ({
      finished: Promise.resolve(),
      cancel: vi.fn(),
      play: vi.fn(),
      pause: vi.fn(),
      reverse: vi.fn(),
      finish: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      onfinish: null,
      currentTime: 0,
      playbackRate: 1,
      playState: 'finished',
      effect: null,
      startTime: 0,
      id: '',
      pending: false,
      replaceState: 'active',
      timeline: null,
      commitStyles: vi.fn(),
      persist: vi.fn(),
      updatePlaybackRate: vi.fn(),
      oncancel: null,
      ready: Promise.resolve(),
    })) as unknown as Element['animate'];
  }
}

afterEach(() => {
  if (isDom) {
    cleanupDom?.();
    document.body.innerHTML = '';
  }
});
