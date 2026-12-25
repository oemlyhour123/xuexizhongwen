import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

interface AppErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  onReturnHome?: () => void;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Zhongwen Studio view error:', error, info.componentStack);
  }

  componentDidUpdate(prevProps: AppErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  handleRetry = () => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="max-w-xl mx-auto my-6 rounded-2xl bg-[var(--surface)] border border-[var(--seal)]/40 p-6 space-y-4 shadow-[var(--shadow-card)]"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--seal-soft)] text-[var(--seal-text)] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-base font-semibold text-[var(--ink)]">
              This studio module hit an unexpected error
            </h2>
            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
              Your local IndexedDB study progress is safe. You can retry loading this screen or
              return to the Home dashboard.
            </p>
          </div>
        </div>

        <details className="rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-xs text-[var(--ink-muted)]">
          <summary className="cursor-pointer font-medium text-[var(--ink)] min-h-[36px] flex items-center">
            Technical details
          </summary>
          <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-xs text-[var(--seal-text)]">
            {this.state.error.message || 'Unknown error'}
          </pre>
        </details>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={this.handleRetry}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Retry View
          </button>
          {this.props.onReturnHome && (
            <button
              type="button"
              onClick={() => {
                this.setState({ error: null });
                this.props.onReturnHome?.();
              }}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-muted)]"
            >
              <Home className="w-3.5 h-3.5" />
              Return to Home
            </button>
          )}
        </div>
      </div>
    );
  }
}
