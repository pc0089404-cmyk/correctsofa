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
        <div className="min-h-screen flex items-center justify-center bg-[#F1F3F7] dark:bg-[#0D1117] p-6">
          <div className="max-w-md w-full bg-white dark:bg-[#151B26] border border-slate-200 dark:border-[#252F42] rounded-xl p-6 text-center">
            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white mb-2">
              Something went wrong
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-5 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#374DF5] hover:bg-[#2A3DE0] rounded-lg transition-colors"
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
