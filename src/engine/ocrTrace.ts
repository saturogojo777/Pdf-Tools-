/**
 * A tiny, bounded OCR trace kept in `localStorage`.
 *
 * Written for one reason: when tesseract wedges inside a WASM call, the WebView stops answering, so
 * nothing the screen knows can be read back by the device harness. The stages are recorded as they
 * happen, and the next responsive moment reads them. Cheap, local, and it never throws.
 */
const KEY = 'pf.ocr.trace';
const LIMIT = 60;

export interface OcrTraceEntry {
  at: number;
  stage: string;
  detail?: string;
}

export function traceOcr(stage: string, detail?: string): void {
  try {
    const raw = localStorage.getItem(KEY);
    const entries: OcrTraceEntry[] = raw ? (JSON.parse(raw) as OcrTraceEntry[]) : [];
    entries.push({ at: Date.now(), stage, detail });
    localStorage.setItem(KEY, JSON.stringify(entries.slice(-LIMIT)));
  } catch {
    /* storage disabled or full — the trace is a nicety, never a failure path */
  }
}

export function readOcrTrace(): OcrTraceEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as OcrTraceEntry[]) : [];
  } catch {
    return [];
  }
}

export function clearOcrTrace(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

/** Human-readable one-liner: `+0.0s core · +1.2s worker ready · +1.4s recognize 3.9 MPix`. */
export function formatOcrTrace(entries: OcrTraceEntry[]): string {
  if (entries.length === 0) return 'no trace';
  const first = entries[0]!.at;
  return entries
    .slice(-8)
    .map((entry) => `+${((entry.at - first) / 1000).toFixed(1)}s ${entry.stage}${entry.detail ? ` ${entry.detail}` : ''}`)
    .join(' · ');
}
