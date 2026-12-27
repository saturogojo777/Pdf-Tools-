/**
 * Bounds concurrent pdf.js renders so a 40-page grid cannot lock up a phone.
 * Tasks are queued in FIFO order and cancelled requests are simply skipped by callers.
 */
const MAX_CONCURRENT = 2;
let active = 0;
const waiting: (() => void)[] = [];

function next(): void {
  if (active >= MAX_CONCURRENT) return;
  const resume = waiting.shift();
  if (resume) resume();
}

export async function enqueueRender<T>(task: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  active += 1;
  try {
    return await task();
  } finally {
    active -= 1;
    next();
  }
}
