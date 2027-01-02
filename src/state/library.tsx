import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { captureThumbnail, clearThumbs, deletePageThumbs, deleteThumb } from '@/lib/thumbStore';
import { clearBookmarks } from '@/lib/bookmarks';
import { clearProgress } from '@/lib/progress';
import {
  clearDocuments,
  deleteDocument,
  getDocumentBytes,
  listDocuments,
  requestPersistentStorage,
  saveDocument,
  storageEstimate,
  storageFallbackReason,
  storageMode,
  type StoredDocumentMeta,
} from '@/lib/fileStore';

export interface LibraryStorageState {
  /** 'memory' means files live in RAM for this session — the user must be told. */
  mode: 'persistent' | 'memory';
  fallbackReason: 'unavailable' | 'blocked' | null;
  /** Real numbers from navigator.storage.estimate(); null when the platform can't report. */
  usage: number | null;
  quota: number | null;
  /** False when Android still treats this origin's data as evictable cache. */
  persistent: boolean;
}

interface LibraryContextValue {
  documents: StoredDocumentMeta[];
  loading: boolean;
  totalBytes: number;
  add: (input: {
    name: string;
    bytes: Uint8Array;
    pageCount: number;
    kind?: 'input' | 'output';
    mimeType?: string;
  }) => Promise<StoredDocumentMeta>;
  remove: (id: string) => Promise<void>;
  clear: () => Promise<void>;
  readBytes: (id: string) => Promise<Uint8Array | null>;
  refresh: () => Promise<void>;
  storage: LibraryStorageState;
  refreshStorage: () => Promise<void>;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [documents, setDocuments] = useState<StoredDocumentMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [storage, setStorage] = useState<LibraryStorageState>({
    mode: storageMode(),
    fallbackReason: storageFallbackReason(),
    usage: null,
    quota: null,
    persistent: false,
  });

  const refresh = useCallback(async () => {
    const docs = await listDocuments();
    setDocuments(docs);
    setLoading(false);
  }, []);

  const refreshStorage = useCallback(async () => {
    const estimate = await storageEstimate();
    setStorage((current) => ({
      mode: storageMode(),
      fallbackReason: storageFallbackReason(),
      usage: estimate?.usage ?? null,
      quota: estimate?.quota ?? null,
      persistent: current.persistent,
    }));
  }, []);

  useEffect(() => {
    void refresh();
    // Ask Android once to keep this origin's data out of the evictable cache bucket.
    void requestPersistentStorage().then((persistent) => {
      setStorage((current) => ({ ...current, persistent, mode: storageMode(), fallbackReason: storageFallbackReason() }));
      void refreshStorage();
    });
  }, [refresh, refreshStorage]);

  const add = useCallback<LibraryContextValue['add']>(
    async (input) => {
      const meta = await saveDocument({
        name: input.name,
        bytes: input.bytes,
        pageCount: input.pageCount,
        kind: input.kind ?? 'input',
        mimeType: input.mimeType,
      });
      await refresh();
      void refreshStorage();
      // Persist a small preview so Files never has to read a 20 MB file for a 40 px row.
      void captureThumbnail(meta.id, input.bytes);
      // StorageQuotaError propagates on purpose: tools show the STORAGE_FULL copy instead of
      // pretending the export succeeded.
      return meta;
    },
    [refresh, refreshStorage],
  );

  const remove = useCallback(
    async (id: string) => {
      await deleteDocument(id);
      void deleteThumb(id);
      // Page previews are cached per document too; a deleted file must not leave 300 orphans behind.
      void deletePageThumbs(id);
      // Bookmarks and the reading position point at a file that no longer exists.
      clearBookmarks(id);
      clearProgress(id);
      await refresh();
      void refreshStorage();
    },
    [refresh, refreshStorage],
  );

  const clear = useCallback(async () => {
    await clearDocuments();
    void clearThumbs();
    clearBookmarks();
    clearProgress();
    await refresh();
    void refreshStorage();
  }, [refresh, refreshStorage]);

  const readBytes = useCallback((id: string) => getDocumentBytes(id), []);

  const totalBytes = useMemo(() => documents.reduce((total, doc) => total + doc.size, 0), [documents]);

  const value = useMemo<LibraryContextValue>(
    () => ({ documents, loading, totalBytes, add, remove, clear, readBytes, refresh, storage, refreshStorage }),
    [documents, loading, totalBytes, add, remove, clear, readBytes, refresh, storage, refreshStorage],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryContextValue {
  const context = useContext(LibraryContext);
  if (!context) throw new Error('useLibrary must be used inside LibraryProvider');
  return context;
}
