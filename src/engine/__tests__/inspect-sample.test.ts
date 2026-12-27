import { describe, expect, it } from 'vitest';
import { inspectPdf } from '../inspect';
import { createSamplePdf, createSampleSet } from '../sample';
import { loadPdf } from '../pdfdoc';
import { makeEncryptedPdf, makePdf } from './fixtures';

describe('inspectPdf', () => {
  it('reports metadata, page geometry and encryption state', async () => {
    const bytes = await makePdf(
      [
        { width: 300, height: 400 },
        { width: 500, height: 600, rotation: 90 },
      ],
      'Inspection target',
    );
    const result = await inspectPdf(bytes);

    expect(result.pageCount).toBe(2);
    expect(result.encrypted).toBe(false);
    expect(result.fileSize).toBe(bytes.byteLength);
    expect(result.metadata.title).toBe('Inspection target');
    expect(result.pages[0]).toEqual({ index: 0, width: 300, height: 400, rotation: 0 });
    expect(result.pages[1]?.rotation).toBe(90);
    expect(result.aspect).toBeCloseTo(0.75, 2);
  });

  it('flags encrypted documents', async () => {
    const result = await inspectPdf(await makeEncryptedPdf('pw', 2), 'pw');
    expect(result.encrypted).toBe(true);
    expect(result.pageCount).toBe(2);
  });

  it('requires the password for encrypted documents', async () => {
    await expect(inspectPdf(await makeEncryptedPdf('pw'))).rejects.toMatchObject({
      code: 'PASSWORD_REQUIRED',
    });
  });
});

describe('sample documents', () => {
  it('generates valid sample PDFs with distinct page counts', async () => {
    const notes = await createSamplePdf('field-notes');
    expect(notes.name).toBe('Field-Notes.pdf');
    expect((await loadPdf(notes.bytes)).getPageCount()).toBe(6);

    const invoice = await createSamplePdf('invoice');
    expect((await loadPdf(invoice.bytes)).getPageCount()).toBe(3);

    const portfolio = await createSamplePdf('portfolio');
    const portfolioDoc = await loadPdf(portfolio.bytes);
    expect(portfolioDoc.getPageCount()).toBe(3);
    const size = portfolioDoc.getPage(0).getSize();
    expect(size.width).toBeGreaterThan(size.height);
  });

  it('builds a full sample set for the merge demo', async () => {
    const set = await createSampleSet();
    expect(set.map((doc) => doc.name)).toEqual(['Field-Notes.pdf', 'Invoices-Q4.pdf', 'Portfolio.pdf']);
    const counts = await Promise.all(set.map(async (doc) => (await loadPdf(doc.bytes)).getPageCount()));
    expect(counts).toEqual([6, 3, 3]);
  });
});
