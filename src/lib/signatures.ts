/**
 * Recently used signatures, kept on-device only. Small PNG data URLs (a signature is
 * mostly transparent), capped at three so the picker stays a single tap row.
 */

export interface SavedSignature {
  id: string;
  /** PNG data URL of the transparent signature bitmap. */
  dataUrl: string;
  createdAt: number;
}

const STORAGE_KEY = 'pageforge.signatures.v1';
const MAX_SIGNATURES = 3;

// Two saves in the same millisecond used to produce identical ids, so forgetting one
// signature could drop both. A counter keeps every id unique.
let idCounter = 0;
const nextId = () => `sig-${Date.now()}-${(idCounter += 1)}`;

function safeParse(raw: string | null): SavedSignature[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is SavedSignature => {
      if (!entry || typeof entry !== 'object') return false;
      const candidate = entry as Partial<SavedSignature>;
      return typeof candidate.dataUrl === 'string' && candidate.dataUrl.startsWith('data:image/');
    });
  } catch {
    // Corrupt payload: behave like an empty list instead of breaking the tool.
    return [];
  }
}

export function loadSignatures(): SavedSignature[] {
  try {
    return safeParse(localStorage.getItem(STORAGE_KEY)).slice(0, MAX_SIGNATURES);
  } catch {
    return [];
  }
}

/** Adds a signature, de-duplicating identical bitmaps and keeping the newest three. */
export function saveSignature(dataUrl: string): SavedSignature[] {
  if (!dataUrl.startsWith('data:image/')) return loadSignatures();
  const current = loadSignatures().filter((entry) => entry.dataUrl !== dataUrl);
  const next: SavedSignature[] = [
    { id: nextId(), dataUrl, createdAt: Date.now() },
    ...current,
  ].slice(0, MAX_SIGNATURES);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* private mode or quota: signing still works, it just will not be remembered */
  }
  return next;
}

export function forgetSignature(id: string): SavedSignature[] {
  const next = loadSignatures().filter((entry) => entry.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}

export function clearSignatures(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
