// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LruCache } from '@/lib/lru';
import type { RasterPage } from '@/engine/types';

/**
 * Phase 2 — performance core.
 *
 * Three contracts, each one a real regression we could ship by accident:
 *  1. the document LRU never grows past its cap and releases what it evicts;
 *  2. a persisted thumbnail round-trips through IndexedDB;
 *  3. the worker rasterizer always degrades to the main thread instead of failing a tool.
 */

describe('document LRU', () => {
  it('caps the number of open documents and releases the oldest', () => {
    const evicted: string[] = [];
    const cache = new LruCache<string, number>(2, (key) => evicted.push(key));

    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3); // 'a' is the least recently used

    expect(cache.size).toBe(2);
    expect(cache.has('a')).toBe(false);
    expect(evicted).toEqual(['a']);
  });

  it('a read counts as use, so the active document survives', () => {
    const evicted: string[] = [];
    const cache = new LruCache<string, number>(2, (key) => evicted.push(key));
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a'); // 'a' is now the most recent
    cache.set('c', 3);

    expect(cache.has('a')).toBe(true);
    expect(cache.has('b')).toBe(false);
    expect(evicted).toEqual(['b']);
  });

  it('clear() releases everything it held', () => {
    const evicted: string[] = [];
    const cache = new LruCache<string, number>(4, (key) => evicted.push(key));
    cache.set('a', 1);
    cache.set('b', 2);
    cache.clear();
    expect(cache.size).toBe(0);
    expect(evicted.sort()).toEqual(['a', 'b']);
  });

  it('refuses a nonsense limit instead of silently caching nothing', () => {
    expect(() => new LruCache<string, number>(0)).toThrow();
  });
});

describe('persisted thumbnails', () => {
  beforeEach(async () => {
    const { clearThumbs } = await import('@/lib/thumbStore');
    await clearThumbs();
  });

  it('round-trips a thumbnail and forgets it on delete', async () => {
    const { getThumb, putThumb, deleteThumb } = await import('@/lib/thumbStore');
    await putThumb('doc-1', { bytes: new Uint8Array([1, 2, 3, 4]), width: 200, forSize: 1234 });

    const stored = await getThumb('doc-1');
    expect(stored?.width).toBe(200);
    expect(stored?.forSize).toBe(1234);
    expect([...(stored?.bytes ?? [])]).toEqual([1, 2, 3, 4]);

    await deleteThumb('doc-1');
    expect(await getThumb('doc-1')).toBeNull();
  });

  it('returns null for a document that was never captured', async () => {
    const { getThumb } = await import('@/lib/thumbStore');
    expect(await getThumb('never-seen')).toBeNull();
  });

  it('clear() empties the whole cache', async () => {
    const { clearThumbs, getThumb, putThumb } = await import('@/lib/thumbStore');
    await putThumb('a', { bytes: new Uint8Array([1]), width: 200, forSize: 10 });
    await putThumb('b', { bytes: new Uint8Array([2]), width: 200, forSize: 20 });
    await clearThumbs();
    expect(await getThumb('a')).toBeNull();
    expect(await getThumb('b')).toBeNull();
  });
});

describe('worker rasterizer fallback', () => {
  const raster = (width: number): RasterPage => ({
    data: new Uint8Array([1]),
    mimeType: 'image/jpeg',
    width,
    height: 1,
  });

  it('uses the main-thread fallback when the environment has no Worker/OffscreenCanvas', async () => {
    const { workerRasterSupported, workerRasterizer } = await import('@/engine/rasterClient');
    expect(workerRasterSupported()).toBe(false); // jsdom
    const fallback = vi.fn(async () => raster(10));
    const result = await workerRasterizer(fallback)(new Uint8Array([1]), 0, { scale: 1, format: 'jpeg' });
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(result.width).toBe(10);
  });

  it('falls back and stays off when the worker cannot even be constructed', async () => {
    const { resetRasterWorker, workerRasterSupported, workerRasterizer } = await import('@/engine/rasterClient');
    resetRasterWorker();

    const originalWorker = globalThis.Worker;
    const originalCanvas = globalThis.OffscreenCanvas;
    // Environment *claims* to support it, then the constructor throws like a locked-down WebView.
    // @ts-expect-error test double
    globalThis.OffscreenCanvas = class {
      getContext() {
        return {};
      }
    };
    // @ts-expect-error test double
    globalThis.Worker = class {
      constructor() {
        throw new Error('workers are blocked');
      }
    };

    try {
      expect(workerRasterSupported()).toBe(true);
      const fallback = vi.fn(async () => raster(20));
      const result = await workerRasterizer(fallback)(new Uint8Array([1]), 0, { scale: 1, format: 'jpeg' });
      expect(result.width).toBe(20);
      // Permanently downgraded: no retry on every page of a 239-page job.
      expect(workerRasterSupported()).toBe(false);
    } finally {
      globalThis.Worker = originalWorker;
      globalThis.OffscreenCanvas = originalCanvas;
      resetRasterWorker();
    }
  });
});
