/** Pure full-document search used by the reader. No pdf.js, no DOM — fully testable. */

export interface PageText {
  /** 1-based page number as shown to the user. */
  page: number;
  text: string;
}

export interface SearchMatch {
  page: number;
  /** Character offset of the match inside the page text. */
  offset: number;
  /** Short excerpt with the query inside it. */
  snippet: string;
  /** Part of the snippet before the query (for bold rendering in the UI). */
  before: string;
  /** The matched text exactly as it appears in the document. */
  match: string;
  /** Part of the snippet after the match. */
  after: string;
}

export interface SearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  /** Hard cap so a one-letter query cannot freeze the UI. */
  limit?: number;
  /** Characters shown on each side of the match. */
  context?: number;
}

export interface SearchOutcome {
  matches: SearchMatch[];
  /** Matches per page, in page order. */
  perPage: { page: number; count: number }[];
  total: number;
  /** True when the cap was hit, so the UI can say "showing the first N". */
  truncated: boolean;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function buildPattern(query: string, options: SearchOptions): RegExp | null {
  const trimmed = query.trim();
  if (trimmed.length === 0) return null;
  const body = options.wholeWord ? `\\b${escapeRegExp(trimmed)}\\b` : escapeRegExp(trimmed);
  try {
    return new RegExp(body, options.caseSensitive ? 'g' : 'gi');
  } catch {
    // A pattern that cannot compile is treated as "no query", never a crash.
    return null;
  }
}

function tidy(value: string): string {
  return value.replace(/\s+/g, ' ');
}

/** Finds every occurrence of the query, page by page, with a readable snippet. */
export function findMatches(pages: PageText[], query: string, options: SearchOptions = {}): SearchOutcome {
  const pattern = buildPattern(query, options);
  const limit = options.limit ?? 300;
  const context = options.context ?? 40;
  if (!pattern) return { matches: [], perPage: [], total: 0, truncated: false };

  const matches: SearchMatch[] = [];
  const perPage: { page: number; count: number }[] = [];
  let total = 0;

  for (const page of pages) {
    let pageCount = 0;
    pattern.lastIndex = 0;
    let hit = pattern.exec(page.text);
    while (hit) {
      total += 1;
      pageCount += 1;
      if (matches.length < limit) {
        const start = Math.max(0, hit.index - context);
        const end = Math.min(page.text.length, hit.index + hit[0].length + context);
        const rawBefore = page.text.slice(start, hit.index);
        const rawAfter = page.text.slice(hit.index + hit[0].length, end);
        const before = `${start > 0 ? '…' : ''}${tidy(rawBefore)}`;
        const after = `${tidy(rawAfter)}${end < page.text.length ? '…' : ''}`;
        matches.push({
          page: page.page,
          offset: hit.index,
          snippet: `${before}${hit[0]}${after}`,
          before,
          match: hit[0],
          after,
        });
      }
      if (hit[0].length === 0) pattern.lastIndex += 1;
      hit = pattern.exec(page.text);
    }
    if (pageCount > 0) perPage.push({ page: page.page, count: pageCount });
  }

  return { matches, perPage, total, truncated: total > matches.length };
}

/** "3 matches on 2 pages" style summary that never lies about the count. */
export function describeSearch(outcome: SearchOutcome): string {
  if (outcome.total === 0) return 'No matches';
  const pages = outcome.perPage.length;
  return `${outcome.total} match${outcome.total === 1 ? '' : 'es'} on ${pages} page${pages === 1 ? '' : 's'}`;
}
