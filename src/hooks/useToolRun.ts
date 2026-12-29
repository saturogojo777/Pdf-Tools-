import { useCallback, useRef, useState } from 'react';
import { describeError, type PdfErrorCode } from '@/engine/errors';
import { hapticError, hapticSuccess } from '@/lib/haptics';
import type { ProgressReport } from '@/engine/types';

export type ToolStatus = 'idle' | 'running' | 'success' | 'error';

export interface ToolErrorState {
  code: PdfErrorCode;
  title: string;
  message: string;
}

/**
 * Runs a real engine task and exposes its genuine progress, result and error state.
 * Progress comes only from the engine's own callbacks.
 */
export function useToolRun<T>() {
  const [status, setStatus] = useState<ToolStatus>('idle');
  const [progress, setProgress] = useState(0);
  const [label, setLabel] = useState('');
  const [result, setResult] = useState<T | null>(null);
  const [error, setError] = useState<ToolErrorState | null>(null);
  const running = useRef(false);
  const startedAt = useRef(0);

  const run = useCallback(async (task: (report: ProgressReport) => Promise<T>): Promise<T | null> => {
    if (running.current) return null;
    running.current = true;
    startedAt.current = performance.now();
    setStatus('running');
    setProgress(0);
    setLabel('');
    setError(null);
    setResult(null);

    const report: ProgressReport = (fraction, nextLabel) => {
      setProgress(Math.min(1, Math.max(0, fraction)));
      if (nextLabel) setLabel(nextLabel);
    };

    try {
      const output = await task(report);
      setResult(output);
      setProgress(1);
      setStatus('success');
      hapticSuccess();
      return output;
    } catch (caught) {
      const described = describeError(caught);
      setError({ code: described.code, title: described.title, message: described.message });
      setStatus('error');
      hapticError();
      return null;
    } finally {
      running.current = false;
    }
  }, []);

  const reset = useCallback(() => {
    if (running.current) return;
    setStatus('idle');
    setProgress(0);
    setLabel('');
    setResult(null);
    setError(null);
  }, []);

  return { status, progress, label, result, error, run, reset, elapsedMs: () => performance.now() - startedAt.current };
}
