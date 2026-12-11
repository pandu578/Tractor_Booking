import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let readable = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(readable) as { error?: string; operationType?: string };
      if (parsed && typeof parsed.error === 'string') {
        readable = parsed.error.includes('Missing or insufficient permissions')
          ? 'Permission denied while accessing the database. Please sign in with an authorized account and retry.'
          : parsed.error;
      }
    } catch {
      // Plain error string
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="container py-5" style={{ maxWidth: '640px' }}>
          <div className="vts-card p-4 p-md-5 text-center">
            <h1 className="font-display fw-bold h4 mb-2" style={{ color: '#0f3d21' }}>
              Something went wrong
            </h1>
            <p className="text-secondary mb-4">{this.state.message}</p>
            <button
              type="button"
              className="btn vts-btn-primary"
              onClick={() => window.location.reload()}
            >
              Reload Vijay Tractor Service
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
