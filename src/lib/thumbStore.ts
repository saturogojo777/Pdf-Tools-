/**
 * Tiny persisted thumbnails.
 *
 * Re-render a 40 px preview on every visit and the Files list always costs pdf.js work, and
 * a 23 MB document used to be skipped entirely because reading it just for a thumbnail was
 * worse than showing a glyph. One ~200 px JPEG per document, written once, fixes both.
 */

const DB_NAME = 'pageforge';
const DB_VERSION = 2;
const META_STORE = 'documents';
const BLOB_STORE = 'blobs';
const THUMB_STORE = 'thumbnails';

export interface StoredThumb {
  /** JPEG bytes of page 1 at ~200 px wide. */
  bytes: Uint8Array;
  width: number;
  /** Source document size at capture time, so a replaced file regenerates its thumb. */
  forSize: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;
const memoryThumbs = new Map<string, StoredThumb>();
let useMemory = typeof indexedDB === 'undefined';

function openDatabase(): Promise<IDBDatabase> {
  if (useMemory) return Promise.reject(new Error('IndexedDB unavailable'));
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        // v1 stores may already exist — only create what is missing.
        if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(BLOB_STORE)) db.createObjectStore(BLOB_STORE);
        if (!db.objectStoreNames.contains(THUMB_STORE)) db.createObjectStore(THUMB_STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
    }).catch((error): never => {
      useMemory = true;
      throw error;
    });
  }
  return dbPromise;
}

export async function getThumb(docId: string): Promise<StoredThumb | null> {
  if (useMemory) return memoryThumbs.get(docId) ?? null;
  try {
    const db = await openDatabase();
    const tx = db.transaction(THUMB_STORE, 'readonly');
    const value = await new Promise<StoredThumb | undefined>((resolve, reject) => {
      const request = tx.objectStore(THUMB_STORE).get(docId) as IDBRequest<StoredThumb | undefined>;
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('thumbnail read failed'));
    });
    return value ?? null;
  } catch {
    return memoryThumbs.get(docId) ?? null;
  }
}

export async function putThumb(docId: string, thumb: StoredThumb): Promise<void> {
  const copy = { ...thumb, bytes: new Uint8Array(thumb.bytes) };
  memoryThumbs.set(docId, copy);
  if (useMemory) return;
  try {
    const db = await openDatabase();
    const tx = db.transaction(THUMB_STORE, 'readwrite');
    tx.objectStore(THUMB_STORE).put(copy, docId);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('thumbnail write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('thumbnail write aborted'));
    });
  } catch {
    /* cache is best-effort: the live render still works */
  }
}

export async function deleteThumb(docId: string): Promise<void> {
  memoryThumbs.delete(docId);
  if (useMemory) return;
  try {
    const db = await openDatabase();
    const tx = db.transaction(THUMB_STORE, 'readwrite');
    tx.objectStore(THUMB_STORE).delete(docId);
  } catch {
    /* already gone */
  }
}

export async function clearThumbs(): Promise<void> {
  memoryThumbs.clear();
  if (useMemory) return;
  try {
    const db = await openDatabase();
    const tx = db.transaction(THUMB_STORE, 'readwrite');
    tx.objectStore(THUMB_STORE).clear();
  } catch {
    /* nothing persisted */
  }
}

export const THUMB_WIDTH = 200;

/**
 * Renders page 1 at THUMB_WIDTH and stores it. Never throws: a failed thumbnail must not
 * break the import that just succeeded.
 */
export async function captureThumbnail(docId: string, bytes: Uint8Array): Promise<StoredThumb | null> {
  try {
    const { renderPageThumbnailUrl } = await import('@/engine/render');
    const url = await renderPageThumbnailUrl(bytes, 0, THUMB_WIDTH);
    try {
      const response = await fetch(url);
      const data = new Uint8Array(await response.arrayBuffer());
      if (data.byteLength === 0) return null;
      const thumb: StoredThumb = { bytes: data, width: THUMB_WIDTH, forSize: bytes.byteLength };
      await putThumb(docId, thumb);
      return thumb;
    } finally {
      if (url.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}
