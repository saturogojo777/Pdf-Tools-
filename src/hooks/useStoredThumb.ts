import { useBlobImage } from './useBlobImage';
import { getThumb } from '@/lib/thumbStore';

export interface StoredThumbState {
  /** Object URL of the persisted page-1 preview, when one exists for these exact bytes. */
  url: string | null;
  loading: boolean;
  /** True once we know the device has no usable preview — the caller should draw its fallback. */
  available: boolean;
  onImageLoad: () => void;
  onImageError: () => void;
}

/**
 * Reads the persisted page-1 preview for a library document.
 *
 * Files rows and the home "recent" cards need a preview without reading a 20 MB file out of
 * IndexedDB, and without re-rendering it through pdf.js on every visit. The blob-URL lifecycle is
 * shared with the page bitmaps (`useBlobImage`), so swapping documents can never revoke a URL an
 * <img> is still showing.
 */
export function useStoredThumb(docId: string | undefined, forSize: number | null | undefined): StoredThumbState {
  const thumb = useBlobImage(
    async () => {
      if (!docId) throw new Error('no document');
      const stored = await getThumb(docId);
      if (!stored) throw new Error('no stored preview');
      if (typeof forSize === 'number' && stored.forSize !== forSize) throw new Error('stale preview');
      return URL.createObjectURL(new Blob([new Uint8Array(stored.bytes)], { type: 'image/jpeg' }));
    },
    [docId, forSize],
  );

  return {
    url: thumb.src,
    loading: thumb.pending,
    available: !thumb.failed,
    onImageLoad: thumb.onImageLoad,
    onImageError: thumb.onImageError,
  };
}
