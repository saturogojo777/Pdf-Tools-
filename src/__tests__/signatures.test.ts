// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { clearSignatures, forgetSignature, loadSignatures, saveSignature } from '@/lib/signatures';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG2 = `${PNG.slice(0, -4)}AAA=`;

describe('saved signatures', () => {
  beforeEach(() => {
    localStorage.clear();
    clearSignatures();
  });

  it('starts empty and survives a corrupt payload', () => {
    expect(loadSignatures()).toEqual([]);
    localStorage.setItem('pageforge.signatures.v1', '{not json');
    expect(loadSignatures()).toEqual([]);
  });

  it('keeps only the newest three and de-duplicates repeats', () => {
    saveSignature(PNG);
    saveSignature(PNG2);
    saveSignature(PNG);
    const all = loadSignatures();
    expect(all).toHaveLength(2);
    expect(all[0]?.dataUrl).toBe(PNG);
  });

  it('ignores values that are not image data URLs', () => {
    expect(saveSignature('javascript:alert(1)')).toEqual([]);
    expect(loadSignatures()).toEqual([]);
  });

  it('forgets a single signature by id', () => {
    const [first] = saveSignature(PNG);
    saveSignature(PNG2);
    const after = forgetSignature(first!.id);
    expect(after).toHaveLength(1);
    expect(after[0]?.dataUrl).toBe(PNG2);
  });

  it('drops entries without a usable data URL, keeping valid ones', () => {
    localStorage.setItem(
      'pageforge.signatures.v1',
      JSON.stringify([{ id: 'a', dataUrl: 'nope' }, { id: 'b', dataUrl: PNG }]),
    );
    expect(loadSignatures()).toEqual([{ id: 'b', dataUrl: PNG, createdAt: undefined as unknown as number }]);
  });
});
