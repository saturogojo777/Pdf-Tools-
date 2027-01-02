import { describe, expect, it } from 'vitest';
import { addFormFields, fillForm, flattenForm, readFormFields, readPageBoxes, type NewFieldSpec } from '@/engine/forms';
import { PdfToolError } from '@/engine/errors';
import { createSamplePdf } from '@/engine/sample';

/**
 * B5 part two — building a form out of a PDF that has none.
 *
 * The bar: the output must be a real form (reopenable, fillable in another app), the tap position
 * must survive the round-trip through PDF coordinates, and a lazy or duplicated name must not be
 * able to make the file invalid.
 */

async function sampleBytes(): Promise<Uint8Array> {
  const sample = await createSamplePdf('invoice');
  return sample.bytes;
}

const TEXT: NewFieldSpec = {
  name: 'customer_name',
  kind: 'text',
  pageIndex: 0,
  rect: { x: 0.1, y: 0.2, width: 0.4, height: 0.06 },
};

describe('building form fields', () => {
  it('adds a text box, a checkbox and a dropdown that another app can read back', async () => {
    const bytes = await sampleBytes();
    const boxes = await readPageBoxes(bytes);
    expect(boxes.length).toBeGreaterThan(0);

    const output = await addFormFields(
      bytes,
      [
        TEXT,
        { name: 'agree', kind: 'checkbox', pageIndex: 0, rect: { x: 0.1, y: 0.35, width: 0.04, height: 0.03 } },
        {
          name: 'plan',
          kind: 'dropdown',
          pageIndex: 0,
          rect: { x: 0.1, y: 0.5, width: 0.3, height: 0.05 },
          options: ['Monthly', 'Yearly'],
        },
      ],
      { fileName: 'Invoice.pdf' },
    );

    expect(output.fileName).toBe('Invoice-form.pdf');
    expect(output.notes[0]).toContain('1 text box');
    expect(output.notes[0]).toContain('1 checkbox');
    expect(output.notes[0]).toContain('1 dropdown');
    expect(output.metrics?.added).toBe(3);

    const reopened = await readFormFields(output.bytes);
    expect(reopened.hasForm).toBe(true);
    const byName = new Map(reopened.fields.map((field) => [field.name, field]));
    expect(byName.get('customer_name')?.kind).toBe('text');
    expect(byName.get('agree')?.kind).toBe('checkbox');
    expect(byName.get('plan')?.kind).toBe('dropdown');
    expect(byName.get('plan')?.options).toEqual(['Monthly', 'Yearly']);

    // The tap position survives the flip into PDF coordinates.
    const name = byName.get('customer_name')!;
    expect(name.pageIndex).toBe(0);
    expect(name.rect?.x).toBeCloseTo(0.1, 2);
    expect(name.rect?.y).toBeCloseTo(0.2, 2);
    expect(name.rect?.width).toBeCloseTo(0.4, 2);
    expect(name.rect?.height).toBeCloseTo(0.06, 2);

    // And the new fields are real: they can be filled and flattened.
    const filled = await fillForm(output.bytes, {
      customer_name: 'Ayesha Khan',
      agree: true,
      plan: 'Yearly',
    });
    expect(filled.notes[0]).toContain('3 fields filled');
    const flat = await flattenForm(filled.bytes);
    expect((await readFormFields(flat.bytes)).hasForm).toBe(false);
  });

  it('sanitises names, de-duplicates them and leaves existing fields alone', async () => {
    const bytes = await sampleBytes();
    const first = await addFormFields(bytes, [{ ...TEXT, name: '   ' }]);
    const reopened = await readFormFields(first.bytes);
    expect(reopened.fields[0]?.name).toBe('field_1');

    const twice = await addFormFields(first.bytes, [
      { ...TEXT, name: 'field_1' },
      { ...TEXT, name: 'field_1', rect: { ...TEXT.rect, y: 0.4 } },
    ]);
    const names = (await readFormFields(twice.bytes)).fields.map((field) => field.name);
    expect(names).toEqual(['field_1', 'field_1_2', 'field_1_3']);
    expect(twice.notes[1]).toContain('1 field already in this PDF');
  });

  it('clamps a field that was dropped off the page edge and keeps a usable size', async () => {
    const bytes = await sampleBytes();
    const output = await addFormFields(bytes, [
      { name: 'edge', kind: 'text', pageIndex: 0, rect: { x: 0.99, y: 1.4, width: 0.5, height: 0 } },
    ]);
    const field = (await readFormFields(output.bytes)).fields.find((entry) => entry.name === 'edge');
    expect(field).toBeTruthy();
    expect(field!.rect!.x).toBeLessThanOrEqual(1);
    // Float round-trip through PDF points is allowed a hair; the field must not hang off the page.
    expect(field!.rect!.y + field!.rect!.height).toBeLessThanOrEqual(1.001);
    expect(field!.rect!.width).toBeGreaterThan(0);
    expect(field!.rect!.height).toBeGreaterThan(0);
  });

  it('skips a dropdown with no choices instead of writing an empty one', async () => {
    const bytes = await sampleBytes();
    const output = await addFormFields(bytes, [
      { name: 'empty', kind: 'dropdown', pageIndex: 0, rect: { x: 0.1, y: 0.1, width: 0.3, height: 0.05 }, options: [] },
      TEXT,
    ]);
    expect(output.metrics?.skipped).toBe(1);
    expect((await readFormFields(output.bytes)).fields.map((field) => field.name)).toEqual(['customer_name']);
  });

  it('refuses an empty build and an impossible page', async () => {
    const bytes = await sampleBytes();
    await expect(addFormFields(bytes, [])).rejects.toBeInstanceOf(PdfToolError);
    const output = await addFormFields(bytes, [{ ...TEXT, pageIndex: 99 }]);
    // A far-off page index lands on the last page rather than throwing at the user.
    const fields = (await readFormFields(output.bytes)).fields;
    expect(fields).toHaveLength(1);
    expect(fields[0]?.pageIndex).toBe(output.pageCount - 1);
  });
});
