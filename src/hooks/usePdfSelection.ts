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
  /** Keeps a phone from trying to hold hundreds of megabytes in memory. */
  maxTotalBytes?: number;
}

let counter = 0;
const nextId = () => `pdf-${Date.now()}-${(counter += 1)}`;

/**
 * Reads picked PDFs and validates them with the real parser before any tool offers
 * to run, so "corrupted / encrypted / not a PDF" is caught at selection time.
 */
export function usePdfSelection(options: SelectionOptions = {}) {
  const { multiple = false, allowEncrypted = false, maxFiles = 40, maxTotalBytes = 120 * 1024 * 1024 } = options;
  const [files, setFiles] = useState<PickedPdf[]>([]);
  const [rejections, setRejections] = useState<PdfRejection[]>([]);
  const [busy, setBusy] = useState(false);
  const [sampleLoading, setSampleLoading] = useState(false);
  const alive = useRef(true);
  const filesRef = useRef<PickedPdf[]>([]);

  /** Keeps the mirror and the state in lockstep so the file cap can be reported at once. */
  const commitFiles = useCallback((updater: (current: PickedPdf[]) => PickedPdf[]) => {
    const next = updater(filesRef.current);
    filesRef.current = next;
    setFiles(next);
  }, []);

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
      const merged = multiple ? [...filesRef.current, ...accepted] : accepted.slice(0, 1);
      const next = merged.slice(0, maxFiles);
      const dropped = merged.length - next.length;
      if (dropped > 0) {
        rejected.push({
          name: `${dropped} file${dropped === 1 ? '' : 's'} not added`,
          message: `Limit is ${maxFiles} file${maxFiles === 1 ? '' : 's'} per tool — the extra ones were not added.`,
        });
      }
      // Memory guard: a phone cannot hold a 300 MB selection, so stop before the
      // WebView gets killed by the OS.
      let runningTotal = next.reduce((sum, file) => sum + file.size, 0);
      const kept: PickedPdf[] = [];
      for (const file of next) {
        if (runningTotal > maxTotalBytes && kept.length > 0) {
          runningTotal -= file.size;
          rejected.push({
            name: file.name,
            message: `Skipped to stay under the ${Math.round(maxTotalBytes / (1024 * 1024))} MB on-device limit.`,
          });
          continue;
        }
        kept.push(file);
      }
      const nextKept = kept;
      commitFiles(() => nextKept);
      setRejections(rejected);
      setBusy(false);
    },
    [commitFiles, inspectFile, maxFiles, maxTotalBytes, multiple],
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
        commitFiles((current) => (multiple ? [...current, picked] : [picked]));
        setRejections([]);
      } catch (error) {
        setRejections([{ name: 'Sample', message: describeError(error).message }]);
      } finally {
        setSampleLoading(false);
      }
    },
    [commitFiles, multiple],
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
      commitFiles((current) => (multiple ? [...current, ...picked] : picked.slice(0, 1)));
      setRejections([]);
    } catch (error) {
      setRejections([{ name: 'Samples', message: describeError(error).message }]);
    } finally {
      setSampleLoading(false);
    }
  }, [commitFiles, multiple]);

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
        commitFiles((current) => (multiple ? [...current, picked] : [picked]));
        setRejections([]);
        return picked;
      } catch (error) {
        setRejections([{ name, message: describeError(error).message }]);
        return null;
      }
    },
    [commitFiles, multiple],
  );

  const remove = useCallback(
    (id: string) => {
      commitFiles((current) => current.filter((file) => file.id !== id));
    },
    [commitFiles],
  );

  const reorder = useCallback((next: PickedPdf[]) => commitFiles(() => next), [commitFiles]);
  const clear = useCallback(() => {
    commitFiles(() => []);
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
