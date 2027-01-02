import {
  PDFArray,
  PDFButton,
  PDFCheckBox,
  PDFDict,
  PDFDropdown,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFSignature,
  PDFString,
  PDFTextField,
} from '@cantoo/pdf-lib';
import { loadPdf, requirePages, savePdf } from './pdfdoc';
import { PdfToolError } from './errors';
import type { ByteArray, ProgressReport, ToolOutput } from './types';

/**
 * AcroForm filling — Phase 5, fill-only.
 *
 * Reading and writing both go through pdf-lib's form API, which means the saved file keeps real
 * field values (editable later in Adobe/Xodo) instead of a picture of text. `flatten` regenerates
 * the appearances first, then bakes them in, so what the user sees is what prints.
 */

export type FormFieldKind = 'text' | 'checkbox' | 'radio' | 'dropdown' | 'optionlist' | 'button' | 'signature' | 'unknown';

export interface FormFieldInfo {
  name: string;
  kind: FormFieldKind;
  /** Current value: text for text/dropdown, '' or option label for choice fields. */
  value: string;
  /** True for a checked checkbox / selected radio. */
  checked: boolean;
  options: string[];
  required: boolean;
  readOnly: boolean;
  pageIndex: number | null;
  /** Normalised page rectangle (0..1, origin top-left) for the inline preview. */
  rect: { x: number; y: number; width: number; height: number } | null;
  maxLength: number | null;
}

export interface FormReadResult {
  fields: FormFieldInfo[];
  /** True when the document actually carries interactive fields. */
  hasForm: boolean;
}

/** Fills one field. `value` is text for text/choice fields and a boolean for checkboxes. */
export type FormValues = Record<string, string | boolean>;

export interface FillFormOptions {
  flatten?: boolean;
  password?: string;
  onProgress?: ProgressReport;
  fileName?: string;
  fontName?: string;
}

/** PDF field flags: bit 1 (value 1) = read only, bit 2 (value 2) = required. */
function flagsOf(acro: { getFlags: () => number }): { readOnly: boolean; required: boolean } {
  const flags = acro.getFlags();
  return { readOnly: (flags & 1) !== 0, required: (flags & 2) !== 0 };
}

function classify(field: unknown): FormFieldKind {
  if (field instanceof PDFCheckBox) return 'checkbox';
  if (field instanceof PDFRadioGroup) return 'radio';
  if (field instanceof PDFDropdown) return 'dropdown';
  if (field instanceof PDFOptionList) return 'optionlist';
  if (field instanceof PDFSignature) return 'signature';
  if (field instanceof PDFButton) return 'button';
  if (field instanceof PDFTextField) return 'text';
  return 'unknown';
}

/** Normalises a PDF rect on a page into 0..1 page space with a top-left origin. */
function normaliseRect(
  rect: { x: number; y: number; width: number; height: number },
  pageWidth: number,
  pageHeight: number,
): { x: number; y: number; width: number; height: number } {
  const width = rect.width / pageWidth;
  const height = rect.height / pageHeight;
  return {
    x: Math.max(0, Math.min(1, rect.x / pageWidth)),
    y: Math.max(0, Math.min(1, 1 - (rect.y + rect.height) / pageHeight)),
    width: Math.max(0, Math.min(1, width)),
    height: Math.max(0, Math.min(1, height)),
  };
}

/** Enumerates real AcroForm fields with their page position. Never guesses: no form → empty list. */
export async function readFormFields(bytes: ByteArray, password?: string): Promise<FormReadResult> {
  const doc = await loadPdf(bytes, { password });
  requirePages(doc);

  let form;
  try {
    form = doc.getForm();
  } catch {
    return { fields: [], hasForm: false };
  }
  const fields = form.getFields();
  if (fields.length === 0) return { fields: [], hasForm: false };

  const pages = doc.getPages();
  const pageIndexByRef = new Map<string, number>();
  pages.forEach((page, index) => pageIndexByRef.set(page.ref.toString(), index));

  const result: FormFieldInfo[] = [];
  for (const field of fields) {
    const acro = field.acroField;
    const kind = classify(field);
    let pageIndex: number | null = null;
    let rect: FormFieldInfo['rect'] = null;

    const widgets = acro.getWidgets();
    const widget = widgets[0];
    if (widget) {
      const pageRef = widget.P();
      if (pageRef) pageIndex = pageIndexByRef.get(pageRef.toString()) ?? null;
      if (pageIndex !== null) {
        const page = pages[pageIndex];
        if (page) {
          const size = page.getSize();
          const widgetRect = widget.getRectangle();
          rect = normaliseRect(widgetRect, size.width, size.height);
        }
      }
    }

    let value = '';
    let checked = false;
    const options: string[] = [];
    let maxLength: number | null = null;

    switch (kind) {
      case 'text': {
        const textField = field as unknown as { getText: () => string | undefined; getMaxLength: () => number | undefined };
        value = textField.getText() ?? '';
        const max = textField.getMaxLength();
        maxLength = typeof max === 'number' ? max : null;
        break;
      }
      case 'checkbox': {
        const checkbox = field as unknown as { isChecked: () => boolean };
        checked = checkbox.isChecked();
        break;
      }
      case 'radio': {
        const radio = field as unknown as { getSelected: () => string | undefined };
        value = radio.getSelected() ?? '';
        break;
      }
      case 'dropdown':
      case 'optionlist': {
        const choice = field as unknown as { getOptions: () => string[]; getSelected: () => string[] };
        options.push(...choice.getOptions());
        const selected = choice.getSelected();
        value = Array.isArray(selected) ? (selected[0] ?? '') : '';
        break;
      }
      default:
        break;
    }

    result.push({
      name: field.getName(),
      kind,
      value,
      checked,
      options,
      ...(() => {
        const flags = flagsOf(acro);
        return { required: flags.required, readOnly: flags.readOnly };
      })(),
      pageIndex,
      rect,
      maxLength,
    });
  }

  return { fields: result, hasForm: result.length > 0 };
}

const FONT_NAME = 'Helvetica';

/** Applies values to the real fields, regenerates their appearances and optionally flattens. */
export async function fillForm(
  bytes: ByteArray,
  values: FormValues,
  options: FillFormOptions = {},
): Promise<ToolOutput> {
  const doc = await loadPdf(bytes, { password: options.password });
  requirePages(doc);

  let form;
  try {
    form = doc.getForm();
  } catch {
    throw new PdfToolError('NO_FORM_FIELDS');
  }
  const fields = form.getFields();
  if (fields.length === 0) throw new PdfToolError('NO_FORM_FIELDS');

  const names = new Set(fields.map((field) => field.getName()));
  const unknown = Object.keys(values).filter((name) => !names.has(name));
  if (unknown.length === Object.keys(values).length && Object.keys(values).length > 0) {
    throw new PdfToolError('INVALID_RANGE', 'None of those field names exist in this PDF');
  }

  let applied = 0;
  let skipped = 0;
  const total = fields.length;
  let done = 0;

  for (const field of fields) {
    done += 1;
    options.onProgress?.(0.05 + (done / Math.max(1, total)) * 0.7, `Filling ${field.getName()}`);
    const name = field.getName();
    if (!(name in values)) continue;
    const entry = values[name];
    if (entry === undefined) continue;
    const kind = classify(field);

    try {
      if (flagsOf(field.acroField).readOnly) {
        skipped += 1;
        continue;
      }
      switch (kind) {
        case 'text': {
          const text = typeof entry === 'boolean' ? '' : entry ?? '';
          (field as unknown as { setText: (value: string) => void }).setText(text);
          applied += 1;
          break;
        }
        case 'checkbox': {
          const check = field as unknown as { check: () => void; uncheck: () => void };
          if (entry === true || entry === 'true') check.check();
          else check.uncheck();
          applied += 1;
          break;
        }
        case 'radio': {
          const radio = field as unknown as { select: (value: string) => void };
          if (typeof entry === 'string' && entry.length > 0) {
            radio.select(entry);
            applied += 1;
          } else skipped += 1;
          break;
        }
        case 'dropdown':
        case 'optionlist': {
          const choice = field as unknown as { select: (value: string) => void; getOptions: () => string[] };
          const option = typeof entry === 'boolean' ? '' : entry ?? '';
          if (choice.getOptions().includes(option)) {
            choice.select(option);
            applied += 1;
          } else skipped += 1;
          break;
        }
        default:
          skipped += 1;
          break;
      }
    } catch {
      skipped += 1;
    }
  }

  if (applied === 0) {
    throw new PdfToolError('EMPTY_SELECTION', 'Nothing was filled — those fields are read-only or need a different value');
  }

  options.onProgress?.(0.85, 'Refreshing field appearances');
  try {
    form.updateFieldAppearances();
  } catch {
    /* older files can fail here; the values are still written */
  }

  if (options.flatten) {
    options.onProgress?.(0.92, 'Flattening the form');
    form.flatten();
  }

  options.onProgress?.(0.96, 'Saving the filled copy');
  const out = await savePdf(doc);
  const base = (options.fileName ?? 'pageforge-form.pdf').replace(/\.pdf$/i, '');

  return {
    bytes: out,
    fileName: `${base}${options.flatten ? '-filled-flat' : '-filled'}.pdf`,
    mimeType: 'application/pdf',
    size: out.byteLength,
    pageCount: doc.getPageCount(),
    notes: [
      `${applied} field${applied === 1 ? '' : 's'} filled${skipped > 0 ? `, ${skipped} skipped` : ''}`,
      options.flatten
        ? 'Flattened — the answers are part of the page and cannot be edited'
        : 'Saved as real form values — still editable in Adobe, Xodo and Preview',
    ],
    metrics: {
      filled: applied,
      skipped,
      flatten: Boolean(options.flatten),
      beforeSize: bytes.byteLength,
      afterSize: out.byteLength,
      font: FONT_NAME,
    },
  };
}

/** Removes every form field without filling anything (useful before sharing a form). */
export async function flattenForm(bytes: ByteArray, options: { password?: string; fileName?: string } = {}): Promise<ToolOutput> {
  const doc = await loadPdf(bytes, { password: options.password });
  let form;
  try {
    form = doc.getForm();
  } catch {
    throw new PdfToolError('NO_FORM_FIELDS');
  }
  if (form.getFields().length === 0) throw new PdfToolError('NO_FORM_FIELDS');
  try {
    form.updateFieldAppearances();
  } catch {
    /* best effort */
  }
  form.flatten();
  const out = await savePdf(doc);
  const base = (options.fileName ?? 'pageforge-form.pdf').replace(/\.pdf$/i, '');
  return {
    bytes: out,
    fileName: `${base}-flat.pdf`,
    mimeType: 'application/pdf',
    size: out.byteLength,
    pageCount: doc.getPageCount(),
    notes: ['Form flattened into the page', 'No interactive fields remain'],
    metrics: { flatten: true, beforeSize: bytes.byteLength, afterSize: out.byteLength },
  };
}

/** Kind of field the builder can place on a page. Signature fields are not offered: they need a
 * certificate, and a fake one would be worse than none. */
export type NewFieldKind = 'text' | 'checkbox' | 'dropdown';

export interface NewFieldSpec {
  /** What the field is called. Sanitised and de-duplicated before it reaches the PDF. */
  name: string;
  kind: NewFieldKind;
  pageIndex: number;
  /** Normalised page rect (0..1, top-left origin) — the same space `FormFieldInfo.rect` uses. */
  rect: { x: number; y: number; width: number; height: number };
  /** Choices for a dropdown. Ignored for every other kind. */
  options?: string[];
}

export interface AddFieldsOptions {
  password?: string;
  onProgress?: ProgressReport;
  fileName?: string;
}

/** Page boxes in PDF points, read with pdf-lib so it works without a pdf.js worker. */
export async function readPageBoxes(
  bytes: ByteArray,
  password?: string,
): Promise<{ width: number; height: number }[]> {
  const doc = await loadPdf(bytes, { password });
  requirePages(doc);
  return doc.getPages().map((page) => ({ width: page.getWidth(), height: page.getHeight() }));
}

/** Field names must be unique, printable and stable; this is what Adobe shows in its field list. */
function cleanFieldName(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return cleaned || fallback;
}

/**
 * Adds real AcroForm fields to a page: text boxes, checkboxes and dropdowns, placed where the user
 * tapped. The saved file is a normal form — Adobe, Xodo and Preview can type into it afterwards.
 */
export async function addFormFields(
  bytes: ByteArray,
  specs: NewFieldSpec[],
  options: AddFieldsOptions = {},
): Promise<ToolOutput> {
  if (specs.length === 0) {
    throw new PdfToolError('INVALID_RANGE', 'Add at least one field before building the form');
  }
  const doc = await loadPdf(bytes, { password: options.password });
  requirePages(doc);
  const pages = doc.getPages();
  const form = doc.getForm();
  const existing = form.getFields().length;
  const taken = new Set(form.getFields().map((field) => field.getName()));

  const added: NewFieldSpec[] = [];
  let skipped = 0;

  specs.forEach((spec, index) => {
    const pageIndex = Math.max(0, Math.min(pages.length - 1, Math.round(spec.pageIndex)));
    const page = pages[pageIndex]!;
    const pageWidth = page.getWidth();
    const pageHeight = page.getHeight();

    // Clamp into the page, then keep a usable minimum so a stray tap cannot create a 1 pt field.
    const minW = 24 / pageWidth;
    const minH = 12 / pageHeight;
    const width = Math.max(minW, Math.min(1 - 0.002, spec.rect.width));
    const height = Math.max(minH, Math.min(1 - 0.002, spec.rect.height));
    const x = Math.max(0, Math.min(1 - width, spec.rect.x));
    const y = Math.max(0, Math.min(1 - height, spec.rect.y));

    const rect = {
      x: x * pageWidth,
      y: pageHeight - (y + height) * pageHeight,
      width: width * pageWidth,
      height: height * pageHeight,
    };

    let name = cleanFieldName(spec.name, `field_${index + 1}`);
    let suffix = 2;
    while (taken.has(name)) {
      name = `${cleanFieldName(spec.name, `field_${index + 1}`)}_${suffix}`;
      suffix += 1;
    }

    try {
      if (spec.kind === 'checkbox') {
        const box = form.createCheckBox(name);
        box.addToPage(page, rect);
      } else if (spec.kind === 'dropdown') {
        const choices = (spec.options ?? []).map((option) => option.trim()).filter(Boolean).slice(0, 40);
        if (choices.length === 0) {
          skipped += 1;
          return;
        }
        const dropdown = form.createDropdown(name);
        dropdown.addOptions(choices);
        dropdown.addToPage(page, rect);
      } else {
        const text = form.createTextField(name);
        text.addToPage(page, rect);
      }
      taken.add(name);
      added.push({ ...spec, name, pageIndex });
    } catch {
      skipped += 1;
    }
  });

  if (added.length === 0) {
    throw new PdfToolError('EMPTY_SELECTION', 'None of those fields could be placed on the page');
  }

  options.onProgress?.(0.6, 'Drawing the fields');
  try {
    form.updateFieldAppearances();
  } catch {
    /* older files can fail here; the fields are still real */
  }

  options.onProgress?.(0.85, 'Saving the form');
  const out = await savePdf(doc);
  const base = (options.fileName ?? 'pageforge-form.pdf').replace(/\.pdf$/i, '');
  const byKind = {
    text: added.filter((field) => field.kind === 'text').length,
    checkbox: added.filter((field) => field.kind === 'checkbox').length,
    dropdown: added.filter((field) => field.kind === 'dropdown').length,
  };
  const parts = [
    byKind.text > 0 ? `${byKind.text} text box${byKind.text === 1 ? '' : 'es'}` : '',
    byKind.checkbox > 0 ? `${byKind.checkbox} checkbox${byKind.checkbox === 1 ? '' : 'es'}` : '',
    byKind.dropdown > 0 ? `${byKind.dropdown} dropdown${byKind.dropdown === 1 ? '' : 's'}` : '',
  ].filter(Boolean);

  return {
    bytes: out,
    fileName: `${base}-form.pdf`,
    mimeType: 'application/pdf',
    size: out.byteLength,
    pageCount: doc.getPageCount(),
    notes: [
      `${parts.join(', ')} added${skipped > 0 ? `, ${skipped} skipped` : ''}`,
      existing > 0
        ? `The ${existing} field${existing === 1 ? '' : 's'} already in this PDF are untouched — type into the new ones in Adobe, Xodo or Preview`
        : 'A real form now: Adobe, Xodo and Preview can type into these fields',
    ],
    metrics: {
      added: added.length,
      skipped,
      text: byKind.text,
      checkbox: byKind.checkbox,
      dropdown: byKind.dropdown,
      existing,
      beforeSize: bytes.byteLength,
      afterSize: out.byteLength,
    },
  };
}

/** True when the page carries at least one Widget annotation and a field name. */
export function hasWidgets(page: { node: { get: (key: PDFName) => unknown } }): boolean {
  const annots = page.node.get(PDFName.of('Annots'));
  if (!(annots instanceof PDFArray)) return false;
  return annots.asArray().some((entry) => {
    const dict = entry instanceof PDFDict ? entry : null;
    if (!dict) return false;
    const subtype = dict.get(PDFName.of('Subtype'));
    const name = dict.get(PDFName.of('T'));
    return subtype === PDFName.of('Widget') && (name instanceof PDFString || Boolean(name));
  });
}
