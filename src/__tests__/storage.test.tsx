// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { describeError } from '@/engine/errors';

/**
 * Phase 1 — storage honesty.
 *
 * Two failure modes the app used to hide:
 *  1. the disk is full  → the save was silently demoted to RAM;
 *  2. IndexedDB blocked → files looked saved but died with the process.
 * These probes pin the contract: a full disk surfaces STORAGE_FULL copy, and a blocked
 * database is reported as 'memory' so the UI can warn instead of pretending.
 */

describe('storage failure classification', () => {
  it('recognises every shape a full disk arrives in', async () => {
    const { isQuotaFailure } = await import('@/lib/fileStore');
    expect(isQuotaFailure(new DOMException('full', 'QuotaExceededError'))).toBe(true);
    expect(isQuotaFailure({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
    expect(isQuotaFailure({ code: 22 })).toBe(true);
    expect(isQuotaFailure(new Error('The disk is full'))).toBe(true);
    expect(isQuotaFailure(new Error('IndexedDB open failed'))).toBe(false);
    expect(isQuotaFailure(null)).toBe(false);
  });

  it('maps a quota failure to real, actionable copy', async () => {
    const { StorageQuotaError } = await import('@/lib/fileStore');
    const described = describeError(new StorageQuotaError('English 0386.pdf'));
    expect(described.code).toBe('STORAGE_FULL');
    expect(described.title).toBe('Phone storage is full');
    expect(described.message).toContain('Delete a PDF');
  });
});

describe('a full disk is not silently demoted to RAM', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('throws StorageQuotaError and keeps persistent mode', async () => {
    const store = await import('@/lib/fileStore');
    // Simulate Android refusing the write because the device is out of room.
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });

    try {
      await expect(
        store.saveDocument({ name: 'huge.pdf', bytes: new Uint8Array([1, 2, 3]), pageCount: 1, kind: 'input' }),
      ).rejects.toMatchObject({ name: 'StorageQuotaError' });
      // The dangerous part: it must NOT switch to memory and pretend the file was saved.
      expect(store.storageMode()).toBe('persistent');
      const docs = await store.listDocuments();
      expect(docs.some((doc) => doc.name === 'huge.pdf')).toBe(false);
    } finally {
      put.mockRestore();
    }
  });
});

describe('a blocked database is reported instead of faked', () => {
  it('reports memory mode with a reason when IndexedDB is missing', async () => {
    vi.resetModules();
    const original = globalThis.indexedDB;
    // @ts-expect-error simulate a WebView profile without IndexedDB
    delete globalThis.indexedDB;

    try {
      const store = await import('@/lib/fileStore');
      expect(store.storageMode()).toBe('memory');
      expect(store.storageFallbackReason()).toBe('unavailable');

      // Memory mode still works for the session — it just must be labelled.
      await store.putDocument(
        { id: 'mem-1', name: 'a.pdf', size: 3, pageCount: 1, kind: 'input', mimeType: 'application/pdf', createdAt: 1 },
        new Uint8Array([1, 2, 3]),
      );
      expect((await store.getDocumentBytes('mem-1'))?.byteLength).toBe(3);
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', { value: original, configurable: true, writable: true });
      vi.resetModules();
    }
  });

  it('returns null quota when the platform cannot estimate', async () => {
    const store = await import('@/lib/fileStore');
    const original = navigator.storage;
    Object.defineProperty(navigator, 'storage', { value: undefined, configurable: true });
    try {
      expect(await store.storageEstimate()).toBeNull();
      expect(await store.requestPersistentStorage()).toBe(false);
    } finally {
      Object.defineProperty(navigator, 'storage', { value: original, configurable: true });
    }
  });
});
