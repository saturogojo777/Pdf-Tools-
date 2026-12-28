/**
 * Shared Vitest setup. Engine specs run in Node; DOM specs opt in with
 * `// @vitest-environment jsdom`, and only those receive browser shims.
 */
import { afterEach, vi } from 'vitest';

let cleanupDom: (() => void) | undefined;

if (typeof window !== 'undefined') {
  // Real IndexedDB semantics in DOM tests, backed by an in-memory implementation.
  await import('fake-indexeddb/auto');
  // Vitest runs without globals, so Testing Library's implicit auto-cleanup is not
  // registered. Unmount every tree explicitly before wiping the DOM; otherwise
  // React keeps references to removed nodes (and to portalled dialogs).
  const { cleanup } = await import('@testing-library/react');
  cleanupDom = cleanup;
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
    globalThis.IntersectionObserver = class {
      root = null;
      rootMargin = '';
      thresholds = [];
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;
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
