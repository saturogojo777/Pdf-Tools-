// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { createSamplePdf } from '@/engine/sample';
import { formatBytes, secondsLabel, shortName } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { createTimerRegistry } from '@/state/toast';

/**
 * Adversarial probes for the small, real defects that normal flows never touch:
 * format edges, silent data loss on selection limits, and leaked timers.
 */

describe('format helpers', () => {
  it('reports an empty file as 0 B, not 0 KB', () => {
    expect(formatBytes(0)).toBe('0 B');
  });

  it('keeps byte precision below 1 KB', () => {
    expect(formatBytes(1)).toBe('1 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1024)).toBe('1.00 KB');
  });

  it('never returns NaN for non-finite durations', () => {
    expect(secondsLabel(Number.POSITIVE_INFINITY)).toBe('0s');
    expect(secondsLabel(Number.NaN)).toBe('under a second');
  });

  it('never truncates a name longer than the requested budget', () => {
    for (const max of [5, 8, 12]) {
      expect(shortName('x'.repeat(40), max).length).toBeLessThanOrEqual(max);
      expect(shortName(`${'y'.repeat(30)}.pdf`, max).length).toBeLessThanOrEqual(max);
    }
  });
});

describe('selection limits', () => {
  it('tells the user when extra files are dropped, instead of silently ignoring them', async () => {
    const a = await createSamplePdf('field-notes');
    const b = await createSamplePdf('invoice');
    const files = [
      new File([a.bytes as unknown as BlobPart], 'one.pdf', { type: 'application/pdf' }),
      new File([b.bytes as unknown as BlobPart], 'two.pdf', { type: 'application/pdf' }),
    ];

    const { result } = renderHook(() => usePdfSelection({ multiple: true, maxFiles: 1 }));
    await act(async () => {
      await result.current.addFiles(files);
    });

    await waitFor(() => expect(result.current.files).toHaveLength(1));
    expect(result.current.rejections.length).toBeGreaterThan(0);
    expect(result.current.rejections[0]?.message.toLowerCase()).toContain('limit');
  });
});

describe('toast timers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('clears every pending dismiss when the registry is torn down', () => {
    const registry = createTimerRegistry();
    const fired = vi.fn();

    registry.schedule('a', fired, 1000);
    registry.schedule('b', fired, 2000);
    expect(registry.size).toBe(2);
    expect(vi.getTimerCount()).toBe(2);

    registry.clearAll();
    expect(registry.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(5000);
    expect(fired).not.toHaveBeenCalled();
  });

  it('re-scheduling the same id replaces the old timer', () => {
    const registry = createTimerRegistry();
    const first = vi.fn();
    const second = vi.fn();

    registry.schedule('same', first, 1000);
    registry.schedule('same', second, 1000);
    expect(registry.size).toBe(1);

    vi.advanceTimersByTime(1500);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

/**
 * Device report (2027-01-01): "screen goes black after processing" and "switching screens lags".
 * These probes pin the three structural fixes: no route may reach the crash screen, a crash
 * renders a recovery card instead of a blank WebView, and thumbnails do no work until visible.
 */
describe('screen resilience', () => {
  beforeEach(() => {
    localStorage.clear();
    window.location.hash = '/';
  });

  it('renders every route, including all tools, without the crash screen', async () => {
    const { App } = await import('@/App');
    const { TOOLS } = await import('@/tools/registry');
    const routes = ['/', '/tools', '/files', '/settings', '/reader', ...TOOLS.map((tool) => tool.route)];

    for (const route of routes) {
      window.location.hash = route;
      const view = render(<App />);
      await waitFor(() => expect(screen.getByTestId('app-shell')).toBeTruthy(), { timeout: 8000 });
      const slug = route === '/' ? 'home' : route.replace(/^\//, '').replace(/\//g, '-');
      await waitFor(() => expect(screen.getByTestId(`screen-${slug}`)).toBeTruthy(), { timeout: 8000 });
      expect(screen.queryByTestId('error-boundary')).toBeNull();
      view.unmount();
    }
  });

  it('turns a crashed screen into a recovery card instead of a blank app', async () => {
    const { ErrorBoundary } = await import('@/components/ErrorBoundary');
    const boom = vi.spyOn(console, 'error').mockImplementation(() => {});

    const Exploding = () => {
      throw new Error('renderer exploded');
    };

    render(
      <ErrorBoundary onHome={() => {}}>
        <Exploding />
      </ErrorBoundary>,
    );

    expect(screen.getByTestId('error-boundary')).toBeTruthy();
    expect(screen.getByTestId('error-boundary-detail').textContent).toContain('renderer exploded');
    expect(screen.getByTestId('error-boundary-retry')).toBeTruthy();
    expect(screen.getByTestId('error-boundary-home')).toBeTruthy();
    boom.mockRestore();
  });

  it('defers a thumbnail render until the thumbnail is actually on screen', async () => {
    const { PageThumb } = await import('@/components/ui/PageThumb');
    const { createSamplePdf } = await import('@/engine/sample');

    type Entry = { isIntersecting: boolean };
    let fire: ((entries: Entry[]) => void) | null = null;
    class FakeObserver {
      constructor(callback: (entries: Entry[]) => void) {
        fire = callback;
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    const original = globalThis.IntersectionObserver;
    // @ts-expect-error test double
    globalThis.IntersectionObserver = FakeObserver;

    try {
      const sample = await createSamplePdf('field-notes');
      render(<PageThumb bytes={sample.bytes} pageIndex={0} testId="lazy-thumb" />);

      // Off-screen: skeleton only, and no pdf.js work has started.
      expect(screen.getByTestId('lazy-thumb-skeleton')).toBeTruthy();
      await new Promise((resolve) => setTimeout(resolve, 120));
      expect(screen.getByTestId('lazy-thumb-skeleton')).toBeTruthy();

      // Scrolls into view: the render is allowed to start (and settles either way in jsdom).
      await act(async () => {
        fire?.([{ isIntersecting: true }]);
      });
      await waitFor(() => expect(screen.queryByTestId('lazy-thumb-skeleton')).toBeNull(), { timeout: 4000 });
    } finally {
      globalThis.IntersectionObserver = original;
    }
  });
});
