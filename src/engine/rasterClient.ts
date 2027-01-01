import type { ByteArray, PageRasterizer, RasterOptions, RasterPage } from './types';

/**
 * Client side of the raster worker.
 *
 * One worker per session, one open document per byte instance, and a strict health flag:
 * if the worker cannot start, crashes, or takes too long on the first job, we permanently
 * fall back to the main-thread renderer so a tool never fails because of this optimisation.
 */

const FIRST_JOB_TIMEOUT_MS = 20_000;
const JOB_TIMEOUT_MS = 60_000;

type Health = 'unknown' | 'ok' | 'off';

interface Pending {
  resolve: (value: RasterPage) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

let worker: Worker | null = null;
let health: Health = 'unknown';
let nextRequestId = 1;
const pending = new Map<number, Pending>();
const sessions = new WeakMap<ByteArray, number>();
const usedSessionIds = new Set<number>();

function supportsWorkerRaster(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    // A 2D OffscreenCanvas context is the actual requirement.
    (() => {
      try {
        return new OffscreenCanvas(1, 1).getContext('2d') !== null;
      } catch {
        return false;
      }
    })()
  );
}

export function workerRasterSupported(): boolean {
  return supportsWorkerRaster() && health !== 'off';
}

/** Test seam: forget everything (worker, sessions, health). */
export function resetRasterWorker(): void {
  worker?.terminate();
  worker = null;
  health = 'unknown';
  for (const entry of pending.values()) {
    clearTimeout(entry.timer);
    entry.reject(new Error('Raster worker was reset'));
  }
  pending.clear();
  usedSessionIds.clear();
}

function failAll(reason: string): void {
  health = 'off';
  for (const entry of pending.values()) {
    clearTimeout(entry.timer);
    entry.reject(new Error(reason));
  }
  pending.clear();
  worker?.terminate();
  worker = null;
}

function startWorker(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL('./rasterWorker.ts', import.meta.url), { type: 'module' });
  instance.onmessage = (event: MessageEvent<{ type: string; id: number; data?: ArrayBuffer; width?: number; height?: number; mimeType?: string; message?: string }>) => {
    const message = event.data;
    if (message.type === 'opened') {
      health = 'ok';
      return;
    }
    if (message.type === 'rendered' || message.type === 'error') {
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.type === 'error') {
        entry.reject(new Error(message.message ?? 'Raster worker failed'));
        return;
      }
      entry.resolve({
        data: new Uint8Array(message.data ?? new ArrayBuffer(0)),
        mimeType: message.mimeType === 'image/png' ? 'image/png' : 'image/jpeg',
        width: message.width ?? 0,
        height: message.height ?? 0,
      });
    }
  };
  instance.onerror = () => failAll('Raster worker crashed');
  instance.onmessageerror = () => failAll('Raster worker could not read a message');
  worker = instance;
  return instance;
}

function openSession(bytes: ByteArray): number {
  const existing = sessions.get(bytes);
  if (existing !== undefined) return existing;
  const id = nextRequestId++;
  usedSessionIds.add(id);
  sessions.set(bytes, id);
  // Copy once into a transferable buffer: the worker owns the parse, the UI keeps its bytes.
  const copy = new Uint8Array(bytes).buffer;
  startWorker().postMessage({ type: 'open', id, bytes: copy }, [copy]);
  return id;
}

/** Renders one page inside the worker. Throws so the caller can fall back. */
export async function rasterizeInWorker(
  bytes: ByteArray,
  pageIndex: number,
  options: RasterOptions,
): Promise<RasterPage> {
  if (!supportsWorkerRaster() || health === 'off') throw new Error('Raster worker unavailable');
  let id: number;
  let instance: Worker;
  try {
    id = openSession(bytes);
    instance = startWorker();
  } catch (error) {
    failAll('Raster worker could not start');
    throw error instanceof Error ? error : new Error('Raster worker could not start');
  }
  const requestId = nextRequestId++;

  return await new Promise<RasterPage>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      // A hung first job means the environment cannot do this; never hang a tool.
      failAll('Raster worker timed out');
      reject(new Error('Raster worker timed out'));
    }, health === 'unknown' ? FIRST_JOB_TIMEOUT_MS : JOB_TIMEOUT_MS);

    pending.set(requestId, { resolve, reject, timer });
    instance.postMessage({
      type: 'render',
      id,
      pageIndex,
      scale: options.scale,
      format: options.format,
      quality: options.quality ?? 0.8,
      background: options.background,
      grayscale: options.grayscale,
    });
  });
}

/**
 * The rasterizer the tools get: worker when the environment supports it, main thread otherwise,
 * and a permanent downgrade the first time the worker misbehaves.
 */
export function workerRasterizer(fallback: PageRasterizer): PageRasterizer {
  return async (bytes, pageIndex, options) => {
    if (!workerRasterSupported()) return fallback(bytes, pageIndex, options);
    try {
      return await rasterizeInWorker(bytes, pageIndex, options);
    } catch {
      return fallback(bytes, pageIndex, options);
    }
  };
}
