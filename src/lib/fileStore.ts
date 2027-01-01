/**
 * On-device document library backed by IndexedDB. Bytes never leave the device and
 * nothing is uploaded: this is the app's only persistence layer.
 */

export interface StoredDocumentMeta {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  kind: 'input' | 'output';
  mimeType: string;
  createdAt: number;
}

const DB_NAME = 'pageforge';
/**
 * v2 adds the thumbnail store (see thumbStore.ts). Both modules must request the same
 * version, otherwise whichever opens second gets a VersionError and silently falls back to RAM.
 */
const DB_VERSION = 2;
const META_STORE = 'documents';
const BLOB_STORE = 'blobs';
const THUMB_STORE = 'thumbnails';

let dbPromise: Promise<IDBDatabase> | null = null;
const memoryMeta = new Map<string, StoredDocumentMeta>();
const memoryBytes = new Map<string, Uint8Array>();
let useMemory = typeof indexedDB === 'undefined';
/** Why we fell back to RAM, so the UI can say something true instead of guessing. */
let fallbackReason: 'unavailable' | 'blocked' | null = useMemory ? 'unavailable' : null;

/**
 * The device ran out of room while writing. This is *not* a reason to fall back to RAM:
 * silently keeping the file in memory is how a user loses work without being told.
 */
export class StorageQuotaError extends Error {
  constructor(detail?: string) {
    super(detail ? `Phone storage is full: ${detail}` : 'Phone storage is full');
    this.name = 'StorageQuotaError';
  }
}

/** True for the several shapes Android/Chromium use to report a full disk. */
export function isQuotaFailure(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name ?? '';
  const message = error instanceof Error ? error.message : String(error ?? '');
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    (error as { code?: number } | null)?.code === 22 ||
    /quota|storage full|no space left|disk is full/i.test(message)
  );
}

/** 'persistent' = IndexedDB is working. 'memory' = files live in RAM for this session only. */
export function storageMode(): 'persistent' | 'memory' {
  return useMemory ? 'memory' : 'persistent';
}

export function storageFallbackReason(): 'unavailable' | 'blocked' | null {
  return useMemory ? fallbackReason ?? 'blocked' : null;
}

/**
 * Asks Android to keep this origin's data instead of treating it as evictable cache.
 * Idempotent; browsers that do not support it simply resolve false.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!storage?.persist) return false;
    if (storage.persisted) {
      const already = await storage.persisted();
      if (already) return true;
    }
    return await storage.persist();
  } catch {
    return false;
  }
}

/** Real usage/quota for the Settings meter; null when the platform cannot report it. */
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!storage?.estimate) return null;
    const estimate = await storage.estimate();
    const usage = typeof estimate.usage === 'number' ? estimate.usage : null;
    const quota = typeof estimate.quota === 'number' ? estimate.quota : null;
    if (usage === null || quota === null || quota <= 0) return null;
    return { usage, quota };
  } catch {
    return null;
  }
}

function openDatabase(): Promise<IDBDatabase> {
  if (useMemory) return Promise.reject(new Error('IndexedDB unavailable'));
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(BLOB_STORE)) {
          db.createObjectStore(BLOB_STORE);
        }
        if (!db.objectStoreNames.contains(THUMB_STORE)) {
          db.createObjectStore(THUMB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
    }).catch((error): never => {
      useMemory = true;
      fallbackReason = 'blocked';
      throw error;
    });
  }
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function newDocumentId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function listDocuments(): Promise<StoredDocumentMeta[]> {
  if (useMemory) {
    return [...memoryMeta.values()].sort((a, b) => b.createdAt - a.createdAt);
  }
  try {
    const db = await openDatabase();
    const tx = db.transaction(META_STORE, 'readonly');
    const all = await requestToPromise(tx.objectStore(META_STORE).getAll() as IDBRequest<StoredDocumentMeta[]>);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [...memoryMeta.values()].sort((a, b) => b.createdAt - a.createdAt);
  }
}

export async function putDocument(meta: StoredDocumentMeta, bytes: Uint8Array): Promise<void> {
  const storedBytes = new Uint8Array(bytes);
  if (useMemory) {
    memoryMeta.set(meta.id, meta);
    memoryBytes.set(meta.id, storedBytes);
    return;
  }
  try {
    const db = await openDatabase();
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).put(meta);
    tx.objectStore(BLOB_STORE).put(storedBytes, meta.id);
    await transactionDone(tx);
  } catch (error) {
    // A full disk is the user's problem to solve, and they can only solve it if we say so.
    if (isQuotaFailure(error)) throw new StorageQuotaError(meta.name);
    useMemory = true;
    fallbackReason = 'blocked';
    memoryMeta.set(meta.id, meta);
    memoryBytes.set(meta.id, storedBytes);
  }
}

export async function getDocumentBytes(id: string): Promise<Uint8Array | null> {
  if (useMemory) return memoryBytes.get(id) ?? null;
  try {
    const db = await openDatabase();
    const tx = db.transaction(BLOB_STORE, 'readonly');
    const value = await requestToPromise(tx.objectStore(BLOB_STORE).get(id) as IDBRequest<Uint8Array | undefined>);
    return value ? new Uint8Array(value) : null;
  } catch {
    return memoryBytes.get(id) ?? null;
  }
}

export async function deleteDocument(id: string): Promise<void> {
  memoryMeta.delete(id);
  memoryBytes.delete(id);
  if (useMemory) return;
  try {
    const db = await openDatabase();
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).delete(id);
    tx.objectStore(BLOB_STORE).delete(id);
    await transactionDone(tx);
  } catch {
    /* memory copy already removed */
  }
}

export async function clearDocuments(): Promise<void> {
  memoryMeta.clear();
  memoryBytes.clear();
  if (useMemory) return;
  try {
    const db = await openDatabase();
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).clear();
    tx.objectStore(BLOB_STORE).clear();
    await transactionDone(tx);
  } catch {
    /* nothing persisted */
  }
}

/** Adds metadata + bytes, replacing an existing entry with the same name and size. */
export async function saveDocument(
  input: { name: string; bytes: Uint8Array; pageCount: number; kind: 'input' | 'output'; mimeType?: string },
): Promise<StoredDocumentMeta> {
  const existing = (await listDocuments()).find(
    (doc) => doc.name === input.name && doc.size === input.bytes.byteLength && doc.kind === input.kind,
  );
  const meta: StoredDocumentMeta = {
    id: existing?.id ?? newDocumentId(),
    name: input.name,
    size: input.bytes.byteLength,
    pageCount: input.pageCount,
    kind: input.kind,
    mimeType: input.mimeType ?? 'application/pdf',
    createdAt: Date.now(),
  };
  await putDocument(meta, input.bytes);
  return meta;
}

export async function storageUsage(): Promise<{ count: number; bytes: number }> {
  const docs = await listDocuments();
  return { count: docs.length, bytes: docs.reduce((total, doc) => total + doc.size, 0) };
}
