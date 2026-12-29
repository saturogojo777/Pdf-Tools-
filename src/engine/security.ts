import { PDFDocument } from '@cantoo/pdf-lib';
import { hasEncryptDictionary, loadPdf, requirePages, savePdf, summarisePdf } from './pdfdoc';
import { PdfToolError } from './errors';
import type { ByteArray, ProgressReport, ToolOutput } from './types';

export interface ProtectPermissions {
  printing: boolean;
  copying: boolean;
  modifying: boolean;
  annotating: boolean;
}

export const DEFAULT_PERMISSIONS: ProtectPermissions = {
  printing: true,
  copying: false,
  modifying: false,
  annotating: true,
};

export interface ProtectOptions {
  userPassword: string;
  ownerPassword?: string;
  permissions?: ProtectPermissions;
  onProgress?: ProgressReport;
  fileName?: string;
}

/** Detects the /Encrypt dictionary without needing the password. */
export async function detectEncryption(bytes: ByteArray): Promise<boolean> {
  if (!hasEncryptDictionary(bytes)) {
    // Some producers compress their trailer; fall back to a tolerant parse.
    try {
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
      return doc.isEncrypted;
    } catch {
      return false;
    }
  }
  return true;
}

/** True when the password opens the document; false for a wrong password. */
export async function verifyPassword(bytes: ByteArray, password: string): Promise<boolean> {
  try {
    await loadPdf(bytes, { password });
    return true;
  } catch (error) {
    if (error instanceof PdfToolError && error.code === 'WRONG_PASSWORD') return false;
    throw error;
  }
}

/**
 * Applies real AES-256 encryption (ISO 32000-2 revision 6) with a user password and
 * an optional owner password. Permissions are enforced by compliant viewers.
 */
export async function protectPdf(bytes: ByteArray, options: ProtectOptions): Promise<ToolOutput> {
  if (!options.userPassword || options.userPassword.trim().length === 0) {
    throw new PdfToolError('PASSWORD_MISMATCH', 'A user password is required');
  }
  if (options.userPassword.length > 127) {
    throw new PdfToolError('PASSWORD_MISMATCH', 'Passwords are limited to 127 characters');
  }
  if (await detectEncryption(bytes)) {
    throw new PdfToolError('PASSWORD_REQUIRED', 'This PDF is already encrypted. Unlock it first.');
  }

  options.onProgress?.(0.15, 'Opening document');
  const doc = await loadPdf(bytes);
  requirePages(doc);
  options.onProgress?.(0.45, 'Encrypting with AES-256');

  const permissions = options.permissions ?? DEFAULT_PERMISSIONS;
  doc.encrypt({
    userPassword: options.userPassword,
    ownerPassword: options.ownerPassword && options.ownerPassword.length > 0 ? options.ownerPassword : options.userPassword,
    algorithm: 'AES-256',
    permissions: {
      printing: permissions.printing ? 'highResolution' : false,
      copying: permissions.copying,
      modifying: permissions.modifying,
      annotating: permissions.annotating,
      fillingForms: permissions.annotating,
      documentAssembly: permissions.modifying,
      contentAccessibility: true,
    },
  });

  const output = await savePdf(doc);
  options.onProgress?.(1, 'Protected');

  return {
    bytes: output,
    fileName: options.fileName ?? 'pageforge-protected.pdf',
    mimeType: 'application/pdf',
    size: output.byteLength,
    pageCount: doc.getPageCount(),
    notes: [
      'AES-256 password protection (no cloud involved)',
      `Opening requires the password · ${permissions.printing ? 'printing allowed' : 'printing blocked'}`,
    ],
    metrics: {
      algorithm: 'AES-256',
      encrypted: true,
      printing: permissions.printing,
      copying: permissions.copying,
      modifying: permissions.modifying,
    },
  };
}

export interface UnlockOptions {
  password: string;
  onProgress?: ProgressReport;
  fileName?: string;
}

/** Page count that never throws — used by the "already unlocked" fast path. */
async function pageCountOf(bytes: ByteArray): Promise<number> {
  try {
    return (await summarisePdf(bytes)).pageCount;
  } catch {
    return 0;
  }
}

/**
 * Removes encryption by rebuilding the document from decrypted pages. The page
 * content, sizes and rotations survive; interactive form fields do not (documented
 * in the UI), because they cannot be copied across without their encryption context.
 */
export async function unlockPdf(bytes: ByteArray, options: UnlockOptions): Promise<ToolOutput> {
  const encrypted = await detectEncryption(bytes);
  if (!encrypted) {
    // Not an error: asking to unlock an open document is a no-op, so hand back the
    // untouched bytes and say so instead of failing the run.
    options.onProgress?.(1, 'Already unlocked');
    return {
      bytes,
      fileName: options.fileName ?? 'pageforge-unlocked.pdf',
      mimeType: 'application/pdf',
      size: bytes.byteLength,
      pageCount: await pageCountOf(bytes),
      notes: ['This PDF was already unlocked', 'Original file returned byte-identical'],
      metrics: { alreadyUnlocked: true, encrypted: false },
    };
  }

  options.onProgress?.(0.1, 'Checking password');
  const source = await loadPdf(bytes, { password: options.password });
  requirePages(source);

  const out = await PDFDocument.create();
  out.setProducer('PageForge (offline)');
  out.setCreator('PageForge');
  const title = readMeta(() => source.getTitle());
  if (title) out.setTitle(title);
  const author = readMeta(() => source.getAuthor());
  if (author) out.setAuthor(author);
  const subject = readMeta(() => source.getSubject());
  if (subject) out.setSubject(subject);
  const keywords = readMeta(() => source.getKeywords());
  if (keywords) out.setKeywords(keywords.split(/\s+/));

  const pageCount = source.getPageCount();
  const copied = await out.copyPages(source, source.getPageIndices());
  copied.forEach((page, index) => {
    out.addPage(page);
    options.onProgress?.(0.2 + ((index + 1) / pageCount) * 0.7, `Decrypting page ${index + 1} of ${pageCount}`);
  });

  const output = await savePdf(out);
  options.onProgress?.(1, 'Unlocked');

  return {
    bytes: output,
    fileName: options.fileName ?? 'pageforge-unlocked.pdf',
    mimeType: 'application/pdf',
    size: output.byteLength,
    pageCount,
    notes: [`Password removed · ${pageCount} pages`, 'Form fields are flattened during decryption'],
    metrics: { encrypted: false, pageCount },
  };
}

function readMeta(read: () => string | undefined): string | undefined {
  try {
    const value = read();
    return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
  } catch {
    // Encrypted Info dictionaries often cannot be decrypted by the library; metadata
    // preservation is best-effort and never blocks the unlock itself.
    return undefined;
  }
}
