import { beforeEach, describe, expect, it } from 'vitest';
import {
  assertOcrLanguagesAvailable,
  ocrLanguageUrl,
  resetOcrAssetProbe,
} from '@/engine/ocrAssetsProbe';
import { isPdfToolError } from '@/engine/errors';

/**
 * The probe exists because a missing model used to be a silent hang on the device. It must resolve
 * fast when the file is there, and name the language when it is not.
 */
describe('assertOcrLanguagesAvailable', () => {
  beforeEach(() => resetOcrAssetProbe());

  it('asks for the exact file the engine loads', () => {
    expect(ocrLanguageUrl('eng')).toMatch(/tesseract\/lang\/eng\.traineddata$/);
  });

  it('passes when every model answers', async () => {
    const asked: string[] = [];
    await assertOcrLanguagesAvailable(['eng', 'urd'], {
      fetcher: async (url) => {
        asked.push(url);
        return true;
      },
    });
    expect(asked).toHaveLength(2);
    expect(asked[0]).toMatch(/eng\.traineddata$/);
    expect(asked[1]).toMatch(/urd\.traineddata$/);
  });

  it('names the missing language and is retryable', async () => {
    const error = await assertOcrLanguagesAvailable(['eng', 'ara'], {
      fetcher: async (url) => !url.includes('ara'),
    }).catch((reason) => reason);

    expect(isPdfToolError(error)).toBe(true);
    expect((error as { code: string }).code).toBe('OCR_UNAVAILABLE');
    expect((error as { message: string }).message).toContain('ara');
    expect((error as { message: string }).message).toContain('reinstall');

    // The failure is not cached: a second call probes again and now succeeds.
    await expect(
      assertOcrLanguagesAvailable(['eng', 'ara'], { fetcher: async () => true }),
    ).resolves.toBeUndefined();
  });

  it('probes a language set once', async () => {
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return true;
    };
    await assertOcrLanguagesAvailable(['eng'], { fetcher });
    await assertOcrLanguagesAvailable(['eng'], { fetcher });
    expect(calls).toBe(1);
  });
});
