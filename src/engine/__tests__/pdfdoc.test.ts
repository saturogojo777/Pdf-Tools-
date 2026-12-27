import { describe, expect, it } from 'vitest';
import {
  assertReadablePdf,
  hasEncryptDictionary,
  loadPdf,
  savePdf,
  summarisePdf,
} from '../pdfdoc';
import { PdfToolError } from '../errors';
import { makeBrokenPdf, makeEncryptedPdf, makePdf } from './fixtures';

describe('pdfdoc', () => {
  it('rejects empty, non-PDF, and oversized input with specific codes', () => {
    expect(() => assertReadablePdf(new Uint8Array(0))).toThrowError(PdfToolError);
    try {
      assertReadablePdf(new TextEncoder().encode('hello world'));
    } catch (error) {
      expect((error as PdfToolError).code).toBe('NOT_A_PDF');
    }
    try {
      assertReadablePdf(new Uint8Array(2048), 1024);
    } catch (error) {
      expect((error as PdfToolError).code).toBe('TOO_LARGE');
    }
  });

  it('loads a real PDF and reports page count', async () => {
    const bytes = await makePdf([{}, {}, {}]);
    assertReadablePdf(bytes);
    const doc = await loadPdf(bytes);
    expect(doc.getPageCount()).toBe(3);
  });

  it('detects an encrypted trailer without the password', async () => {
    const encrypted = await makeEncryptedPdf('hunter2');
    expect(hasEncryptDictionary(encrypted)).toBe(true);
    expect(hasEncryptDictionary(await makePdf([{}]))).toBe(false);
  });

  it('maps missing/wrong passwords to distinct error codes', async () => {
    const encrypted = await makeEncryptedPdf('hunter2');

    await expect(loadPdf(encrypted)).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' });
    await expect(loadPdf(encrypted, { password: 'wrong' })).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });

    const opened = await loadPdf(encrypted, { password: 'hunter2' });
    expect(opened.getPageCount()).toBe(2);
  });

  it('reports corrupted structures instead of producing empty output', async () => {
    await expect(loadPdf(makeBrokenPdf())).rejects.toBeInstanceOf(PdfToolError);
    await expect(loadPdf(makeBrokenPdf())).rejects.toMatchObject({ code: 'CORRUPTED' });
  });

  it('round-trips save -> load', async () => {
    const doc = await loadPdf(await makePdf([{ width: 320, height: 480 }], 'Round trip'));
    const saved = await savePdf(doc);
    const reloaded = await loadPdf(saved);
    const size = reloaded.getPage(0).getSize();
    expect(size.width).toBeCloseTo(320, 1);
    expect(size.height).toBeCloseTo(480, 1);
    expect(reloaded.getTitle()).toBe('Round trip');
  });

  it('summarises page count and encryption state', async () => {
    const encrypted = await makeEncryptedPdf('pw', 3);
    await expect(summarisePdf(encrypted)).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' });
    const summary = await summarisePdf(encrypted, 'pw');
    expect(summary.pageCount).toBe(3);
    expect(summary.encrypted).toBe(true);
  });
});
