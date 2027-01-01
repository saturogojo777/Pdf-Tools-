import { createSamplePdf } from '@/engine/sample';
import { mergePdfs } from '@/engine/merge';
import { extractPages } from '@/engine/split';
import { detectEncryption, protectPdf, unlockPdf } from '@/engine/security';
import { addPageNumbers } from '@/engine/markup';
import { inspectPdf } from '@/engine/inspect';
import { loadPdf } from '@/engine/pdfdoc';
import { canvasToRaster, renderPageToCanvas } from '@/engine/render';

export interface SelfTestStep {
  id: string;
  label: string;
  status: 'pass' | 'fail';
  detail: string;
  ms: number;
}

export interface SelfTestReport {
  steps: SelfTestStep[];
  passed: number;
  failed: number;
  totalMs: number;
}

/**
 * End-to-end on-device check of the real pipeline (parse → merge → extract →
 * encrypt → decrypt → stamp → pdf.js render). Used from Settings so anyone can
 * verify the engine on their own phone without uploading anything.
 */
export async function runSelfTest(onStep?: (step: SelfTestStep) => void): Promise<SelfTestReport> {
  const steps: SelfTestStep[] = [];
  const started = performance.now();
  let sample: Uint8Array | null = null;

  const record = async (id: string, label: string, task: () => Promise<string>) => {
    const stepStart = performance.now();
    try {
      const detail = await task();
      const step: SelfTestStep = {
        id,
        label,
        status: 'pass',
        detail,
        ms: Math.round(performance.now() - stepStart),
      };
      steps.push(step);
      onStep?.(step);
    } catch (error) {
      const step: SelfTestStep = {
        id,
        label,
        status: 'fail',
        detail: error instanceof Error ? error.message : String(error),
        ms: Math.round(performance.now() - stepStart),
      };
      steps.push(step);
      onStep?.(step);
    }
  };

  await record('parse', 'Parse a generated PDF', async () => {
    const doc = await createSamplePdf('field-notes');
    sample = doc.bytes;
    const parsed = await loadPdf(doc.bytes);
    return `${parsed.getPageCount()} pages · ${Math.round(doc.bytes.byteLength / 1024)} KB`;
  });

  await record('merge', 'Merge two documents', async () => {
    if (!sample) throw new Error('No sample available');
    const extra = await createSamplePdf('invoice');
    const output = await mergePdfs([
      { name: 'a.pdf', bytes: sample },
      { name: 'b.pdf', bytes: extra.bytes },
    ]);
    return `${output.pageCount} pages merged`;
  });

  await record('extract', 'Extract a page range', async () => {
    if (!sample) throw new Error('No sample available');
    const output = await extractPages(sample, [1, 2]);
    return `${output.pageCount} pages extracted`;
  });

  await record('protect', 'Encrypt with AES-256', async () => {
    if (!sample) throw new Error('No sample available');
    const protectedDoc = await protectPdf(sample, { userPassword: 'pageforge-test', permissions: { printing: false, copying: false, modifying: false, annotating: true } });
    const encrypted = await detectEncryption(protectedDoc.bytes);
    if (!encrypted) throw new Error('Output was not encrypted');
    let blocked = false;
    try {
      await loadPdf(protectedDoc.bytes);
    } catch {
      blocked = true;
    }
    if (!blocked) throw new Error('Encrypted file opened without a password');
    return 'Password enforced';
  });

  await record('unlock', 'Decrypt back to plain PDF', async () => {
    if (!sample) throw new Error('No sample available');
    const locked = await protectPdf(sample, { userPassword: 'pageforge-test' });
    const unlocked = await unlockPdf(locked.bytes, { password: 'pageforge-test' });
    if (await detectEncryption(unlocked.bytes)) throw new Error('Still encrypted');
    const doc = await loadPdf(unlocked.bytes);
    return `${doc.getPageCount()} pages readable`;
  });

  await record('stamp', 'Stamp page numbers', async () => {
    if (!sample) throw new Error('No sample available');
    const output = await addPageNumbers(sample, {
      format: 'page-n-of-total',
      startAt: 1,
      fontSize: 9,
      marginPt: 22,
      position: 'bottom-center',
    });
    return `${output.pageCount} pages stamped`;
  });

  await record('render', 'Render page with pdf.js', async () => {
    if (!sample) throw new Error('No sample available');
    const canvas = await renderPageToCanvas(sample, 0, { scale: 0.6 });
    if (canvas.width < 10 || canvas.height < 10) throw new Error('Empty canvas');
    return `${canvas.width}×${canvas.height} px canvas`;
  });

  await record('raster', 'Render a page off the UI thread', async () => {
    if (!sample) throw new Error('No sample available');
    // Reports which path actually carried the work, so the worker claim is verifiable on device.
    const [{ getBrowserRasterizer }, { workerRasterSupported }] = await Promise.all([
      import('@/engine/render'),
      import('@/engine/rasterClient'),
    ]);
    const rasterize = await getBrowserRasterizer();
    const raster = await rasterize(sample, 0, { scale: 0.6, format: 'jpeg', quality: 0.7 });
    if (raster.data.byteLength < 256) throw new Error('Empty raster');
    return `${Math.round(raster.data.byteLength / 1024)} KB · ${
      workerRasterSupported() ? 'background worker' : 'main thread (worker unavailable)'
    }`;
  });

  await record('inspect', 'Read metadata + geometry', async () => {
    if (!sample) throw new Error('No sample available');
    const info = await inspectPdf(sample);
    return `${info.pageCount} pages · ${info.metadata.title ?? 'untitled'}`;
  });

  // Silence unused-import style warnings for the raster helper used by the render step.
  void canvasToRaster;

  return {
    steps,
    passed: steps.filter((step) => step.status === 'pass').length,
    failed: steps.filter((step) => step.status === 'fail').length,
    totalMs: Math.round(performance.now() - started),
  };
}
