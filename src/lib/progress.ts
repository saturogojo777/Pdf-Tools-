/**
 * Reading position, kept on-device so Home can honestly say "you were on page 7".
 * Tiny by design: one small record per document, capped and best-effort.
 */

export interface ReadingProgress {
  docId: string;
  page: number;
  pageCount: number;
  updatedAt: number;
}

const STORAGE_KEY = 'pageforge.progress.v1';
const MAX_ENTRIES = 40;

type ProgressMap = Record<string, ReadingProgress>;

function read(): ProgressMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const map: ProgressMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const entry = value as Partial<ReadingProgress> | null;
      if (!entry || typeof entry.page !== 'number' || !Number.isFinite(entry.page)) continue;
      map[key] = {
        docId: key,
        page: Math.max(1, Math.round(entry.page)),
        pageCount: typeof entry.pageCount === 'number' ? Math.max(1, Math.round(entry.pageCount)) : 1,
        updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : 0,
      };
    }
    return map;
  } catch {
    // Corrupt or unavailable storage must never block reading.
    return {};
  }
}

function write(map: ProgressMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* private mode / quota: progress simply is not remembered */
  }
}

export function saveProgress(docId: string, page: number, pageCount: number): void {
  if (!docId) return;
  const map = read();
  map[docId] = {
    docId,
    page: Math.max(1, Math.min(Math.max(1, pageCount), Math.round(page))),
    pageCount: Math.max(1, Math.round(pageCount)),
    updatedAt: Date.now(),
  };
  const entries = Object.values(map).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_ENTRIES);
  write(Object.fromEntries(entries.map((entry) => [entry.docId, entry])));
}

export function getProgress(docId: string): ReadingProgress | null {
  return read()[docId] ?? null;
}

export function listProgress(): ReadingProgress[] {
  return Object.values(read()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function clearProgress(docId?: string): void {
  if (!docId) {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    return;
  }
  const map = read();
  delete map[docId];
  write(map);
}

/**
 * The most recently read document that still exists in the library, so the
 * "jump back in" card can never point at a file the user deleted.
 */
export function resumeTarget(availableIds: string[]): ReadingProgress | null {
  const ids = new Set(availableIds);
  for (const entry of listProgress()) {
    if (ids.has(entry.docId)) return entry;
  }
  return null;
}
