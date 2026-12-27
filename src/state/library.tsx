import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  clearDocuments,
  deleteDocument,
  getDocumentBytes,
  listDocuments,
  saveDocument,
  type StoredDocumentMeta,
} from '@/lib/fileStore';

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
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [documents, setDocuments] = useState<StoredDocumentMeta[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const docs = await listDocuments();
    setDocuments(docs);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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
      return meta;
    },
    [refresh],
  );

  const remove = useCallback(
    async (id: string) => {
      await deleteDocument(id);
      await refresh();
    },
    [refresh],
  );

  const clear = useCallback(async () => {
    await clearDocuments();
    await refresh();
  }, [refresh]);

  const readBytes = useCallback((id: string) => getDocumentBytes(id), []);

  const totalBytes = useMemo(() => documents.reduce((total, doc) => total + doc.size, 0), [documents]);

  const value = useMemo<LibraryContextValue>(
    () => ({ documents, loading, totalBytes, add, remove, clear, readBytes, refresh }),
    [documents, loading, totalBytes, add, remove, clear, readBytes, refresh],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryContextValue {
  const context = useContext(LibraryContext);
  if (!context) throw new Error('useLibrary must be used inside LibraryProvider');
  return context;
}
