/**
 * Personal bookmarks, kept on-device beside the reading position.
 *
 * A bookmark is a page the reader chose to come back to, which is why it is stored apart from the
 * PDF's own outline: the outline belongs to the document, this belongs to the person reading it.
 * Same contract as `progress.ts` — tiny records, best-effort writes, and a corrupt record can never
 * stop a document from opening.
 */

export interface Bookmark {
  id: string;
  /** 1-based page number, the number the reader shows. */
  page: number;
  label: string;
  createdAt: number;
}

const STORAGE_KEY = 'pageforge.bookmarks.v1';
/** Enough for a study guide, small enough that the whole map stays a few kilobytes. */
const MAX_PER_DOC = 60;
/** Keeps the map bounded when someone opens dozens of documents. */
const MAX_DOCS = 40;
const MAX_LABEL = 80;

type BookmarkMap = Record<string, Bookmark[]>;

let idCounter = 0;

function newId(): string {
  idCounter += 1;
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  return `bm-${Date.now().toString(36)}-${random}-${idCounter}`;
}

function normalizeLabel(label: string, page: number): string {
  const trimmed = label.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL);
  return trimmed || `Page ${page}`;
}

function sanitize(value: unknown): Bookmark[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  const out: Bookmark[] = [];
  for (const entry of value) {
    const raw = entry as Partial<Bookmark> | null;
    if (!raw || typeof raw.page !== 'number' || !Number.isFinite(raw.page)) continue;
    const page = Math.max(1, Math.round(raw.page));
    if (seen.has(page)) continue;
    seen.add(page);
    out.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
      page,
      label: typeof raw.label === 'string' ? normalizeLabel(raw.label, page) : `Page ${page}`,
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
    });
  }
  return out.sort((a, b) => a.page - b.page);
}

function read(): BookmarkMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const map: BookmarkMap = {};
    for (const [docId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!docId) continue;
      const list = sanitize(value);
      if (list.length > 0) map[docId] = list;
    }
    return map;
  } catch {
    // Corrupt or unavailable storage must never block reading.
    return {};
  }
}

function write(map: BookmarkMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* private mode or quota: the bookmark simply is not remembered */
  }
}

/** Trims the map to the most recently touched documents, so storage cannot grow without a ceiling. */
function prune(map: BookmarkMap): BookmarkMap {
  const entries = Object.entries(map);
  if (entries.length <= MAX_DOCS) return map;
  const ranked = entries.sort((a, b) => {
    const latest = (list: Bookmark[]) => list.reduce((max, item) => Math.max(max, item.createdAt), 0);
    return latest(b[1]) - latest(a[1]);
  });
  return Object.fromEntries(ranked.slice(0, MAX_DOCS));
}

export function listBookmarks(docId: string): Bookmark[] {
  if (!docId) return [];
  return read()[docId] ?? [];
}

export function bookmarkFor(docId: string, page: number): Bookmark | null {
  const pageNumber = Math.max(1, Math.round(page));
  return listBookmarks(docId).find((entry) => entry.page === pageNumber) ?? null;
}

export function countBookmarks(docId: string): number {
  return listBookmarks(docId).length;
}

/** Every bookmark in the app, newest first — the Home screen's shortcut list. */
export function listAllBookmarks(): (Bookmark & { docId: string })[] {
  const map = read();
  const all: (Bookmark & { docId: string })[] = [];
  for (const [docId, list] of Object.entries(map)) {
    for (const entry of list) all.push({ ...entry, docId });
  }
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

/** Counts per document in a single read, for a list that shows every file at once. */
export function bookmarkCounts(docIds: string[]): Record<string, number> {
  const map = read();
  const counts: Record<string, number> = {};
  for (const id of docIds) {
    const list = map[id];
    if (list && list.length > 0) counts[id] = list.length;
  }
  return counts;
}

/**
 * Adds a bookmark for `page`, or renames the existing one on that page. Returns null only when the
 * arguments make no sense (no document id, page below 1).
 */
export function addBookmark(docId: string, page: number, label?: string): Bookmark | null {
  if (!docId) return null;
  const pageNumber = Math.round(page);
  if (!Number.isFinite(pageNumber) || pageNumber < 1) return null;
  const map = read();
  const list = map[docId] ?? [];
  const existing = list.find((entry) => entry.page === pageNumber);
  if (existing) {
    existing.label = normalizeLabel(label ?? existing.label, pageNumber);
    map[docId] = list;
    write(prune(map));
    return existing;
  }
  // Timestamps are milliseconds, and several marks can be added inside the same one. A strictly
  // increasing stamp keeps "newest first" honest instead of depending on sort stability.
  const latest = Object.values(map)
    .flat()
    .reduce((max, entry) => Math.max(max, entry.createdAt), 0);
  const bookmark: Bookmark = {
    id: newId(),
    page: pageNumber,
    label: normalizeLabel(label ?? '', pageNumber),
    createdAt: Math.max(Date.now(), latest + 1),
  };
  const next = [...list, bookmark].sort((a, b) => a.page - b.page);
  map[docId] = next.length > MAX_PER_DOC ? next.slice(next.length - MAX_PER_DOC) : next;
  write(prune(map));
  return bookmark;
}

export function renameBookmark(docId: string, id: string, label: string): Bookmark | null {
  const map = read();
  const list = map[docId];
  if (!list) return null;
  const target = list.find((entry) => entry.id === id);
  if (!target) return null;
  target.label = normalizeLabel(label, target.page);
  write(map);
  return target;
}

export function removeBookmark(docId: string, id: string): void {
  const map = read();
  const list = map[docId];
  if (!list) return;
  const next = list.filter((entry) => entry.id !== id);
  if (next.length === 0) delete map[docId];
  else map[docId] = next;
  write(map);
}

export function clearBookmarks(docId?: string): void {
  if (!docId) {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    return;
  }
  const map = read();
  if (!(docId in map)) return;
  delete map[docId];
  write(map);
}
