import { Component, type ReactNode } from 'react';
import { Icon } from './ui/Icon';
import { Button } from './ui/Button';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Used by the fallback's escape hatch; keeps the boundary free of router coupling. */
  onHome: () => void;
  testId?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Screen-level crash guard.
 *
 * A thrown error inside a screen used to unmount the whole tree and leave a black
 * viewport (which is what "screen goes black" looked like on device). The boundary keeps the
 * shell and the bottom navigation alive, names what failed, and offers a real retry.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }): void {
    // Keep the detail in logcat/webview console for on-device debugging.
    console.error('[PageForge] screen crashed', error, info?.componentStack ?? '');
  }

  private reset = () => this.setState({ error: null });

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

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
      </div>
    );
  }
}
