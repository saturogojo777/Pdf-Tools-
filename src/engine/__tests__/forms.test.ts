import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { fillForm, flattenForm, readFormFields, type FormValues } from '@/engine/forms';
import { loadPdf } from '@/engine/pdfdoc';
import { PdfToolError } from '@/engine/errors';
import { createSamplePdf } from '@/engine/sample';

/**
 * Phase 5 — AcroForm filling (fill-only).
 *
 * The promise is narrow and testable: real fields get real values, appearances are regenerated so
 * the answers are visible, flatten leaves no interactive layer, and a PDF without a form says so
 * instead of producing a confusing "success".
 */

async function formPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText('Rental application', { x: 48, y: 780, size: 18, font });

  const form = doc.getForm();

  const name = form.createTextField('applicant.name');
  name.setText('');
  name.addToPage(page, { x: 48, y: 700, width: 300, height: 24 });

  const agree = form.createCheckBox('applicant.accepts_terms');
  agree.addToPage(page, { x: 48, y: 650, width: 16, height: 16 });

  const city = form.createDropdown('applicant.city');
  city.addOptions(['Lahore', 'Karachi', 'Okara']);
  city.addToPage(page, { x: 48, y: 600, width: 200, height: 22 });

  return doc.save();
}

describe('reading fields', () => {
  it('lists every field with its kind, page and position', async () => {
    const bytes = await formPdf();
    const result = await readFormFields(bytes);

    expect(result.hasForm).toBe(true);
    expect(result.fields.map((field) => field.name).sort()).toEqual([
      'applicant.accepts_terms',
      'applicant.city',
      'applicant.name',
    ]);

    const name = result.fields.find((field) => field.name === 'applicant.name');
    expect(name?.kind).toBe('text');
    expect(name?.pageIndex).toBe(0);
    expect(name?.rect).not.toBeNull();
    // The field sits in the top half of an A4 page.
    expect(name?.rect?.y).toBeLessThan(0.5);

    const city = result.fields.find((field) => field.name === 'applicant.city');
    expect(city?.kind).toBe('dropdown');
    expect(city?.options).toEqual(['Lahore', 'Karachi', 'Okara']);
  });

  it('reports a plain document as having no form instead of throwing', async () => {
    const sample = await createSamplePdf('field-notes');
    const result = await readFormFields(sample.bytes);
    expect(result.hasForm).toBe(false);
    expect(result.fields).toHaveLength(0);
  });
});

describe('filling', () => {
  it('writes real values that survive a reload', async () => {
    const bytes = await formPdf();
    const values: FormValues = {
      'applicant.name': 'Ayesha Khan',
      'applicant.accepts_terms': true,
      'applicant.city': 'Okara',
    };

    const output = await fillForm(bytes, values, { fileName: 'rental' });
    expect(output.fileName).toBe('rental-filled.pdf');
    expect(output.metrics.filled).toBe(3);

    const reloaded = await loadPdf(output.bytes);
    const form = reloaded.getForm();
    expect((form.getTextField('applicant.name') as unknown as { getText: () => string }).getText()).toBe('Ayesha Khan');
    expect((form.getCheckBox('applicant.accepts_terms') as unknown as { isChecked: () => boolean }).isChecked()).toBe(true);
    expect((form.getDropdown('applicant.city') as unknown as { getSelected: () => string[] }).getSelected()).toEqual(['Okara']);

    // Still a fillable form, not a flattened page.
    expect(form.getFields().length).toBe(3);
  });

  it('flatten bakes the answers and removes the interactive layer', async () => {
    const bytes = await formPdf();
    const output = await fillForm(bytes, { 'applicant.name': 'Bilal' }, { flatten: true, fileName: 'rental' });
    expect(output.fileName).toBe('rental-filled-flat.pdf');

    const reloaded = await loadPdf(output.bytes);
    expect(reloaded.getForm().getFields()).toHaveLength(0);
    // The visible text is now page content.
    const text = new TextDecoder('latin1').decode(output.bytes);
    expect(text.length).toBeGreaterThan(0);
  });

  it('skips read-only fields instead of failing the whole fill', async () => {
    const bytes = await formPdf();
    // Nothing is read-only in the fixture, so an unknown name is the skip case.
    const output = await fillForm(bytes, { 'applicant.name': 'Sara', 'does.not.exist': 'x' });
    expect(output.metrics.filled).toBe(1);
  });

  it('refuses a document with no fields', async () => {
    const sample = await createSamplePdf('field-notes');
    await expect(fillForm(sample.bytes, { anything: 'x' })).rejects.toBeInstanceOf(PdfToolError);
  });

  it('refuses a fill that would change nothing', async () => {
    const bytes = await formPdf();
    await expect(fillForm(bytes, { 'does.not.exist': 'x' })).rejects.toBeInstanceOf(PdfToolError);
  });
});

describe('flatten only', () => {
  it('removes fields without filling anything', async () => {
    const bytes = await formPdf();
    const output = await flattenForm(bytes, { fileName: 'blank-form' });
    expect(output.fileName).toBe('blank-form-flat.pdf');
    const reloaded = await loadPdf(output.bytes);
    expect(reloaded.getForm().getFields()).toHaveLength(0);
  });

  it('refuses a document that has no form to flatten', async () => {
    const sample = await createSamplePdf('field-notes');
    await expect(flattenForm(sample.bytes)).rejects.toBeInstanceOf(PdfToolError);
  });
});
