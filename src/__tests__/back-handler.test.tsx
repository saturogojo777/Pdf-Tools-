import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerBackInterceptor, resetBackInterceptors, runBackInterceptors } from '@/state/backHandler';
import { nextBackAction } from '@/state/router';

describe('hardware back routing', () => {
  beforeEach(() => resetBackInterceptors());

  it('pops history, then goes home, then exits', () => {
    expect(nextBackAction(3, '/split')).toBe('history');
    expect(nextBackAction(2, '/split')).toBe('history');
    // Fresh launch straight onto a tool route (deep link / restore): no stack.
    expect(nextBackAction(1, '/split')).toBe('home');
    expect(nextBackAction(1, '/')).toBe('exit');
  });

  it('lets the top-most overlay claim the press, then falls through', () => {
    const sheet = vi.fn(() => true);
    const dialog = vi.fn(() => false);
    const releaseSheet = registerBackInterceptor(sheet);
    registerBackInterceptor(dialog);

    // Last registered is checked first.
    expect(runBackInterceptors()).toBe(true);
    expect(dialog).toHaveBeenCalledTimes(1);
    expect(sheet).toHaveBeenCalledTimes(1);

    releaseSheet();
    expect(runBackInterceptors()).toBe(false);
  });

  it('returns false when nothing is open', () => {
    expect(runBackInterceptors()).toBe(false);
  });

  it('unregistering twice is harmless', () => {
    const release = registerBackInterceptor(() => true);
    release();
    release();
    expect(runBackInterceptors()).toBe(false);
  });
});
