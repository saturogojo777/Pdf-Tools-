/**
 * Geometry for drag-selecting text in the reader.
 *
 * pdf.js hands back one item per run of glyphs with its own text matrix. Turning those into
 * screen boxes is the whole job here, and it is kept pure so the maths can be tested without a
 * browser: a wrong transform silently selects the wrong line, which is worse than a crash.
 *
 * Everything returned is normalised 0..1 with the origin at the page's top-left, matching the
 * reader's pointer events and the annotation engine.
 */

export interface TextItemLike {
  str: string;
  transform?: number[];
  width?: number;
  height?: number;
}

export interface ViewportLike {
  width: number;
  height: number;
  /** pdf.js viewport matrix `[a, b, c, d, e, f]`. */
  transform: number[];
}

export interface TextBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalisedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextSelection {
  /** Indexes of the selected boxes, in reading order. */
  indexes: number[];
  quote: string;
  rect: NormalisedRect;
}

/** 2D affine multiply in pdf.js order: [a, b, c, d, e, f]. */
function multiply(m1: number[], m2: number[]): number[] {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    (a1 ?? 1) * (a2 ?? 1) + (c1 ?? 0) * (b2 ?? 0),
    (b1 ?? 0) * (a2 ?? 1) + (d1 ?? 1) * (b2 ?? 0),
    (a1 ?? 1) * (c2 ?? 0) + (c1 ?? 0) * (d2 ?? 1),
    (b1 ?? 0) * (c2 ?? 0) + (d1 ?? 1) * (d2 ?? 1),
    (a1 ?? 1) * (e2 ?? 0) + (c1 ?? 0) * (f2 ?? 0) + (e1 ?? 0),
    (b1 ?? 0) * (e2 ?? 0) + (d1 ?? 1) * (f2 ?? 0) + (f1 ?? 0),
  ];
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Font ascent guess: glyph boxes only need to overlap the line the reader taps, and 0.82 of the
 * font size sits where the ink actually is for the standard PDF fonts.
 */
const ASCENT_RATIO = 0.82;

export function toTextBoxes(items: TextItemLike[], viewport: ViewportLike): TextBox[] {
  const pageWidth = viewport.width;
  const pageHeight = viewport.height;
  if (!(pageWidth > 0) || !(pageHeight > 0)) return [];

  const scale = Math.hypot(viewport.transform[0] ?? 1, viewport.transform[1] ?? 0) || 1;
  const boxes: TextBox[] = [];

  for (const item of items) {
    const text = item.str ?? '';
    if (text.trim().length === 0) continue;
    const transform = item.transform;
    if (!Array.isArray(transform) || transform.length < 6) continue;

    const device = multiply(viewport.transform, transform);
    const fontPx = Math.hypot(device[2] ?? 0, device[3] ?? 0);
    const widthPx = Math.max(1, (item.width ?? 0) * scale);
    const heightPx = Math.max(fontPx, 1);
    const left = device[4] ?? 0;
    // pdf.js viewport space already has y pointing down, so the baseline sits at device[5].
    const baseline = device[5] ?? 0;
    const top = baseline - heightPx * ASCENT_RATIO;

    const x = clamp01(left / pageWidth);
    const y = clamp01(top / pageHeight);
    const width = Math.max(0.0005, Math.min(1 - x, widthPx / pageWidth));
    const height = Math.max(0.0005, Math.min(1 - y, heightPx / pageHeight));
    boxes.push({ text, x, y, width, height });
  }

  return boxes;
}

/** Smallest rect covering every given box. */
export function unionRect(boxes: TextBox[]): NormalisedRect {
  if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const box of boxes) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  return {
    x: clamp01(minX),
    y: clamp01(minY),
    width: clamp01(maxX - minX),
    height: clamp01(maxY - minY),
  };
}

/** Reading-order slice between two anchors, inclusive. */
export function selectBetween(boxes: TextBox[], anchor: number, focus: number): TextSelection | null {
  if (boxes.length === 0) return null;
  const from = Math.max(0, Math.min(boxes.length - 1, Math.min(anchor, focus)));
  const to = Math.max(0, Math.min(boxes.length - 1, Math.max(anchor, focus)));
  const indexes: number[] = [];
  const selected: TextBox[] = [];
  for (let index = from; index <= to; index += 1) {
    const box = boxes[index];
    if (!box) continue;
    indexes.push(index);
    selected.push(box);
  }
  if (selected.length === 0) return null;
  return {
    indexes,
    quote: selected.map((box) => box.text).join(' ').replace(/\s+/g, ' ').trim(),
    rect: unionRect(selected),
  };
}

/**
 * Nearest box to a normalised point. Ties fall back to the earlier box, which keeps a tap on the
 * empty right margin selecting the end of the line above instead of nothing at all.
 */
export function boxAt(boxes: TextBox[], point: { x: number; y: number }): number | null {
  if (boxes.length === 0) return null;
  let bestIndex: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < boxes.length; index += 1) {
    const box = boxes[index];
    if (!box) continue;
    const dx = point.x < box.x ? box.x - point.x : point.x > box.x + box.width ? point.x - (box.x + box.width) : 0;
    const dy = point.y < box.y ? box.y - point.y : point.y > box.y + box.height ? point.y - (box.y + box.height) : 0;
    // Inside the box wins outright; otherwise vertical distance matters more than horizontal.
    const distance = dy * 4 + dx;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  return bestIndex;
}
