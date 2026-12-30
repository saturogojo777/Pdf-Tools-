// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { clearProgress, getProgress, listProgress, resumeTarget, saveProgress } from '@/lib/progress';

const KEY = 'pageforge.progress.v1';

describe('reading progress', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('stores and clamps a reading position', () => {
    saveProgress('doc-1', 4, 12);
    expect(getProgress('doc-1')).toMatchObject({ page: 4, pageCount: 12 });

    saveProgress('doc-1', 99, 12);
    expect(getProgress('doc-1')?.page).toBe(12);

    saveProgress('doc-1', 0, 12);
    expect(getProgress('doc-1')?.page).toBe(1);
  });

  it('ignores a corrupt payload instead of throwing', () => {
    localStorage.setItem(KEY, 'not json');
    expect(getProgress('doc-1')).toBeNull();
    expect(listProgress()).toEqual([]);
    saveProgress('doc-2', 2, 5);
    expect(getProgress('doc-2')?.page).toBe(2);
  });

  it('drops entries that lost their numeric page', () => {
    localStorage.setItem(KEY, JSON.stringify({ a: { page: 'nope' }, b: { page: 3, pageCount: 9 } }));
    expect(listProgress().map((entry) => entry.docId)).toEqual(['b']);
  });

  it('returns the newest position first', () => {
    saveProgress('older', 1, 4);
    const stamp = Date.now();
    localStorage.setItem(
      KEY,
      JSON.stringify({
        older: { page: 1, pageCount: 4, updatedAt: stamp - 5000 },
        newer: { page: 3, pageCount: 8, updatedAt: stamp },
      }),
    );
    expect(listProgress()[0]?.docId).toBe('newer');
  });

  it('only resumes documents that still exist', () => {
    saveProgress('deleted', 5, 10);
    saveProgress('alive', 2, 6);
    // Both are stored; only "alive" is still in the library.
    expect(resumeTarget(['alive'])?.docId).toBe('alive');
    expect(resumeTarget(['other'])).toBeNull();
  });

  it('clears one document or everything', () => {
    saveProgress('a', 1, 2);
    saveProgress('b', 1, 2);
    clearProgress('a');
    expect(getProgress('a')).toBeNull();
    expect(getProgress('b')).not.toBeNull();
    clearProgress();
    expect(listProgress()).toEqual([]);
  });

  it('caps the stored history', () => {
    for (let index = 0; index < 60; index += 1) saveProgress(`doc-${index}`, 1, 3);
    expect(listProgress().length).toBeLessThanOrEqual(40);
  });
});
