import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { Button } from './ui/Button.tsx';
import { DisclosureRow } from './ui/DisclosureRow.tsx';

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
        className="max-w-xl mx-auto my-8 rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-6 sm:p-7 space-y-5 editorial-sheet"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle
            className="w-5 h-5 text-[var(--danger-text)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-1.5">
            <h2 className="text-lg font-semibold text-[var(--ink)] leading-snug">
              Unable to display this view
            </h2>
            <p className="text-sm text-[var(--ink-secondary-text)] leading-[var(--leading-body)]">
              Your local study progress is safe. Retry loading this screen or return to Today.
            </p>
          </div>
        </div>

        <DisclosureRow title="Technical details" className="border-t border-[var(--divider)]">
          <pre className="whitespace-pre-wrap break-words font-mono text-xs text-[var(--danger-text)] leading-relaxed">
            {this.state.error.message || 'Unknown error'}
          </pre>
        </DisclosureRow>

        <div className="flex flex-wrap gap-2.5">
          <Button
            variant="primary"
            size="sm"
            leadingIcon={<RotateCcw className="w-4 h-4" />}
            onClick={this.handleRetry}
          >
            Retry view
          </Button>
          {this.props.onReturnHome && (
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<Home className="w-4 h-4" />}
              onClick={() => {
                this.setState({ error: null });
                this.props.onReturnHome?.();
              }}
            >
              Return home
            </Button>
          )}
        </div>
      </div>
    );
  }
}
