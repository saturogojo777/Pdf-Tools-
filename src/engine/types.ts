/** Shared engine types. Everything in `src/engine` is framework-free and runs in a browser or Node. */

export type ByteArray = Uint8Array;

/** Reports real, engine-driven progress (0..1). Never a timer. */
export type ProgressReport = (fraction: number, label?: string) => void;

export interface ToolOutput {
  bytes: ByteArray;
  fileName: string;
  mimeType: string;
  size: number;
  pageCount: number;
  /** Human-readable facts worth surfacing in the result sheet. */
  notes: string[];
  /** Machine-readable extras (before/after sizes, saved bytes, rotation angles...). */
  metrics: Record<string, number | string | boolean>;
}

export interface BinaryFile {
  name: string;
  bytes: ByteArray;
  mimeType: string;
}

export interface PageInfo {
  index: number;
  width: number;
  height: number;
  rotation: number;
}

export interface PdfSummary {
  pageCount: number;
  encrypted: boolean;
  title?: string;
  author?: string;
}

/** One rendered page, ready to embed or zip. */
export interface RasterPage {
  data: ByteArray;
  mimeType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
}

export interface RasterOptions {
  /** Render scale relative to PDF points (1 = 72dpi). */
  scale: number;
  format: 'png' | 'jpeg';
  quality?: number;
  background?: string;
  /** Desaturates the rendered page — handy for proofreading and cheap printers. */
  grayscale?: boolean;
}

/**
 * Canvas rendering is the only environment-dependent step in the pipeline.
 * Injecting it keeps compression and image export testable in Node, where no
 * canvas implementation exists, while the app uses the real pdf.js rasterizer.
 */
export type PageRasterizer = (
  bytes: ByteArray,
  pageIndex: number,
  options: RasterOptions,
) => Promise<RasterPage>;

export interface ImageFile {
  name: string;
  bytes: ByteArray;
  mimeType: string;
  width?: number;
  height?: number;
}
