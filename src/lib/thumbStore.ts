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
  memoryPageOrder.length = 0;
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
 * Per-page thumbnails.
 *
 * The page-1 preview above exists because Files only needs one image per document. A reader's page
 * grid needs one per page, and it used to re-render every visible page through pdf.js on every open
 * (a 347-page book re-did that work on each visit). These entries are keyed by document + page and
 * capped by an LRU index so the cache can never grow without bound.
 */

/** Total page thumbnails kept on the device; ~4 KB each, so roughly 400 × 200 px previews. */
export const PAGE_THUMB_LIMIT = 400;
const INDEX_KEY = '__page_index';

interface ThumbIndex {
  /** Oldest first. */
  keys: string[];
}

function pageKey(docId: string, pageIndex: number): string {
  return `p:${docId}:${pageIndex}`;
}

async function readIndex(): Promise<ThumbIndex> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(THUMB_STORE, 'readonly');
    const value = await new Promise<ThumbIndex | undefined>((resolve, reject) => {
      const request = tx.objectStore(THUMB_STORE).get(INDEX_KEY) as IDBRequest<ThumbIndex | undefined>;
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('thumbnail index read failed'));
    });
    return value && Array.isArray(value.keys) ? value : { keys: [] };
  } catch {
    return { keys: [...memoryPageOrder] };
  }
}

const memoryPageOrder: string[] = [];

export async function getPageThumb(docId: string, pageIndex: number): Promise<StoredThumb | null> {
  const key = pageKey(docId, pageIndex);
  if (useMemory) return memoryThumbs.get(key) ?? null;
  try {
    const db = await openDatabase();
    const tx = db.transaction(THUMB_STORE, 'readonly');
    const value = await new Promise<StoredThumb | undefined>((resolve, reject) => {
      const request = tx.objectStore(THUMB_STORE).get(key) as IDBRequest<StoredThumb | undefined>;
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('thumbnail read failed'));
    });
    return value ?? null;
  } catch {
    return memoryThumbs.get(key) ?? null;
  }
}

export async function putPageThumb(docId: string, pageIndex: number, thumb: StoredThumb): Promise<void> {
  const key = pageKey(docId, pageIndex);
  const copy = { ...thumb, bytes: new Uint8Array(thumb.bytes) };
  memoryThumbs.set(key, copy);
  // Memory-only mode still keeps insertion order so eviction behaves the same in tests.
  const existing = memoryPageOrder.indexOf(key);
  if (existing >= 0) memoryPageOrder.splice(existing, 1);
  memoryPageOrder.push(key);
  while (memoryPageOrder.length > PAGE_THUMB_LIMIT) {
    const evicted = memoryPageOrder.shift();
    if (evicted) memoryThumbs.delete(evicted);
  }
  if (useMemory) return;

  try {
    const db = await openDatabase();
    const index = await readIndex();
    const keys = index.keys.filter((entry) => entry !== key);
    keys.push(key);
    const evicted = keys.length > PAGE_THUMB_LIMIT ? keys.splice(0, keys.length - PAGE_THUMB_LIMIT) : [];
    const tx = db.transaction(THUMB_STORE, 'readwrite');
    const store = tx.objectStore(THUMB_STORE);
    store.put({ keys }, INDEX_KEY);
    store.put(copy, key);
    for (const stale of evicted) store.delete(stale);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('thumbnail write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('thumbnail write aborted'));
    });
  } catch {
    /* cache is best-effort: the live render still works */
  }
}

/** Drops every cached page preview of a document (called when the document is deleted). */
export async function deletePageThumbs(docId: string): Promise<void> {
  const prefix = `p:${docId}:`;
  for (const key of [...memoryThumbs.keys()]) {
    if (key.startsWith(prefix)) memoryThumbs.delete(key);
  }
  for (let index = memoryPageOrder.length - 1; index >= 0; index -= 1) {
    if (memoryPageOrder[index]?.startsWith(prefix)) memoryPageOrder.splice(index, 1);
  }
  if (useMemory) return;
  try {
    const db = await openDatabase();
    const index = await readIndex();
    const keep = index.keys.filter((key) => !key.startsWith(prefix));
    const tx = db.transaction(THUMB_STORE, 'readwrite');
    tx.objectStore(THUMB_STORE).put({ keys: keep }, INDEX_KEY);
    for (const key of index.keys) {
      if (key.startsWith(prefix)) tx.objectStore(THUMB_STORE).delete(key);
    }
  } catch {
    /* nothing persisted */
  }
}

/** Renders one page at PAGE_THUMB_WIDTH and stores it. Never throws. */
export async function capturePageThumbnail(
  docId: string,
  pageIndex: number,
  bytes: Uint8Array,
  width = THUMB_WIDTH,
): Promise<StoredThumb | null> {
  try {
    const { renderPageThumbnailUrl } = await import('@/engine/render');
    const url = await renderPageThumbnailUrl(bytes, pageIndex, width);
    try {
      return await storeFromUrl(docId, pageIndex, url, bytes.byteLength);
    } finally {
      if (url.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

/** Reads a rendered thumbnail URL back into bytes and stores it — used when the render already happened. */
export async function storeFromUrl(docId: string, pageIndex: number, url: string, forSize: number): Promise<StoredThumb | null> {
  try {
    const response = await fetch(url);
    const data = new Uint8Array(await response.arrayBuffer());
    if (data.byteLength === 0) return null;
    const thumb: StoredThumb = { bytes: data, width: THUMB_WIDTH, forSize };
    await putPageThumb(docId, pageIndex, thumb);
    return thumb;
  } catch {
    return null;
  }
}

/**
 * Renders page 1 at THUMB_WIDTH and stores it, both as the document's cover (`getThumb`) and as
 * page 0 in the page cache, so the reader opens on an instant first page as well. Never throws: a
 * failed thumbnail must not break the import that just succeeded.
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
      // The reader's page grid looks pages up by index; page 0 is the same bitmap, so seed it.
      await putPageThumb(docId, 0, thumb);
      return thumb;
    } finally {
      if (url.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}
