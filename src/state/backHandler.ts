/**
 * Android hardware-back plumbing.
 *
 * A WebView does not know about modal UI (bottom sheets, confirm dialogs): Android
 * sends a single back event, so whichever layer is on top has to claim it first.
 * Overlays register an interceptor here while they are open; the router only
 * navigates (or exits) when nobody claimed the press.
 */

type BackInterceptor = () => boolean;

const interceptors: BackInterceptor[] = [];

/** Registers an interceptor; returns the unregister function. Last in wins. */
export function registerBackInterceptor(fn: BackInterceptor): () => void {
  interceptors.push(fn);
  return () => {
    const index = interceptors.indexOf(fn);
    if (index !== -1) interceptors.splice(index, 1);
  };
}

/** Returns true when an open overlay consumed the press. */
export function runBackInterceptors(): boolean {
  for (let index = interceptors.length - 1; index >= 0; index -= 1) {
    if (interceptors[index]?.()) return true;
  }
  return false;
}

/** Test seam: drops every registration between tests. */
export function resetBackInterceptors(): void {
  interceptors.length = 0;
}
