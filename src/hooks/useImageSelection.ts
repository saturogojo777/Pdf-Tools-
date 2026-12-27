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

/** Picks images, validating magic bytes and real dimensions before conversion. */
export function useImageSelection() {
  const [images, setImages] = useState<PickedImage[]>([]);
  const [rejections, setRejections] = useState<PdfRejection[]>([]);
  const [busy, setBusy] = useState(false);
  const urls = useRef<string[]>([]);

  useEffect(
    () => () => {
      urls.current.forEach((url) => URL.revokeObjectURL(url));
      urls.current = [];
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

    for (const file of list) {
      try {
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
        const previewUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: MIME[kind] }));
        urls.current.push(previewUrl);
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

    setImages((current) => [...current, ...accepted].slice(0, 40));
    setRejections(rejected);
    setBusy(false);
  }, []);

  const remove = useCallback((id: string) => {
    setImages((current) => {
      const target = current.find((image) => image.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return current.filter((image) => image.id !== id);
    });
  }, []);

  const reorder = useCallback((next: PickedImage[]) => setImages(next), []);

  const clear = useCallback(() => {
    setImages((current) => {
      current.forEach((image) => URL.revokeObjectURL(image.previewUrl));
      return [];
    });
    setRejections([]);
  }, []);

  return { images, rejections, busy, addFiles, remove, reorder, clear, setRejections };
}
