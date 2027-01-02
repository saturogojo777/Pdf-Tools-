/**
 * Is the language model actually inside this build?
 *
 * Written after a device run sat on "loading language traineddata" forever: the asset was not at the
 * URL the engine asked for, and tesseract.js never surfaces that as an error — its worker just never
 * answers. One HEAD request turns a silent hang into a sentence the user can act on.
 */
import { PdfToolError } from './errors';
import type { OcrLang } from './ocr';

const ASSET_BASE = `${import.meta.env.BASE_URL}tesseract/`;

/** Where the engine expects this language's model to live. */
export function ocrLanguageUrl(language: OcrLang): string {
  return `${ASSET_BASE}lang/${language}.traineddata`;
}

const checked = new Map<string, Promise<void>>();

async function probe(url: string, timeoutMs: number): Promise<boolean> {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const head = await fetch(url, { method: 'HEAD', signal: controller?.signal });
    if (head.ok) return true;
    // Some static servers refuse HEAD; a plain GET is the fallback, not a second opinion.
    const get = await fetch(url, { signal: controller?.signal });
    return get.ok;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Resolves when every requested model is reachable, rejects with a readable error otherwise. Results
 * are cached per language set so a ten-page run costs at most three requests.
 */
export function assertOcrLanguagesAvailable(
  languages: OcrLang[],
  options: { timeoutMs?: number; fetcher?: (url: string, timeoutMs: number) => Promise<boolean> } = {},
): Promise<void> {
  const key = languages.join('+');
  const cached = checked.get(key);
  if (cached) return cached;

  const timeoutMs = options.timeoutMs ?? 15000;
  const run = (async () => {
    const results = await Promise.all(
      languages.map(async (language) => ({
        language,
        url: ocrLanguageUrl(language),
        ok: await (options.fetcher ?? probe)(ocrLanguageUrl(language), timeoutMs),
      })),
    );
    const missing = results.filter((result) => !result.ok);
    if (missing.length > 0) {
      throw new PdfToolError(
        'OCR_UNAVAILABLE',
        `the ${missing.map((result) => result.language).join(', ')} language data is missing from this build (${missing[0]!.url}) — reinstall PageForge`,
      );
    }
  })();

  checked.set(key, run);
  // A failed probe must not stay cached as a permanent verdict only if the files can appear later,
  // and on Android they cannot: the assets are read-only inside the APK.
  run.catch(() => checked.delete(key));
  return run;
}

/** For tests and for a rebuild in the same session. */
export function resetOcrAssetProbe(): void {
  checked.clear();
}
