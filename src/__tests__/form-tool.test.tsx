// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { App } from '@/App';
import { createSamplePdf } from '@/engine/sample';
import { clearDocuments } from '@/lib/fileStore';

/**
 * Phase 5 UI — Fill a Form.
 *
 * The screen must: offer the picker, read real fields from the chosen PDF, group them by page,
 * enable the action only once something changed, and state honestly when a document has no form.
 */

beforeEach(async () => {
  localStorage.clear();
  window.location.hash = '/';
  await clearDocuments();
});

async function openTool() {
  window.location.hash = '/tool/forms';
  render(<App />);
  await waitFor(() => expect(screen.getByTestId('form-tool')).toBeTruthy(), { timeout: 8000 });
}

async function formFile(name = 'rental.pdf'): Promise<File> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText('Rental application', { x: 48, y: 780, size: 18, font });
  const form = doc.getForm();
  const text = form.createTextField('applicant.name');
  text.addToPage(page, { x: 48, y: 700, width: 300, height: 24 });
  const check = form.createCheckBox('applicant.accepts_terms');
  check.addToPage(page, { x: 48, y: 650, width: 16, height: 16 });
  const city = form.createDropdown('applicant.city');
  city.addOptions(['Lahore', 'Okara']);
  city.addToPage(page, { x: 48, y: 600, width: 200, height: 22 });
  const bytes = await doc.save();
  return new File([bytes as unknown as BlobPart], name, { type: 'application/pdf' });
}

async function choose(file: File) {
  const input = screen.getByTestId('form-picker-input') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
}

describe('fill a form screen', () => {
  it('starts with the picker and an explanation', async () => {
    await openTool();
    expect(screen.getByTestId('form-picker')).toBeTruthy();
    expect(screen.getByTestId('form-empty')).toBeTruthy();
    expect(screen.queryByTestId('form-run')).toBeNull();
  });

  it('reads text, checkbox and dropdown fields out of a real form', async () => {
    await openTool();
    await choose(await formFile());

    await waitFor(() => expect(screen.getByTestId('form-field-applicant.name')).toBeTruthy(), { timeout: 8000 });
    expect(screen.getByTestId('form-field-applicant.accepts_terms')).toBeTruthy();
    expect(screen.getByTestId('form-field-applicant.city')).toBeTruthy();
    expect(screen.getByTestId('form-page-0')).toBeTruthy();
    expect(screen.getByTestId('form-run')).toBeTruthy();
  });

  it('enables filling after an answer is typed', async () => {
    await openTool();
    await choose(await formFile());
    await waitFor(() => expect(screen.getByTestId('form-field-applicant.name')).toBeTruthy(), { timeout: 8000 });

    fireEvent.change(screen.getByTestId('form-field-applicant.name'), { target: { value: 'Ayesha Khan' } });
    await waitFor(() => expect(screen.getByTestId('form-tool').textContent).toContain('1 change'));
  });

  it('offers the flatten switch with an honest description', async () => {
    await openTool();
    await choose(await formFile());
    await waitFor(() => expect(screen.getByTestId('form-flatten')).toBeTruthy(), { timeout: 8000 });

    expect(screen.getByTestId('form-flatten').getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByTestId('form-flatten'));
    await waitFor(() => expect(screen.getByTestId('form-flatten').getAttribute('aria-checked')).toBe('true'));
    expect(screen.getByTestId('form-tool').textContent).toContain('cannot be edited afterwards');
  });

  it('says so when a PDF has no fields instead of pretending', async () => {
    await openTool();
    const sample = await createSamplePdf('invoice');
    await choose(new File([sample.bytes as unknown as BlobPart], 'plain.pdf', { type: 'application/pdf' }));

    await waitFor(() => expect(screen.getByTestId('form-no-fields')).toBeTruthy(), { timeout: 8000 });
    expect(screen.queryByTestId('form-run')).toBeNull();
  });
});
