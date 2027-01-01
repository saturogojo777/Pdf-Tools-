// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { PDFDocument, PDFName, PDFRawStream, PDFNumber } from '@cantoo/pdf-lib';
import { App } from '@/App';
import { inspectPdf } from '@/engine/inspect';
import { condensePdf } from '@/engine/condense';
import { createSamplePdf } from '@/engine/sample';
import { clearDocuments, saveDocument } from '@/lib/fileStore';
import { useBlobImage } from '@/hooks/useBlobImage';
import { readCrashes, clearCrashes } from '@/lib/crashLog';
import { ResultSheet } from '@/components/ui/ResultSheet';

/**
 * Regressions from the 1.6.1 device round (347-page scan, 139 MB) — the three things that were
 * visible on the phone: a page that rendered as `<img alt="Page 118">`, a compress result that
 * bragged "−0 %", and a crash card that named no component.
 */

const MB = 1024 * 1024;

describe('blob page images', () => {
  it('keeps the displayed URL alive until the replacement has loaded', async () => {
    const revoked: string[] = [];
    const originalRevoke = URL.revokeObjectURL;
    URL.revokeObjectURL = (url: string) => {
      revoked.push(url);
    };

    try {
      const { result, rerender } = renderHook(
        ({ page }: { page: number }) => useBlobImage(async () => `blob:page-${page}`, [page]),
        { initialProps: { page: 1 } },
      );

      await waitFor(() => expect(result.current.src).toBe('blob:page-1'));
      expect(revoked).toEqual([]);

      rerender({ page: 2 });
      await waitFor(() => expect(result.current.src).toBe('blob:page-2'));
      // The old URL is still assigned to a live <img> until the new bitmap paints.
      expect(revoked).toEqual([]);

      act(() => result.current.onImageLoad());
      expect(revoked).toEqual(['blob:page-1']);
    } finally {
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it('drops a URL that fails to decode instead of leaving alt text on screen', async () => {
    const revoked: string[] = [];
    const originalRevoke = URL.revokeObjectURL;
    URL.revokeObjectURL = (url: string) => {
      revoked.push(url);
    };
    try {
      const { result } = renderHook(() => useBlobImage(async () => 'blob:broken', []));
      await waitFor(() => expect(result.current.src).toBe('blob:broken'));
      act(() => result.current.onImageError());
      expect(result.current.src).toBeNull();
      expect(result.current.failed).toBe(true);
      expect(revoked).toEqual(['blob:broken']);
    } finally {
      URL.revokeObjectURL = originalRevoke;
    }
  });
});

describe('reader page failure', () => {
  beforeEach(async () => {
    localStorage.clear();
    window.location.hash = '/';
    await clearDocuments();
  });

  it('shows a retry card, never a broken image, when a page cannot be rendered', async () => {
    const sample = await createSamplePdf('field-notes');
    const inspected = await inspectPdf(sample.bytes);
    const meta = await saveDocument({ name: 'Probe.pdf', bytes: sample.bytes, pageCount: inspected.pageCount, kind: 'input' });
    // Single-page reading mode is the path the device screenshots showed.
    localStorage.setItem('pageforge.reader.v2', JSON.stringify({ scroll: false, night: false }));
    window.location.hash = `/reader?id=${meta.id}`;
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('reader-screen')).toBeTruthy(), { timeout: 8000 });

    await waitFor(() => expect(screen.getByTestId('reader-page-error')).toBeTruthy(), { timeout: 10000 });
    expect(screen.getByTestId('reader-page-retry')).toBeTruthy();
    expect(screen.queryByAltText('Page 1')).toBeNull();
    expect(screen.getByTestId('reader-page-error').textContent).toContain('Page 1');
  });
});

describe('compress result honesty', () => {
  const base = {
    fileName: 'x.pdf',
    mimeType: 'application/pdf',
    pageCount: 347,
    bytes: new Uint8Array(8),
    notes: ['8 of 58 photos re-encoded'],
  };

  it('never prints "−0 %" in success green for a sub-1 % saving', async () => {
    render(
      <ResultSheet
        open
        onClose={() => {}}
        title="Compression complete"
        result={{ ...base, size: 139.4 * MB, beforeSize: 139.5 * MB } as never}
        beforeSize={139.5 * MB}
        onSave={async () => {}}
        onShare={async () => {}}
      />,
    );
    const saved = await screen.findByTestId('result-saved');
    expect(saved.textContent).toBe('No real gain');
    expect(saved.className).not.toContain('text-success');
  });

  it('reports a real saving with one decimal below ten percent', async () => {
    render(
      <ResultSheet
        open
        onClose={() => {}}
        title="Compression complete"
        result={{ ...base, size: 137 * MB, beforeSize: 139 * MB } as never}
        beforeSize={139 * MB}
        onSave={async () => {}}
        onShare={async () => {}}
      />,
    );
    const saved = await screen.findByTestId('result-saved');
    expect(saved.textContent).toBe('−1.4%');
    expect(saved.className).toContain('text-success');
  });
});

describe('keep-text compression guidance', () => {
  async function jpegOnlyDocument(count: number): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    for (let index = 0; index < count; index += 1) {
      const page = doc.addPage([300, 400]);
      const dict = doc.context.obj({
        Type: 'XObject',
        Subtype: 'Image',
        Width: PDFNumber.of(1200),
        Height: PDFNumber.of(1600),
        ColorSpace: 'DeviceRGB',
        BitsPerComponent: PDFNumber.of(8),
        Filter: 'DCTDecode',
      });
      const payload = new Uint8Array(40 * 1024).fill(index + 1);
      const ref = doc.context.register(PDFRawStream.of(dict, payload));
      page.node.set(PDFName.of('ProbeImage'), ref);
    }
    return doc.save();
  }

  it('names Rasterise when no photo could be shrunk', async () => {
    const bytes = await jpegOnlyDocument(2);
    const out = await condensePdf(bytes, { recode: async () => null });
    expect(out.stats.photos).toBe(2);
    expect(out.stats.shrunk).toBe(0);
    expect(out.notes.join(' ')).toContain('Rasterise pages');
  });
});

describe('compress mode guidance', () => {
  beforeEach(async () => {
    localStorage.clear();
    window.location.hash = '/';
    await clearDocuments();
  });

  it('offers the Rasterise switch when keep-text saves nothing', async () => {
    window.location.hash = '/tool/compress';
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('compress-sample')).toBeTruthy(), { timeout: 8000 });
    fireEvent.click(screen.getByTestId('compress-sample'));
    await waitFor(() => expect(screen.getByTestId('compress-file')).toBeTruthy(), { timeout: 8000 });
    expect(screen.getByTestId('compress-mode-keep-text').getAttribute('aria-selected')).toBe('true');
    // B9: the CMYK opt-in only exists in keep-text mode and is off unless the user asks.
    expect(screen.getByTestId('compress-cmyk')).toBeTruthy();
    expect(screen.getByTestId('compress-cmyk').getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByTestId('compress-cmyk'));
    expect(screen.getByTestId('compress-cmyk').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByTestId('compress-mode-rasterise'));
    expect(screen.queryByTestId('compress-cmyk')).toBeNull();
    fireEvent.click(screen.getByTestId('compress-mode-keep-text'));
    fireEvent.click(screen.getByTestId('compress-run'));
    await waitFor(() => expect(screen.getByTestId('result-sheet')).toBeTruthy(), { timeout: 15000 });
    expect(screen.getByTestId('result-saved').textContent).toBe('No change');
    const switchButton = screen.getByTestId('compress-try-rasterise');
    expect(switchButton).toBeTruthy();
    fireEvent.click(switchButton);
    // The sheet closes and the method selector now points at Rasterise.
    await waitFor(() => expect(screen.queryByTestId('result-sheet')).toBeNull());
  }, 40000);
});

describe('scoped crash guard', () => {
  it('keeps the rest of the reader alive when only the page view throws', async () => {
    const { InlineBoundary } = await import('@/components/ErrorBoundary');
    function Explode(): never {
      throw new Error('Minified React error #310');
    }
    render(
      <div>
        <p data-testid="reader-toolbar">page 118 of 347</p>
        <InlineBoundary label="This page" testId="reader-page-boundary">
          <Explode />
        </InlineBoundary>
      </div>,
    );
    expect(await screen.findByTestId('reader-page-boundary')).toBeTruthy();
    expect(screen.getByTestId('reader-toolbar').textContent).toContain('118');
    fireEvent.click(screen.getByTestId('reader-page-boundary-retry'));
    // Retry remounts the subtree, so the same failure is reported again rather than swallowed.
    expect(await screen.findByTestId('reader-page-boundary')).toBeTruthy();
  });
});

describe('crash reporting', () => {
  beforeEach(() => {
    clearCrashes();
  });

  it('records the component stack so the card can name what broke', async () => {
    function Explode(): never {
      throw new Error('Minified React error #310');
    }
    const { recordCrash } = await import('@/lib/crashLog');
    recordCrash({ message: 'Minified React error #310', componentStack: 'at ReaderPageArea' });
    const [latest] = readCrashes();
    expect(latest?.message).toContain('#310');
    expect(latest?.componentStack).toContain('ReaderPageArea');
    void Explode;
  });
});

describe('navigation without AnimatePresence wait mode', () => {
  beforeEach(async () => {
    localStorage.clear();
    window.location.hash = '/';
    await clearDocuments();
  });

  it('renders the newest screen after rapid route switches', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('screen-home')).toBeTruthy(), { timeout: 8000 });
    for (const route of ['/tools', '/files', '/settings', '/tools', '/']) {
      act(() => {
        window.location.hash = route;
        fireEvent(window, new HashChangeEvent('hashchange'));
      });
    }
    await waitFor(() => expect(screen.getByTestId('screen-home')).toBeTruthy());
    expect(screen.queryByTestId('error-boundary')).toBeNull();
  });
});
