// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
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
