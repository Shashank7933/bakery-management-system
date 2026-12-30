import { Component, type ErrorInfo, type ReactNode } from 'react';
import { btnPrimary, btnSecondary, TicketChip } from './Ledger';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Log internally during development only; never expose stack traces in the UI.
    if (import.meta.env.DEV) {
      console.error('Unhandled UI error:', error, info);
    }
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleHome = () => {
    this.setState({ hasError: false });
    window.location.assign('/');
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-canvas text-ink flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-surface border border-line rounded-xl p-6 shadow-card space-y-4">
          <TicketChip code="500" tone="negative" showDot />
          <div className="space-y-1.5">
            <h1 className="text-xl font-medium tracking-[-0.01em] text-ink">
              Something went wrong
            </h1>
            <p className="text-sm text-ink-secondary">
              This screen hit an unexpected problem. Reload the page or return to your dashboard.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button type="button" onClick={this.handleReload} className={btnPrimary}>
              Reload page
            </button>
            <button type="button" onClick={this.handleHome} className={btnSecondary}>
              Back to dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }
}
