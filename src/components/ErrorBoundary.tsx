import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error): void {
    console.error('ErrorBoundary caught:', error.message);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#000000] p-6">
          <div className="max-w-md w-full bg-[#0B0E14] border border-[#5C7CFA]/25 rounded-2xl p-6 text-center">
            <h2 className="text-lg font-display font-bold text-white mb-2">
              Something went wrong
            </h2>
            <p className="text-sm text-[#8E94A0] mb-5 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#5C7CFA] hover:bg-[#4C6EF5] rounded-xl transition-colors cursor-pointer"
            >
              Reload CorrectSofa
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
