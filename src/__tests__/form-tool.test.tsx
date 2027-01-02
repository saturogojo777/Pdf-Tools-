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
  // jsdom has no layout: give every element a box so a tap on the page maps to real coordinates.
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 300, height: 420, right: 300, bottom: 420, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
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

  it('opens the field builder when a PDF has no fields instead of a dead end', async () => {
    await openTool();
    const sample = await createSamplePdf('invoice');
    await choose(new File([sample.bytes as unknown as BlobPart], 'plain.pdf', { type: 'application/pdf' }));

    // A flat PDF has nothing to fill, so the builder opens by itself.
    await waitFor(() => expect(screen.getByTestId('build-surface')).toBeTruthy(), { timeout: 8000 });
    expect(screen.getByTestId('form-mode-build').getAttribute('aria-selected')).toBe('true');

    // Asking for filling anyway still says the truth rather than showing an empty form.
    fireEvent.click(screen.getByTestId('form-mode-fill'));
    await waitFor(() => expect(screen.getByTestId('form-no-fields')).toBeTruthy(), { timeout: 8000 });
    expect(screen.queryByTestId('form-run')).toBeNull();
  });
});

describe('add fields to a flat PDF', () => {
  async function openBuilder() {
    await openTool();
    const sample = await createSamplePdf('invoice');
    await choose(new File([sample.bytes as unknown as BlobPart], 'blank-invoice.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(screen.getByTestId('build-surface')).toBeTruthy(), { timeout: 8000 });
  }

  const tap = (x: number, y: number) => {
    const surface = screen.getByTestId('build-surface');
    fireEvent.pointerDown(surface, { clientX: x, clientY: y, pointerId: 1 });
  };

  it('places a box where the page was tapped and names it', async () => {
    await openBuilder();
    expect(screen.getByTestId('build-empty')).toBeTruthy();
    expect((screen.getByTestId('build-run') as HTMLButtonElement).disabled).toBe(true);

    tap(120, 210);
    await waitFor(() => expect(screen.getByTestId('build-field-0')).toBeTruthy());
    expect((screen.getByTestId('build-name-0') as HTMLInputElement).value).toBe('field_1');
    expect(screen.queryByTestId('build-empty')).toBeNull();
    expect((screen.getByTestId('build-run') as HTMLButtonElement).disabled).toBe(false);

    fireEvent.change(screen.getByTestId('build-name-0'), { target: { value: 'customer_name' } });
    expect((screen.getByTestId('build-name-0') as HTMLInputElement).value).toBe('customer_name');

    // A dropdown row asks for its choices; the others do not.
    fireEvent.change(screen.getByTestId('build-type-0'), { target: { value: 'dropdown' } });
    await waitFor(() => expect(screen.getByTestId('build-options-0')).toBeTruthy());
    fireEvent.change(screen.getByTestId('build-type-0'), { target: { value: 'checkbox' } });
    await waitFor(() => expect(screen.queryByTestId('build-options-0')).toBeNull());

    fireEvent.click(screen.getByTestId('build-remove-0'));
    await waitFor(() => expect(screen.queryByTestId('build-field-0')).toBeNull());
    expect(screen.getByTestId('build-empty')).toBeTruthy();
  });

  it('builds the fields into the PDF and makes them fillable straight away', async () => {
    await openBuilder();

    // Page 1: a named text box.
    fireEvent.click(screen.getByTestId('build-kind-chip-text'));
    tap(140, 160);
    await waitFor(() => expect(screen.getByTestId('build-field-0')).toBeTruthy());
    fireEvent.change(screen.getByTestId('build-name-0'), { target: { value: 'customer_name' } });

    // Page 2: a checkbox.
    fireEvent.click(screen.getByTestId('build-page-next'));
    fireEvent.click(screen.getByTestId('build-kind-chip-checkbox'));
    tap(60, 90);
    await waitFor(() => expect(screen.getByTestId('build-field-1')).toBeTruthy());
    expect(screen.getByTestId('build-field-1').textContent).toContain('p2');

    fireEvent.click(screen.getByTestId('build-run'));
    // The result sheet reports what was created, and the drafts clear themselves.
    await waitFor(() => expect(screen.getByTestId('result-title').textContent).toContain('added'), {
      timeout: 20000,
    });
    expect(screen.getByTestId('result-title').textContent).toContain('1 text box');
    expect(screen.queryByTestId('build-field-1')).toBeNull();

    // The new fields are part of the document now, so filling them is the next step.
    await waitFor(() => expect(screen.getByTestId('form-field-customer_name')).toBeTruthy(), {
      timeout: 20000,
    });
    expect(screen.getByTestId('form-page-1')).toBeTruthy();
  });

  it('keeps existing fields when new ones are added to a real form', async () => {
    await openTool();
    await choose(await formFile('rental.pdf'));
    await waitFor(() => expect(screen.getByTestId('form-field-applicant.name')).toBeTruthy(), { timeout: 8000 });

    fireEvent.click(screen.getByTestId('form-mode-build'));
    await waitFor(() => expect(screen.getByTestId('build-surface')).toBeTruthy());
    expect(screen.getByTestId('build-existing-note').textContent).toContain('already has 3 fields');

    tap(150, 300);
    await waitFor(() => expect(screen.getByTestId('build-field-0')).toBeTruthy());
    fireEvent.change(screen.getByTestId('build-name-0'), { target: { value: 'signature_date' } });
    fireEvent.click(screen.getByTestId('build-run'));

    await waitFor(() => expect(screen.getByTestId('form-field-signature_date')).toBeTruthy(), {
      timeout: 20000,
    });
    expect(screen.getByTestId('form-field-applicant.name')).toBeTruthy();
  });
});
