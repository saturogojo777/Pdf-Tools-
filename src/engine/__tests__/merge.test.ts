import { describe, expect, it } from 'vitest';
import { mergePdfs } from '../merge';
import { loadPdf } from '../pdfdoc';
import { makeEncryptedPdf, makePdf } from './fixtures';

const pageBoxes = async (bytes: Uint8Array) => {
  const doc = await loadPdf(bytes);
  return doc.getPages().map((page) => {
    const size = page.getSize();
    return `${Math.round(size.width)}x${Math.round(size.height)}`;
  });
};

describe('mergePdfs', () => {
  it('merges files in the given order and reports real page counts', async () => {
    const first = await makePdf([{ width: 200, height: 300 }, { width: 200, height: 300 }]);
    const second = await makePdf([{ width: 320, height: 480 }]);
    const third = await makePdf([{ width: 400, height: 500 }, { width: 400, height: 500 }, { width: 400, height: 500 }]);

    const progress: number[] = [];
    const output = await mergePdfs(
      [
        { name: 'first.pdf', bytes: first },
        { name: 'second.pdf', bytes: second },
        { name: 'third.pdf', bytes: third },
      ],
      { onProgress: (value) => progress.push(value) },
    );

    expect(output.pageCount).toBe(6);
    expect(output.mimeType).toBe('application/pdf');
    expect(output.size).toBe(output.bytes.byteLength);
    expect(await pageBoxes(output.bytes)).toEqual([
      '200x300',
      '200x300',
      '320x480',
      '400x500',
      '400x500',
      '400x500',
    ]);
    expect(progress.length).toBeGreaterThan(0);
    expect(progress.at(-1)).toBe(1);
    // Progress must be monotonic and bounded — no fake looping animations.
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.every((value) => value >= 0 && value <= 1)).toBe(true);
  });

  it('respects the supplied order rather than file names', async () => {
    const small = await makePdf([{ width: 100, height: 100 }]);
    const large = await makePdf([{ width: 500, height: 500 }]);
    const output = await mergePdfs([
      { name: 'z-small.pdf', bytes: small },
      { name: 'a-large.pdf', bytes: large },
    ]);
    expect(await pageBoxes(output.bytes)).toEqual(['100x100', '500x500']);
  });

  it('fails loudly when a source is encrypted and no password is supplied', async () => {
    const plain = await makePdf([{}]);
    const locked = await makeEncryptedPdf('open-sesame');
    await expect(
      mergePdfs([
        { name: 'plain.pdf', bytes: plain },
        { name: 'locked.pdf', bytes: locked },
      ]),
    ).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' });
  });

  it('merges an encrypted source when its password is provided', async () => {
    const plain = await makePdf([{ width: 210, height: 297 }]);
    const locked = await makeEncryptedPdf('open-sesame', 2);
    const output = await mergePdfs([
      { name: 'plain.pdf', bytes: plain },
      { name: 'locked.pdf', bytes: locked, password: 'open-sesame' },
    ]);
    expect(output.pageCount).toBe(3);
    const reloaded = await loadPdf(output.bytes);
    expect(reloaded.getPageCount()).toBe(3);
  });

  it('rejects an empty source list', async () => {
    await expect(mergePdfs([])).rejects.toMatchObject({ code: 'EMPTY_SELECTION' });
  });

  it('rejects a corrupted source instead of emitting a partial merge', async () => {
    const good = await makePdf([{}]);
    await expect(
      mergePdfs([
        { name: 'good.pdf', bytes: good },
        { name: 'bad.pdf', bytes: new TextEncoder().encode('%PDF-1.7 not really') },
      ]),
    ).rejects.toBeInstanceOf(Error);
  });
});
