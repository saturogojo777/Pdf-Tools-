// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { clearOcrTrace, formatOcrTrace, readOcrTrace, traceOcr } from '@/engine/ocrTrace';

/**
 * The OCR trace exists for one scenario: tesseract wedges inside a WASM call, the WebView stops
 * answering, and the only place the stages survived is localStorage. It must therefore never throw
 * and must stay small.
 */
describe('ocrTrace', () => {
  beforeEach(() => {
    localStorage.clear();
    clearOcrTrace();
  });

  it('records stages in order with their offsets', () => {
    traceOcr('render start', 'page 1 200 dpi');
    traceOcr('engine call', '3.9 MPix');

    const entries = readOcrTrace();
    expect(entries.map((entry) => entry.stage)).toEqual(['render start', 'engine call']);
    expect(formatOcrTrace(entries)).toMatch(/^\+0\.0s render start page 1 200 dpi · \+\d+\.\ds engine call 3\.9 MPix$/);
  });

  it('keeps only the last sixty stages, enough for two device runs', () => {
    for (let index = 0; index < 90; index += 1) traceOcr(`stage ${index}`);
    const entries = readOcrTrace();
    expect(entries).toHaveLength(60);
    expect(entries[entries.length - 1]!.stage).toBe('stage 89');
  });

  it('survives storage that refuses to work', () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('quota');
    };
    expect(() => traceOcr('engine call')).not.toThrow();
    expect(formatOcrTrace([])).toBe('no trace');
    Storage.prototype.setItem = original;
  });

  it('reports an unreadable trace as empty instead of throwing', () => {
    localStorage.setItem('pf.ocr.trace', 'not json');
    expect(readOcrTrace()).toEqual([]);
  });
});
