/**
 * Last-crash record.
 *
 * A production crash only ever shows "Minified React error #310", which is enough to know that
 * something broke but not *what*. The boundary therefore keeps the message plus the React
 * component stack on this device, so a screenshot of the error card names the exact component and
 * the next release can fix the real cause instead of guessing. Nothing leaves the phone: the record
 * lives in localStorage and is only read back by the error card's own "details" row.
 */

const KEY = 'pageforge.lastCrash';
const MAX_RECORDS = 3;

export interface CrashRecord {
  message: string;
  /** React's component stack — the part that names the failing component. */
  componentStack: string;
  /** Route the user was on when it threw, e.g. `/reader`. */
  route: string;
  at: number;
  appVersion: string;
}

function isRecord(value: unknown): value is CrashRecord {
  return Boolean(value) && typeof value === 'object' && typeof (value as CrashRecord).message === 'string';
}

/** Newest first. Returns [] when storage is unavailable (private mode, quota, no window). */
export function readCrashes(): CrashRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecord).slice(0, MAX_RECORDS);
  } catch {
    return [];
  }
}

export function recordCrash(input: Omit<CrashRecord, 'at' | 'appVersion' | 'route'> & { route?: string; at?: number; appVersion?: string }): CrashRecord {
  const record: CrashRecord = {
    message: input.message || 'Unknown error',
    componentStack: (input.componentStack ?? '').trim(),
    route: input.route || (typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '') || '/' : '/'),
    at: input.at ?? Date.now(),
    appVersion: input.appVersion ?? currentVersion(),
  };
  try {
    const next = [record, ...readCrashes()].slice(0, MAX_RECORDS);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* diagnostics are best-effort: never let logging crash the crash screen */
  }
  return record;
}

export function clearCrashes(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** The version string baked into the build, so two crash reports can be compared. */
export function currentVersion(): string {
  try {
    return (import.meta.env?.VITE_APP_VERSION as string | undefined) ?? 'dev';
  } catch {
    return 'dev';
  }
}

/** One-line summary used by the "Copy details" button. */
export function crashSummary(record: CrashRecord): string {
  const lines = [
    `PageForge ${record.appVersion} · ${record.route}`,
    `When: ${new Date(record.at).toISOString()}`,
    `Error: ${record.message}`,
  ];
  if (record.componentStack) lines.push('Component stack:', record.componentStack);
  return lines.join('\n');
}
