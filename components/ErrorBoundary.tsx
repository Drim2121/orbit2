import React from 'react';

type ErrorBoundaryProps = {
  children: React.ReactNode;
  fallback?: React.ReactNode;
};

type ErrorBoundaryState = {
  hasError: boolean;
  message?: string;
};

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[ErrorBoundary]', error, info?.componentStack);
    if (import.meta.env.DEV) {
      this.setState({ message });
    }
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback || (
        <div className="flex-1 flex items-center justify-center text-gray-500">
          <div className="text-sm">
            Something went wrong.
            {import.meta.env.DEV && this.state.message && (
              <div className="mt-1 text-[10px] text-gray-500">{this.state.message}</div>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
