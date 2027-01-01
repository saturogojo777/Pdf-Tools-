import { useCallback, useEffect, useRef, useState } from 'react';

export interface BlobImageState {
  /** The URL the <img> should show right now; null until the first render resolves. */
  src: string | null;
  /** A render or decode failed for this element — show a real message, never a broken icon. */
  failed: boolean;
  /** A newer render is in flight while the previous bitmap is still on screen. */
  pending: boolean;
  /** Wire to <img onLoad>: releases URLs the browser has already replaced. */
  onImageLoad: () => void;
  /** Wire to <img onError>: drops the URL and reports the failure instead of leaving alt text. */
  onImageError: () => void;
  /** Re-runs the loader after a failure (the retry button on a failed page). */
  retry: () => void;
}

function releaseUrl(url: string): void {
  if (url.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
}

/**
 * Resolves a page bitmap (usually a `blob:` URL from pdf.js) and keeps that URL alive for exactly
 * as long as an <img> is displaying it.
 *
 * Revoking a blob URL that an <img> still points at makes Chromium repaint the element as a broken
 * image — on device that looked like a page rendered as `<img alt="Page 118">`. So a superseded URL
 * is queued, never revoked inline: it is released once the replacement bitmap has loaded, and
 * everything still queued is released when the element unmounts. A failed decode clears the state
 * instead of leaving the alt text on screen.
 */
export function useBlobImage(load: () => Promise<string>, deps: unknown[]): BlobImageState {
  const [state, setState] = useState<{ src: string | null; pending: boolean; failed: boolean }>({
    src: null,
    pending: true,
    failed: false,
  });
  const [attempt, setAttempt] = useState(0);
  const queued = useRef<string[]>([]);
  const current = useRef<string | null>(null);
  const mounted = useRef(true);

  const flush = useCallback(() => {
    const urls = queued.current;
    queued.current = [];
    for (const url of urls) releaseUrl(url);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (current.current) {
        queued.current.push(current.current);
        current.current = null;
      }
      flush();
    };
  }, [flush]);

  useEffect(() => {
    let cancelled = false;
    setState((previous) => ({ ...previous, pending: true, failed: false }));
    load()
      .then((url) => {
        if (cancelled || !mounted.current) {
          releaseUrl(url);
          return;
        }
        if (current.current && current.current !== url) queued.current.push(current.current);
        current.current = url;
        setState({ src: url, pending: false, failed: false });
      })
      .catch(() => {
        if (cancelled || !mounted.current) return;
        setState((previous) => ({ ...previous, pending: false, failed: true }));
      });
    return () => {
      cancelled = true;
    };
    // The caller owns the dependency list: it knows which inputs invalidate the bitmap.
  }, [...deps, attempt]);

  const onImageLoad = useCallback(() => flush(), [flush]);

  const onImageError = useCallback(() => {
    if (current.current) {
      releaseUrl(current.current);
      current.current = null;
    }
    flush();
    setState({ src: null, pending: false, failed: true });
  }, [flush]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return { src: state.src, failed: state.failed, pending: state.pending, onImageLoad, onImageError, retry };
}
