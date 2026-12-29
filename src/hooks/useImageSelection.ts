import { useCallback, useEffect, useRef, useState } from 'react';
import { imageExtensionKind, sniffImageKind } from '@/engine/images';
import type { PdfRejection } from './usePdfSelection';

export interface PickedImage {
  id: string;
  name: string;
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
  previewUrl: string;
}

let counter = 0;
const nextId = () => `img-${Date.now()}-${(counter += 1)}`;

const MIME: Record<string, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

interface ImageSelectionOptions {
  maxFiles?: number;
  /** Photos are large; keep the working set well inside a phone's memory. */
  maxTotalBytes?: number;
}

/** Picks images, validating magic bytes and real dimensions before conversion. */
export function useImageSelection(options: ImageSelectionOptions = {}) {
  const { maxFiles = 40, maxTotalBytes = 80 * 1024 * 1024 } = options;
  const [images, setImages] = useState<PickedImage[]>([]);
  const [rejections, setRejections] = useState<PdfRejection[]>([]);
  const [busy, setBusy] = useState(false);
  const imagesRef = useRef<PickedImage[]>([]);

  const commitImages = useCallback((updater: (current: PickedImage[]) => PickedImage[]) => {
    const next = updater(imagesRef.current);
    imagesRef.current = next;
    setImages(next);
  }, []);

  // Every preview URL lives on its image object, so unmount can revoke from the
  // mirror instead of keeping a second list that grows with every pick.
  useEffect(
    () => () => {
      imagesRef.current.forEach((image) => URL.revokeObjectURL(image.previewUrl));
      imagesRef.current = [];
    },
    [],
  );

  const addFiles = useCallback(async (incoming: FileList | File[] | null) => {
    if (!incoming) return;
    const list = Array.from(incoming);
    if (list.length === 0) return;
    setBusy(true);
    const accepted: PickedImage[] = [];
    const rejected: PdfRejection[] = [];

    let totalBytes = imagesRef.current.reduce((sum, image) => sum + image.bytes.byteLength, 0);

    for (const file of list) {
      try {
        if (imagesRef.current.length + accepted.length >= maxFiles) {
          rejected.push({
            name: file.name,
            message: `Limit is ${maxFiles} images per document — the extra ones were not added.`,
          });
          continue;
        }
        if (totalBytes + file.size > maxTotalBytes && accepted.length > 0) {
          rejected.push({
            name: file.name,
            message: `Skipped to stay under the ${Math.round(maxTotalBytes / (1024 * 1024))} MB on-device limit.`,
          });
          continue;
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const sniffed = sniffImageKind(bytes);
        const kind = sniffed !== 'unknown' ? sniffed : imageExtensionKind(file.name);
        if (kind === 'unknown') {
          rejected.push({ name: file.name, message: 'Use a JPG, PNG or WebP image.' });
          continue;
        }
        const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: MIME[kind] }));
        const width = bitmap.width;
        const height = bitmap.height;
        bitmap.close();
        if (width < 2 || height < 2) {
          rejected.push({ name: file.name, message: 'That image is too small to place on a page.' });
          continue;
        }
        totalBytes += bytes.byteLength;
        const previewUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: MIME[kind] }));
        accepted.push({
          id: nextId(),
          name: file.name,
          bytes,
          mimeType: MIME[kind] ?? 'image/png',
          width,
          height,
          previewUrl,
        });
      } catch {
        rejected.push({ name: file.name, message: 'This image could not be decoded on this device.' });
      }
    }

    commitImages((current) => [...current, ...accepted]);
    setRejections(rejected);
    setBusy(false);
  }, [commitImages, maxFiles, maxTotalBytes]);

  const remove = useCallback(
    (id: string) => {
      const target = imagesRef.current.find((image) => image.id === id);
      // Side effect outside the updater: StrictMode can call updaters twice.
      if (target) URL.revokeObjectURL(target.previewUrl);
      commitImages((current) => current.filter((image) => image.id !== id));
    },
    [commitImages],
  );

  const reorder = useCallback((next: PickedImage[]) => commitImages(() => next), [commitImages]);

  const clear = useCallback(() => {
    imagesRef.current.forEach((image) => URL.revokeObjectURL(image.previewUrl));
    commitImages(() => []);
    setRejections([]);
  }, [commitImages]);

  return { images, rejections, busy, addFiles, remove, reorder, clear, setRejections };
}
