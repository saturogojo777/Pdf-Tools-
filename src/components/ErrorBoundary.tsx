import { Component, Fragment, type ReactNode } from 'react';
import { Icon } from './ui/Icon';
import { Button } from './ui/Button';
import { crashSummary, readCrashes, recordCrash, type CrashRecord } from '@/lib/crashLog';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Used by the fallback's escape hatch; keeps the boundary free of router coupling. */
  onHome: () => void;
  testId?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
  crash: CrashRecord | null;
  showDetails: boolean;
  copied: boolean;
}

/**
 * Screen-level crash guard.
 *
 * A thrown error inside a screen used to unmount the whole tree and leave a black
 * viewport (which is what "screen goes black" looked like on device). The boundary keeps the
 * shell and the bottom navigation alive, names what failed, and offers a real retry.
 *
 * It also records the React component stack on the device. A release build can only say
 * "Minified React error #310"; that on its own does not say which component broke the hook order,
 * so the card can show the stack (and copy it) instead of leaving the user with a dead end.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, crash: null, showDetails: false, copied: false };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }): void {
    const crash = recordCrash({
      message: error?.message || error?.name || 'Unknown error',
      componentStack: info?.componentStack ?? '',
    });
    // Keep the detail in logcat/webview console for on-device debugging.
    console.error('[PageForge] screen crashed', error, info?.componentStack ?? '');
    this.setState({ crash });
  }

  private reset = () =>
    this.setState({ error: null, crash: null, showDetails: false, copied: false });

  private copyDetails = () => {
    const { crash } = this.state;
    const text = crash ? crashSummary(crash) : '';
    const fallback = () => {
      const previous = readCrashes()[0];
      return previous ? crashSummary(previous) : text;
    };
    void (async () => {
      try {
        await navigator.clipboard.writeText(text || fallback());
        this.setState({ copied: true });
      } catch {
        this.setState({ copied: false });
      }
    })();
  };

  render(): ReactNode {
    const { error, crash, showDetails, copied } = this.state;
    if (!error) return this.props.children;

    const stack = crash?.componentStack?.trim() ?? '';

    return (
      <div
        className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center"
        data-testid={this.props.testId ?? 'error-boundary'}
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-danger" aria-hidden="true">
          <Icon name="warning" size={22} />
        </span>
        <p className="mt-3 text-title text-ink">This screen stopped</p>
        <p className="mt-1 max-w-[280px] text-meta text-muted">
          PageForge caught the failure instead of closing. Your files are untouched — try the screen again, or take the
          file back from Files.
        </p>
        <p
          className="mt-2 max-w-[300px] break-words rounded-lg border border-line bg-surface px-2 py-1 text-[10.5px] text-muted"
          data-testid="error-boundary-detail"
        >
          {error.message || error.name || 'Unknown error'}
        </p>
        <div className="mt-4 w-full max-w-[260px] space-y-2">
          <Button label="Try again" icon="undo" size="md" fullWidth testId="error-boundary-retry" onClick={this.reset} />
          <Button
            label="Go to Files"
            icon="files"
            variant="secondary"
            size="md"
            fullWidth
            testId="error-boundary-home"
            onClick={() => {
              this.reset();
              this.props.onHome();
            }}
          />
        </div>

        <button
          type="button"
          onClick={() => this.setState((previous) => ({ showDetails: !previous.showDetails }))}
          aria-expanded={showDetails}
          aria-label="Show crash details"
          data-testid="error-boundary-toggle"
          className="mt-4 flex h-12 items-center justify-center gap-1 rounded-xl px-3 text-[11px] font-semibold text-muted"
        >
          {showDetails ? 'Hide crash details' : 'Show crash details'}
          <Icon name="chevron-right" size={12} className={showDetails ? 'rotate-90 transition-transform' : 'transition-transform'} />
        </button>

        {showDetails ? (
          <div className="mt-1 w-full max-w-[320px] space-y-2 text-left">
            <p className="text-[10.5px] leading-[15px] text-muted">
              This stays on the phone. Share it with the developer to name the component that broke.
            </p>
            <pre
              className="max-h-[168px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-surface px-2 py-1.5 font-mono text-[9.5px] leading-[13px] text-muted"
              data-testid="error-boundary-stack"
            >
              {stack || 'No component stack was reported for this failure.'}
            </pre>
            <Button
              label={copied ? 'Copied' : 'Copy crash details'}
              icon={copied ? 'check-circle' : 'files'}
              variant="ghost"
              size="sm"
              fullWidth
              testId="error-boundary-copy"
              onClick={this.copyDetails}
            />
          </div>
        ) : null}
      </div>
    );
  }
}


interface InlineBoundaryProps {
  children: ReactNode;
  /** What the card says failed, e.g. "This page". */
  label: string;
  testId: string;
}

interface InlineBoundaryState {
  error: Error | null;
  /** Bumped on retry so the recovered subtree mounts fresh instead of resuming broken state. */
  attempt: number;
}

/**
 * Small boundary for one part of a screen (the reader's page view).
 *
 * A hooks-order failure in the page tree used to take the whole reader — page number, rail and
 * toolbar — down to "This screen stopped". Scoped, the user keeps the document open, keeps their
 * place, and retry remounts just the broken subtree. The component stack is recorded either way.
 */
export class InlineBoundary extends Component<InlineBoundaryProps, InlineBoundaryState> {
  state: InlineBoundaryState = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: Error): Partial<InlineBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }): void {
    recordCrash({
      message: error?.message || error?.name || 'Unknown error',
      componentStack: info?.componentStack ?? '',
    });
    console.error('[PageForge] view crashed', error, info?.componentStack ?? '');
  }

  private retry = () => this.setState((previous) => ({ error: null, attempt: previous.attempt + 1 }));

  render(): ReactNode {
    if (!this.state.error) {
      return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
    }
    return (
      <div
        className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-card px-5 text-center"
        data-testid={this.props.testId}
      >
        <Icon name="warning" size={20} className="text-warn" />
        <p className="text-[12.5px] font-semibold text-ink">{this.props.label} could not be drawn</p>
        <p className="max-w-[260px] text-[11px] leading-[15px] text-muted">
          The rest of the document is still open. Nothing was lost — show this view again.
        </p>
        <button
          type="button"
          onClick={this.retry}
          data-testid={`${this.props.testId}-retry`}
          className="mt-1 flex h-12 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[12px] font-semibold text-ink"
        >
          Show it again
        </button>
      </div>
    );
  }
}
