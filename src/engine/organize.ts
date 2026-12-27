import { degrees, PDFDocument } from '@cantoo/pdf-lib';
import { loadPdf, requirePages, savePdf } from './pdfdoc';
import { PdfToolError } from './errors';
import type { ByteArray, ProgressReport, ToolOutput } from './types';

export type RotationDelta = 0 | 90 | 180 | 270;

export interface OrganizePlan {
  /** Source page indices in output order. Deleted pages are simply omitted. */
  order: number[];
  /** Extra clockwise rotation per source page index. */
  rotations: Record<number, RotationDelta>;
}

export const identityRotation = (): RotationDelta => 0;

export function isValidPlan(plan: OrganizePlan, pageCount: number): boolean {
  if (plan.order.length === 0) return false;
  const seen = new Set<number>();
  for (const index of plan.order) {
    if (!Number.isInteger(index) || index < 0 || index >= pageCount || seen.has(index)) return false;
    seen.add(index);
  }
  return true;
}

/**
 * Applies an order + per-page rotation plan. Pages are re-created in the new order
 * so downstream viewers see a genuinely reordered document (not just a bookmark layer).
 */
export async function organizePdf(
  bytes: ByteArray,
  plan: OrganizePlan,
  options: { password?: string; onProgress?: ProgressReport; fileName?: string } = {},
): Promise<ToolOutput> {
  const source = await loadPdf(bytes, { password: options.password });
  requirePages(source);

  if (!isValidPlan(plan, source.getPageCount())) {
    throw new PdfToolError('EMPTY_SELECTION', 'The page plan is empty or invalid');
  }

  const out = await PDFDocument.create();
  out.setProducer('PageForge (offline)');
  out.setCreator('PageForge');

  for (let position = 0; position < plan.order.length; position += 1) {
    const sourceIndex = plan.order[position];
    if (sourceIndex === undefined) continue;
    const [copied] = await out.copyPages(source, [sourceIndex]);
    if (!copied) continue;
    const delta = plan.rotations[sourceIndex] ?? 0;
    const base = copied.getRotation().angle;
    copied.setRotation(degrees(((base + delta) % 360 + 360) % 360));
    out.addPage(copied);
    options.onProgress?.((position + 1) / (plan.order.length + 1), 'Rebuilding document');
  }

  const output = await savePdf(out);
  options.onProgress?.(1, 'Saved');

  const removed = source.getPageCount() - plan.order.length;
  const rotated = Object.values(plan.rotations).filter((angle) => angle !== 0).length;
  const notes: string[] = [`${plan.order.length} pages in new order`];
  if (removed > 0) notes.push(`${removed} page${removed === 1 ? '' : 's'} removed`);
  if (rotated > 0) notes.push(`${rotated} page${rotated === 1 ? '' : 's'} rotated`);

  return {
    bytes: output,
    fileName: options.fileName ?? 'pageforge-organized.pdf',
    mimeType: 'application/pdf',
    size: output.byteLength,
    pageCount: plan.order.length,
    notes,
    metrics: {
      pagesOut: plan.order.length,
      pagesRemoved: removed,
      pagesRotated: rotated,
    },
  };
}
