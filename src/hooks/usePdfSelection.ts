import { useCallback, useMemo, useRef, useState } from 'react';
import { detectEncryption } from '@/engine/security';
import { createSamplePdf, createSampleSet, type SampleVariant } from '@/engine/sample';
import { assertReadablePdf, loadPdf } from '@/engine/pdfdoc';
import { describeError } from '@/engine/errors';

export interface PickedPdf {
  id: string;
  name: string;
  bytes: Uint8Array;
  size: number;
  pageCount: number;
  encrypted: boolean;
}

export interface PdfRejection {
  name: string;
  message: string;
}

interface SelectionOptions {
  multiple?: boolean;
  /** Accept encrypted files without a password (needed by the Unlock tool). */
  allowEncrypted?: boolean;
  maxFiles?: number;
}

let counter = 0;
const nextId = () => `pdf-${Date.now()}-${(counter += 1)}`;

/**
 * Reads picked PDFs and validates them with the real parser before any tool offers
 * to run, so "corrupted / encrypted / not a PDF" is caught at selection time.
 */
export function usePdfSelection(options: SelectionOptions = {}) {
  const { multiple = false, allowEncrypted = false, maxFiles = 40 } = options;
  const [files, setFiles] = useState<PickedPdf[]>([]);
  const [rejections, setRejections] = useState<PdfRejection[]>([]);
  const [busy, setBusy] = useState(false);
  const [sampleLoading, setSampleLoading] = useState(false);
  const alive = useRef(true);

  const inspectFile = useCallback(
    async (file: File): Promise<{ picked?: PickedPdf; rejection?: PdfRejection }> => {
      try {
        if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
          return { rejection: { name: file.name, message: 'Only PDF files can be used here.' } };
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        assertReadablePdf(bytes);
        const encrypted = await detectEncryption(bytes);
        if (encrypted && !allowEncrypted) {
          return { rejection: { name: file.name, message: 'This PDF is password protected. Unlock it first.' } };
        }
        let pageCount = 0;
        if (!encrypted) {
          const doc = await loadPdf(bytes);
          pageCount = doc.getPageCount();
        }
        return {
          picked: { id: nextId(), name: file.name, bytes, size: bytes.byteLength, pageCount, encrypted },
        };
      } catch (error) {
        const described = describeError(error);
        return { rejection: { name: file.name, message: described.message } };
      }
    },
    [allowEncrypted],
  );

  const addFiles = useCallback(
    async (incoming: FileList | File[] | null) => {
      if (!incoming) return;
      const list = Array.from(incoming);
      if (list.length === 0) return;
      setBusy(true);
      const accepted: PickedPdf[] = [];
      const rejected: PdfRejection[] = [];
      for (const file of list) {
        const outcome = await inspectFile(file);
        if (outcome.picked) accepted.push(outcome.picked);
        if (outcome.rejection) rejected.push(outcome.rejection);
      }
      if (!alive.current) return;
      setFiles((current) => {
        const next = multiple ? [...current, ...accepted] : accepted.slice(0, 1);
        return next.slice(0, maxFiles);
      });
      setRejections(rejected);
      setBusy(false);
    },
    [inspectFile, maxFiles, multiple],
  );

  const addSample = useCallback(
    async (variant: SampleVariant = 'field-notes') => {
      setSampleLoading(true);
      try {
        const sample = await createSamplePdf(variant);
        const doc = await loadPdf(sample.bytes);
        const picked: PickedPdf = {
          id: nextId(),
          name: sample.name,
          bytes: sample.bytes,
          size: sample.bytes.byteLength,
          pageCount: doc.getPageCount(),
          encrypted: false,
        };
        setFiles((current) => (multiple ? [...current, picked] : [picked]));
        setRejections([]);
      } catch (error) {
        setRejections([{ name: 'Sample', message: describeError(error).message }]);
      } finally {
        setSampleLoading(false);
      }
    },
    [multiple],
  );

  const addSamples = useCallback(async () => {
    setSampleLoading(true);
    try {
      const samples = await createSampleSet();
      const picked: PickedPdf[] = [];
      for (const sample of samples) {
        const doc = await loadPdf(sample.bytes);
        picked.push({
          id: nextId(),
          name: sample.name,
          bytes: sample.bytes,
          size: sample.bytes.byteLength,
          pageCount: doc.getPageCount(),
          encrypted: false,
        });
      }
      setFiles((current) => (multiple ? [...current, ...picked] : picked.slice(0, 1)));
      setRejections([]);
    } catch (error) {
      setRejections([{ name: 'Samples', message: describeError(error).message }]);
    } finally {
      setSampleLoading(false);
    }
  }, [multiple]);

  const addBytes = useCallback(
    async (name: string, bytes: Uint8Array) => {
      try {
        const doc = await loadPdf(bytes);
        const picked: PickedPdf = {
          id: nextId(),
          name,
          bytes,
          size: bytes.byteLength,
          pageCount: doc.getPageCount(),
          encrypted: false,
        };
        setFiles((current) => (multiple ? [...current, picked] : [picked]));
        setRejections([]);
        return picked;
      } catch (error) {
        setRejections([{ name, message: describeError(error).message }]);
        return null;
      }
    },
    [multiple],
  );

  const remove = useCallback((id: string) => {
    setFiles((current) => current.filter((file) => file.id !== id));
  }, []);

  const reorder = useCallback((next: PickedPdf[]) => setFiles(next), []);
  const clear = useCallback(() => {
    setFiles([]);
    setRejections([]);
  }, []);

  const primary = files[0] ?? null;
  const totalPages = useMemo(() => files.reduce((total, file) => total + file.pageCount, 0), [files]);

  return {
    files,
    primary,
    totalPages,
    rejections,
    busy,
    sampleLoading,
    addFiles,
    addSample,
    addSamples,
    addBytes,
    remove,
    reorder,
    clear,
    setRejections,
  };
}
