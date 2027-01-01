/**
 * One error vocabulary for the whole app. The UI never shows a raw exception:
 * every failure maps to a code, a headline and an actionable hint.
 */

export type PdfErrorCode =
  | 'EMPTY_FILE'
  | 'NOT_A_PDF'
  | 'CORRUPTED'
  | 'PASSWORD_REQUIRED'
  | 'WRONG_PASSWORD'
  | 'PASSWORD_MISMATCH'
  | 'TOO_LARGE'
  | 'NO_PAGES'
  | 'EMPTY_SELECTION'
  | 'INVALID_RANGE'
  | 'INVALID_IMAGE'
  | 'NO_IMAGES'
  | 'NO_TEXT'
  | 'UNSUPPORTED_IMAGE'
  | 'ALREADY_UNENCRYPTED'
  | 'NOT_ENCRYPTED'
  | 'STORAGE_FULL'
  | 'NO_FORM_FIELDS'
  | 'NO_OCR_TEXT'
  | 'OCR_CANCELLED'
  | 'OCR_FAILED'
  | 'OCR_UNAVAILABLE'
  | 'INTERNAL';

interface ErrorCopy {
  title: string;
  message: string;
}

const COPY: Record<PdfErrorCode, ErrorCopy> = {
  EMPTY_FILE: {
    title: 'That file is empty',
    message: 'The file contains no data. Re-export it from the source app and try again.',
  },
  NOT_A_PDF: {
    title: 'Not a PDF',
    message: 'PageForge reads PDF files only. Pick a file that ends in .pdf.',
  },
  CORRUPTED: {
    title: 'This PDF is damaged',
    message: 'The file structure is incomplete or corrupted, so it cannot be processed safely.',
  },
  PASSWORD_REQUIRED: {
    title: 'Password required',
    message: 'This PDF is encrypted. Open Protect / Unlock and enter its password first.',
  },
  WRONG_PASSWORD: {
    title: "That password didn't work",
    message: 'Check the password and capitalisation, then try again. Nothing was changed.',
  },
  PASSWORD_MISMATCH: {
    title: 'Passwords do not match',
    message: 'Type the same password in both fields.',
  },
  TOO_LARGE: {
    title: 'File is too large',
    message: 'PageForge handles files up to 200 MB on a phone. Split the PDF and try the parts.',
  },
  NO_PAGES: {
    title: 'No usable pages',
    message: 'This document has no pages to work with.',
  },
  EMPTY_SELECTION: {
    title: 'Select at least one page',
    message: 'Tap a page in the grid, or type a range such as 1-3, 5.',
  },
  INVALID_RANGE: {
    title: 'Check the page range',
    message: 'Use numbers within the document, like 1-3, 5 or 8.',
  },
  INVALID_IMAGE: {
    title: 'That image cannot be used',
    message: 'Pick a JPG, PNG or WebP image that opens normally in your gallery.',
  },
  NO_TEXT: {
    title: 'No text layer',
    message: 'Every page is a scanned image, so there are no words to copy. Export the pages as images and run them through an OCR app instead.',
  },
  NO_IMAGES: {
    title: 'No embedded photos',
    message: 'This PDF keeps its pages as text, vectors or non-JPEG images, so there is nothing to pull out. Export the pages as images instead.',
  },
  UNSUPPORTED_IMAGE: {
    title: 'Unsupported image format',
    message: 'PageForge converts JPG, PNG and WebP. Convert other formats first.',
  },
  ALREADY_UNENCRYPTED: {
    title: 'Nothing to unlock',
    message: 'This PDF is not password protected — it can be opened anywhere already.',
  },
  NOT_ENCRYPTED: {
    title: 'No protection found',
    message: 'This file is not encrypted, so there is no password to remove.',
  },
  NO_FORM_FIELDS: {
    title: 'No fillable fields',
    message:
      'This PDF was not built as a form, so there is nothing to type into. Use Sign & Annotate to place text, or ask for a fillable version of the document.',
  },
  NO_OCR_TEXT: {
    title: 'No readable text found',
    message:
      'The offline text engine could not read a single word on the pages you chose. A sharper, straighter scan works best — and check that the right language is switched on.',
  },
  OCR_CANCELLED: {
    title: 'OCR stopped',
    message: 'You stopped the run. No file was created and your original scan is unchanged.',
  },
  OCR_FAILED: {
    title: 'The text engine stopped',
    message:
      'OCR could not finish this document on this device. Try fewer pages at a time, close other apps, and run it again.',
  },
  OCR_UNAVAILABLE: {
    title: 'Text engine unavailable',
    message:
      'The offline OCR engine could not start. Reinstalling the app restores it — your files were never uploaded or changed.',
  },
  STORAGE_FULL: {
    title: 'Phone storage is full',
    message:
      'PageForge could not save the result on this device. Delete a PDF from Files (or clear the library) and run it again — your original file was not changed.',
  },
  INTERNAL: {
    title: 'Something went wrong',
    message: 'The operation stopped before touching your original file. Please try again.',
  },
};

export class PdfToolError extends Error {
  readonly code: PdfErrorCode;

  constructor(code: PdfErrorCode, detail?: string) {
    super(detail ? `${COPY[code].title}: ${detail}` : COPY[code].title);
    this.name = 'PdfToolError';
    this.code = code;
  }

  get copy(): ErrorCopy {
    return COPY[this.code];
  }
}

export function isPdfToolError(error: unknown): error is PdfToolError {
  return error instanceof PdfToolError;
}

/** Maps any thrown value to user-facing copy + code. */
export function describeError(error: unknown): ErrorCopy & { code: PdfErrorCode } {
  if (isPdfToolError(error)) {
    return { ...error.copy, code: error.code };
  }
  const raw = error instanceof Error ? error.message : String(error);
  const name = (error as { name?: string } | null)?.name ?? '';
  if (name === 'StorageQuotaError' || /quota|storage full|no space left/i.test(`${name} ${raw}`)) {
    return { ...COPY.STORAGE_FULL, code: 'STORAGE_FULL' };
  }
  if (/en(m|c)rypted|password/i.test(raw)) {
    return { ...COPY.WRONG_PASSWORD, code: 'WRONG_PASSWORD' };
  }
  if (
    error instanceof TypeError ||
    /missing|invalid|parse|header|structure|xref|trailer|eof|traverse|Expected instance|undefined|not a function/i.test(raw)
  ) {
    return { ...COPY.CORRUPTED, code: 'CORRUPTED' };
  }
  return { ...COPY.INTERNAL, code: 'INTERNAL' };
}

export function userMessage(error: unknown): string {
  return describeError(error).message;
}
